"""Validation-only challenger with capped train intent resampling; never promotes."""
import hashlib
import json
import math
import os
import tempfile
import shutil
from collections import Counter
from pathlib import Path

import torch
from torch.nn import functional as F

from . import weak_training as w
from .baselines import CrfBaselineConfig, _features, _validate_bio
from .bio_alignment import bio_ids_to_spans
from .training_loss import joint_intent_bio_loss
from .validation_hybrid import score
from .weak_augmentation_experiment import check_isolation, read_train_validation


def weighted_order(training, seed, *, cap=5.0):
    """Sample exactly train-size items, inverse square-root counts, deterministically."""
    if not training or any(item[0].split != 'train' for item in training) or cap < 1:
        raise ValueError('Only nonempty train data and a valid cap are accepted')
    counts = Counter(item[0].intent for item in training)
    maximum = max(counts.values())
    weights = torch.tensor([min(cap, math.sqrt(maximum / counts[item[0].intent])) for item in training], dtype=torch.double)
    return torch.multinomial(weights, len(training), replacement=True, generator=torch.Generator().manual_seed(seed)).tolist()


def intent_weights(training, names):
    """Compute class weights for the intent loss."""
    if not training or any(r[0].split != 'train' for r in training):
        raise ValueError('Expected only training rows')
    counts=Counter(r[0].intent for r in training)
    if not set(counts).issubset(names):
        raise ValueError('Unknown training intent')
    largest=max(counts.values())
    return torch.tensor([min(5., math.sqrt(largest/counts[n])) if counts[n] else 1. for n in names])


def fit_weighted(seed, architecture, dropout, training, validation, names, tags, *, loss_weighting=False):
    torch.random.default_generator.manual_seed(seed)
    model = w.WeakModel(w._VOCAB_SIZE, w._CHAR_COUNT, len(names), len(tags), architecture)
    optimizer = torch.optim.AdamW(model.parameters(), lr=.006, weight_decay=.0001)
    best, state, best_epoch = float('inf'), None, None
    weights=intent_weights(training,names) if loss_weighting else None
    for epoch in range(1, 6 if loss_weighting else 4):
        model.train()
        order = (torch.randperm(len(training),generator=torch.Generator().manual_seed(seed+epoch)).tolist()
                 if loss_weighting else weighted_order(training, seed + epoch))
        for start in range(0,len(order),32):
            words,chars,mask,intents,labels = w.batch_for([training[i] for i in order[start:start+32]],names)
            optimizer.zero_grad(set_to_none=True)
            il,tl = model(words,chars,mask,dropout)
            loss = joint_intent_bio_loss(il, tl, intents, labels, names, intent_weights=weights)
            if not torch.isfinite(loss).item(): raise ValueError('Nonfinite loss')
            loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(),1.0,error_if_nonfinite=True); optimizer.step()
        model.eval(); total = 0.0
        with torch.inference_mode():
            for start in range(0,len(validation),32):
                part=validation[start:start+32]; words,chars,mask,intents,labels=w.batch_for(part,names)
                il,tl=model(words,chars,mask)
                loss = joint_intent_bio_loss(il, tl, intents, labels, names)
                total+=float(loss)*len(part)
        value=total/len(validation)
        if value < best:
            best,best_epoch,state=value,epoch,{k:v.detach().clone() for k,v in model.state_dict().items()}
    model.load_state_dict(state); model.eval()
    return model,best_epoch,best


