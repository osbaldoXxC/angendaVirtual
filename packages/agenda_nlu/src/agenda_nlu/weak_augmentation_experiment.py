"""Compare a weak-label augmentation using train and validation only.

The original selected artifact and its test result are left untouched. This
module does not evaluate test or holdout. Results are weak-label agreement,
not human-reviewed quality or deployment authorization.
"""
from hashlib import sha256
from pathlib import Path
from time import perf_counter_ns
import json
import platform
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from . import weak_training as w
from .bio_alignment import EntitySpan, spans_to_bio_ids
from .training_loss import joint_intent_bio_loss


def read_train_validation(path, *, augmentation=False):
    """Read only train/validation records; discard test before field processing."""
    rows = []
    with Path(path).open(encoding='utf-8') as stream:
        for line in stream:
            item = json.loads(line)
            split = item.get('split')
            if not augmentation and split in ('test', 'holdout'):
                continue
            if split not in (('train',) if augmentation else ('train', 'validation')):
                raise ValueError('Unexpected split')
            keys = ('id', 'text', 'group', 'intent', 'source')
            if any(not isinstance(item.get(k), str) or not item[k].strip() or item[k] != item[k].strip() for k in keys):
                raise ValueError('Invalid record metadata')
            if len(item['text']) > 512 or not isinstance(item.get('entities'), list):
                raise ValueError('Invalid input bounds')
            spans=[]
            for e in item['entities']:
                if (not isinstance(e,dict) or type(e.get('start')) is not int or type(e.get('end')) is not int or
                    not isinstance(e.get('label'),str) or not e['label'].strip() or not isinstance(e.get('value'),str) or
                    not 0 <= e['start'] < e['end'] <= len(item['text']) or item['text'][e['start']:e['end']] != e['value']):
                    raise ValueError('Invalid entity span')
                spans.append(EntitySpan(e['start'],e['end'],e['label']))
            spans.sort(key=lambda x:(x.start,x.end))
            if any(a.end>b.start for a,b in zip(spans,spans[1:])): raise ValueError('Overlapping spans')
            rows.append(w.Record(item['id'],item['text'],split,item['group'],item['intent'],tuple(spans),item['source']))
    return rows


def check_isolation(rows):
    ids=set(); groups={}; texts={}
    for row in rows:
        if row.id in ids or groups.setdefault(row.group,row.split)!=row.split or texts.setdefault(row.text,row.split)!=row.split:
            raise ValueError('Duplicate identity or train/validation leakage')
        ids.add(row.id)
    if not any(x.split=='train' for x in rows) or not any(x.split=='validation' for x in rows):
        raise ValueError('Nonempty train and validation required')


def encode(rows, tokenizer, chars, names, tags):
    cmap={c:i+2 for i,c in enumerate(chars)}
    result=[]
    for row in rows:
        if row.intent not in names or any(x.entity_type not in {k[2:] for k in tags if k.startswith('B-')} for x in row.spans):
            raise ValueError('Unknown candidate catalog label')
        tokens=tokenizer.encode(row.text)
        if not tokens or len(tokens)>96 or any(len(t.text)>64 for t in tokens): raise ValueError('Sequence outside bounds')
        labels=spans_to_bio_ids(row.text,tokens,row.spans,tags)
        result.append((row,tokens,[t.token_id for t in tokens],[[cmap.get(c,1) for c in t.text] for t in tokens],labels))
    return result


def validation_loss(model, data, names, tags):
    model.eval(); total=0.0
    with torch.inference_mode():
        for start in range(0,len(data),32):
            part=data[start:start+32]; words,chars,mask,intents,labels=w.batch_for(part,names)
            il,tl=model(words,chars,mask)
            loss = joint_intent_bio_loss(il, tl, intents, labels, names)
            total+=float(loss)*len(part)
    return total/len(data)


def compare_int8(model,data,names,*,warmups=1,repetitions=5):
    """Benchmark forward on first validation batch; quantize only linear heads."""
    engines=[x for x in torch.backends.quantized.supported_engines if x != 'none']
    if not engines: return {'status':'unavailable','reason':'no quantization engine'}
    engine=engines[0]; original=torch.backends.quantized.engine
    try:
        torch.backends.quantized.engine=engine
        model.eval()
        quant=torch.ao.quantization.quantize_dynamic(model,{'intent','bio'},dtype=torch.qint8,inplace=False).eval()
        modules=[n for n,m in quant.named_modules() if isinstance(m,torch.ao.nn.quantized.dynamic.Linear)]
        if set(modules)!={'intent','bio'}: raise RuntimeError('Both heads must be quantized')
        wids,cids,mask,_,_=w.batch_for(data[:32],names)
        with torch.inference_mode():
            for _ in range(warmups): model(wids,cids,mask); quant(wids,cids,mask)
            fp_times=[]; q_times=[]
            for _ in range(repetitions):
                start=perf_counter_ns(); fi,fb=model(wids,cids,mask); fp_times.append(perf_counter_ns()-start)
                start=perf_counter_ns(); qi,qb=quant(wids,cids,mask); q_times.append(perf_counter_ns()-start)
            if not all(torch.isfinite(x).all().item() for x in (fi,fb,qi,qb)):
                raise ValueError('Non-finite logits')
            return {'status':'measured','engine':engine,'quantized_modules':modules,'examples':len(wids),
                    'valid_tokens':int(mask.sum()),'warmups':warmups,'repetitions':repetitions,
                    'fp32_latency_ns':fp_times,'int8_latency_ns':q_times,
                    'intent_disagreements':int((fi.argmax(-1)!=qi.argmax(-1)).sum()),
                    'bio_token_disagreements':int(((fb.argmax(-1)!=qb.argmax(-1)) & mask).sum()),
                    'intent_logit_max_absolute_error':float((fi-qi).abs().max()),
                    'bio_logit_max_absolute_error':float((fb[mask]-qb[mask]).abs().max())}
    except (RuntimeError,NotImplementedError,ImportError,AttributeError,ValueError) as error:
        return {'status':'unavailable','reason':f'{type(error).__name__}: {error}'}
    finally:
        torch.backends.quantized.engine=original