def compare(model, validation, names, tags, crf_bytes):
    """Score neural and fixed-CRF frames on the same validation examples."""
    import pycrfsuite
    rejection=Counter()
    tagger=pycrfsuite.Tagger(); tagger.open_inmemory(crf_bytes)
    config=CrfBaselineConfig(1,2,3,.1,.1,40,True)
    neural=[]; hybrid=[]; invalid=0
    try:
        with torch.inference_mode():
            for start in range(0,len(validation),32):
                batch=validation[start:start+32]; words,chars,mask,_,_=w.batch_for(batch,names)
                intents, logits=model(words,chars,mask)
                for i,(row,tokens,*_) in enumerate(batch):
                    predicted=names[int(intents[i].argmax())]
                    if row.intent=='OUT_OF_SCOPE':
                        rejection['expected']+=1
                        rejection['missed']+=int(predicted!=row.intent)
                    elif predicted=='OUT_OF_SCOPE':
                        rejection['false_refusals']+=1
                    correct=predicted==row.intent; expected=set(row.spans)
                    spans=set(bio_ids_to_spans(row.text,tokens,w.decode(logits[i,:len(tokens)],tags),tags))
                    neural.append((correct,expected,spans))
                    try:
                        labels=tagger.tag([_features(tokens,j,config) for j in range(len(tokens))])
                        _validate_bio(labels,frozenset(tags))
                        spans=set(bio_ids_to_spans(row.text,tokens,[tags[t] for t in labels],tags))
                    except (ValueError, KeyError): invalid+=1
                    hybrid.append((correct,expected,spans))
    finally: tagger.close()
    return {'rejection':{key:rejection[key] for key in ('expected','missed','false_refusals')},'neural':score(neural),'neural_intent_crf_entities':score(hybrid),'invalid_crf_neural_fallbacks':invalid}


def run(directory, *, cycle=None, loss_weighting=False):
    root=Path(directory); cycle=cycle if cycle is not None else json.loads((root/'cycle.json').read_text('utf-8'))
    short=cycle.get('short_experiment',{})
    data=short.get('data',{}) if short.get('selected') is True else cycle.get('development',{})
    if short.get('selected') is True and cycle.get('model') != short.get('candidate'):
        raise ValueError('Selected short model mismatch')
    if short.get('selected') is False and cycle.get('model') != short.get('baseline'):
        raise ValueError('Selected baseline mismatch')
    if Path(data['file']).name != data['file'] or (root/data['file']).resolve().parent != root.resolve():
        raise ValueError('Invalid development location')
    source=root/data['file']; raw=source.read_bytes(); fingerprint=hashlib.sha256(raw).hexdigest()
    if fingerprint != data['sha256']:
        raise ValueError('Selected development changed')
    model_name=cycle['model']
    from .fit_policy import valid_recurrent
    if not valid_recurrent(model_name):
        raise ValueError('Invalid selected model')
    baseline=root/model_name; prior=json.loads((baseline/'report.json').read_text('utf-8'))
    if prior['input_sha256'] != fingerprint: raise ValueError('Model and development mismatch')
    selected,seed=prior['selected_configuration'],prior['selected_seed']
    choices=[(a,d) for key,a,d in w.CONFIGS if key==selected]
    if len(choices)!=1 or seed not in w.SEEDS: raise ValueError('Unknown selection')
    crf=(baseline/'entities.crfsuite').read_bytes(); crf_hash=hashlib.sha256(crf).hexdigest()
    hybrid=json.loads((baseline/'hybrid.json').read_text('utf-8'))
    baseline_hashes={name:hashlib.sha256((baseline/name).read_bytes()).hexdigest()
                     for name in ('metadata.json','tensors.npz','report.json','entities.crfsuite','hybrid.json')}
    manifest=json.loads((baseline/'artifacts.json').read_text('utf-8'))
    if (any(manifest.get(name)!=baseline_hashes[name] for name in ('metadata.json','tensors.npz','report.json'))
            or hybrid['crf_sha256']!=crf_hash or hybrid['input_sha256']!=fingerprint
            or hybrid['baseline_sha256']!=baseline_hashes['tensors.npz']):
        raise ValueError('Baseline artifact evidence mismatch')
    identity={'loss_weighting':loss_weighting,'development_sha256':fingerprint,'baseline':model_name,'baseline_hashes':baseline_hashes,
              'configuration':selected,'seed':seed,'method_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              'trainer_sha256':hashlib.sha256(Path(w.__file__).read_bytes()).hexdigest(),
              'loss_sha256':hashlib.sha256(Path(__file__).with_name("training_loss.py").read_bytes()).hexdigest(),
              'torch_version':str(torch.__version__)}
    version=hashlib.sha256(json.dumps(identity,sort_keys=True,separators=(',',':')).encode()).hexdigest()
    target=root/('weighted-'+version[:20])
    if target.exists():
        report_bytes=(target/'report.json').read_bytes()
        manifest=json.loads((target/'artifacts.json').read_text('utf-8'))
        if manifest.get('report.json') != hashlib.sha256(report_bytes).hexdigest():
            raise ValueError('Stored weighted report changed')
        report=json.loads(report_bytes)
        if report.get('identity')!=identity or any(report['artifact_hashes'].get(name)!=hashlib.sha256((target/name).read_bytes()).hexdigest()
                                                   for name in ('metadata.json','tensors.npz')):
            raise ValueError('Stored weighted experiment changed')
        return report
    rows=read_train_validation(source); check_isolation(rows)
    tokenizer,chars,names,tags,encoded=w.prepare(rows)
    base,base_tokenizer,base_chars,base_names,base_tags,_=w.load_artifact(baseline)
    if (tokenizer.vocabulary!=base_tokenizer.vocabulary or tuple(chars)!=base_chars or tuple(names)!=base_names or tags!=base_tags):
        raise ValueError('Tokenizer or catalog mismatch')
    train=[r for r in encoded if r[0].split=='train']; validation=[r for r in encoded if r[0].split=='validation']
    stage=Path(tempfile.mkdtemp(prefix='.weighted-',dir=root))
    old_threads=torch.get_num_threads(); deterministic=torch.are_deterministic_algorithms_enabled(); warn=torch.is_deterministic_algorithms_warn_only_enabled()
    try:
        torch.set_num_threads(1); torch.use_deterministic_algorithms(True)
        with torch.random.fork_rng(devices=[]):
            w._VOCAB_SIZE,w._CHAR_COUNT=len(tokenizer.vocabulary),len(chars)
            reference=compare(base,validation,names,tags,crf)
            model,epoch,loss=fit_weighted(seed,*choices[0],train,validation,names,tags,loss_weighting=loss_weighting)
            candidate=compare(model,validation,names,tags,crf)
            _,logits,targets,_=w.evaluate(model,validation,names,tags)
            grid=[(float(F.cross_entropy(logits/t,targets)),t) for t in w.TEMPERATURES]
            nll,temperature=min(grid)
            w.write_artifact(stage,model,tokenizer,chars,names,tags,choices[0][0],temperature)
    except Exception:
        shutil.rmtree(stage)
        raise
    finally:
        torch.set_num_threads(old_threads); torch.use_deterministic_algorithms(deterministic,warn_only=warn)
    report={'scope':'experimental weak validation; no test, holdout or activation', 'input_sha256':fingerprint,
            'selected_configuration':selected,'selected_seed':seed,'epochs':5 if loss_weighting else 3,'best_epoch':epoch,
            'sampling':'permutation per epoch; train-only inverse square root intent loss weights capped at 5' if loss_weighting else 'train-only inverse square root class count capped at 5; replacement; fixed seed per epoch',
            'train_count':len(train),'validation_count':len(validation),'validation_loss':loss,
            'calibration':{'temperature':temperature,'validation_nll':nll},'crf_sha256':crf_hash,
            'baseline':reference,'challenger':candidate,'test_evaluated':False,'holdout_evaluated':False}
    report['identity']=identity
    report['artifact_directory']=target.name
    report['artifact_hashes']={name:hashlib.sha256((stage/name).read_bytes()).hexdigest() for name in ('metadata.json','tensors.npz')}
    (stage/'report.json').write_text(json.dumps(report,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    manifest=dict(report['artifact_hashes']); manifest['report.json']=hashlib.sha256((stage/'report.json').read_bytes()).hexdigest()
    (stage/'artifacts.json').write_text(json.dumps(manifest,sort_keys=True)+'\n',encoding='utf-8')
    stage.rename(target)
    return report


def main():
    root=Path(os.environ['LOCALAPPDATA'])/'AgendaVirtual'/'ML'/'weak'
    import argparse
    cli=argparse.ArgumentParser()
    cli.add_argument('--loss-weighting',action='store_true')
    args=cli.parse_args()
    report=run(root,loss_weighting=args.loss_weighting)
    target=Path(__file__).resolve().parents[4]/'docs/ml/EVIDENCIA-BALANCEO-INTENCIONES.json'
    if args.loss_weighting: target=target.with_name("EVIDENCIA-PERDIDA-INTENCIONES.json")
    target.write_text(json.dumps(report,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False))


if __name__=='__main__': main()