def run(base_dir, augmentation_path):
    base=Path(base_dir); augpath=Path(augmentation_path)
    # Existing report is read only for the already fixed configuration and seed.
    prior=json.loads((base/'report.json').read_text(encoding='utf-8'))
    selected=prior['selected_configuration']; seed=prior['selected_seed']
    matches=[(arch,dropout) for name,arch,dropout in w.CONFIGS if name==selected]
    if len(matches)!=1 or seed not in w.SEEDS: raise ValueError('Unknown original selection')
    architecture,dropout=matches[0]
    base_rows=read_train_validation(base/'training.jsonl')
    extra=read_train_validation(augpath,augmentation=True)
    if not extra: raise ValueError('No augmentation rows')
    rows=base_rows+extra; check_isolation(rows)
    train=[x for x in rows if x.split=='train']; val=[x for x in rows if x.split=='validation']
    base_model,base_tokenizer,base_chars,base_names,base_tags,_=w.load_artifact(base)
    val_base=encode(val,base_tokenizer,base_chars,base_names,base_tags)
    tokenizer,chars,names,tags,encoded=w.prepare(rows)
    if tuple(names)!=base_names or tags!=base_tags: raise ValueError('Catalog changed')
    train_encoded=[x for x in encoded if x[0].split=='train']; val_encoded=[x for x in encoded if x[0].split=='validation']
    w._VOCAB_SIZE,w._CHAR_COUNT=len(tokenizer.vocabulary),len(chars)
    old_threads=torch.get_num_threads(); old_det=torch.are_deterministic_algorithms_enabled(); old_warn=torch.is_deterministic_algorithms_warn_only_enabled()
    try:
        torch.set_num_threads(1); torch.use_deterministic_algorithms(True)
        with torch.random.fork_rng(devices=[]):
            baseline_loss=validation_loss(base_model,val_base,names,tags)
            baseline,_,_,_=w.evaluate(base_model,val_base,names,tags)
            model,epoch,train_loss=w.fit(seed,architecture,dropout,train_encoded,val_encoded,names,len(tags))
            augmented, logits, targets, _=w.evaluate(model,val_encoded,names,tags)
            losses=[float(F.cross_entropy(logits/t,targets)) for t in w.TEMPERATURES]
            temperature=w.TEMPERATURES[min(range(len(losses)),key=lambda i:(losses[i],i))]
            int8=compare_int8(model,val_encoded,names)
            output=base/'augmentation-experiment-r1'; output.mkdir(parents=True,exist_ok=True)
            w.write_artifact(output,model,tokenizer,chars,names,tags,architecture,temperature)
    finally:
        torch.use_deterministic_algorithms(old_det,warn_only=old_warn); torch.set_num_threads(old_threads)
    report={'scope':'weak-label validation only; not human-reviewed quality or deployment approval',
            'base_dataset_sha256':prior['input_sha256'],'augmentation_sha256':sha256(augpath.read_bytes()).hexdigest(),
            'base_model_tensors_sha256':sha256((base/'tensors.npz').read_bytes()).hexdigest(),
            'base_train_count':sum(x.split=='train' for x in base_rows),'augmentation_count':len(extra),
            'validation_count':len(val),'selected_configuration':selected,'seed':seed,
            'training':'from scratch, same configuration and seed as selected baseline',
            'baseline_validation_loss':baseline_loss,'augmented_best_validation_loss':train_loss,
            'augmented_best_epoch':epoch,'baseline_validation_weak_agreement':baseline,
            'augmented_validation_weak_agreement':augmented,
            'calibration':{'temperature':temperature,'validation_nll_before':losses[2],'validation_nll_after':min(losses)},
            'int8_validation_batch':int8,'torch_version':str(torch.__version__),'platform':platform.platform(),
            'test_evaluated':False,'holdout_evaluated':False,
            'limitations':['same validation used for model selection and comparison; exploratory',
                           'automatic labels; no human quality estimate', 'INT8 is heads only and one validation batch',
                           'artifact is experimental, no action execution']}
    (output/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    return report


def main():
    import argparse
    parser=argparse.ArgumentParser(); parser.add_argument('--base-dir',type=Path,required=True)
    parser.add_argument('--augmentation',type=Path,required=True); args=parser.parse_args()
    run(args.base_dir,args.augmentation)

if __name__=='__main__': main()
