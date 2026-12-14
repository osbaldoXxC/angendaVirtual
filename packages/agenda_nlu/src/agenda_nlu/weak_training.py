"""Train local experimental models on explicitly supplied weak annotations.

Weak-label agreement is not human-verified quality. No threshold, approval,
production action, pickle or pilot ingestion is performed. Dataset, scores and
numeric tensors remain in the caller-supplied local experimental directory.
"""
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
import json
import platform
import statistics
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
from torch.nn.utils.rnn import pack_padded_sequence, pad_packed_sequence
from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .tokenizers import FrozenTokenizer, VocabularyConfig, build_from_train
from .semantic_catalog import load_catalog
from .training_loss import joint_intent_bio_loss

SEEDS = (101, 202, 303, 404, 505)
TEMPERATURES = (0.5, 0.75, 1.0, 1.5, 2.0, 3.0)
CONFIGS = (("bigru_drop01", "bigru", 0.1), ("bigru_drop03", "bigru", 0.3), ("bilstm_drop01", "bilstm", 0.1))

@dataclass(frozen=True)
class Record:
    id: str
    text: str
    split: str
    group: str
    intent: str
    spans: tuple[EntitySpan, ...]
    source: str


def load_records(path, *, development_only=False):
    """Validate identities, full group isolation and Unicode offsets before training."""
    raw = Path(path).read_bytes()
    if len(raw) > 50_000_000: raise ValueError('Dataset exceeds limit')
    rows, ids, groups, text_splits = [], set(), {}, {}
    for line in raw.decode('utf-8').splitlines():
        item = json.loads(line)
        required = ('id', 'text', 'split', 'group', 'intent', 'entities', 'source')
        if not isinstance(item, dict) or any(k not in item for k in required): raise ValueError('Missing fields')
        if any(not isinstance(item[k], str) or not item[k].strip() or item[k] != item[k].strip() for k in ('id', 'text', 'group', 'intent', 'source')):
            raise ValueError('Invalid text metadata')
        if (len(item['text']) > 512 or item['split'] not in ('train', 'validation', 'test') or
                item['id'] in ids or not isinstance(item['entities'], list)):
            raise ValueError('Invalid example')
        if groups.setdefault(item['group'], item['split']) != item['split'] or text_splits.setdefault(item['text'], item['split']) != item['split']:
            raise ValueError('Group or exact text crosses partitions')
        spans = []
        for e in item['entities']:
            if (not isinstance(e, dict) or type(e.get('start')) is not int or type(e.get('end')) is not int or
                    not isinstance(e.get('label'), str) or not e['label'].strip() or e['label'] != e['label'].strip() or
                    not isinstance(e.get('value'), str) or not 0 <= e['start'] < e['end'] <= len(item['text']) or
                    item['text'][e['start']:e['end']] != e['value']):
                raise ValueError('Invalid span or value')
            spans.append(EntitySpan(e['start'], e['end'], e['label']))
        spans.sort(key=lambda x: (x.start, x.end))
        if any(a.end > b.start for a, b in zip(spans, spans[1:])): raise ValueError('Overlapping spans')
        rows.append(Record(item['id'], item['text'], item['split'], item['group'], item['intent'], tuple(spans), item['source']))
        ids.add(item['id'])
    required = {'train','validation'} if development_only else {'train','validation','test'}
    if {x.split for x in rows} != required: raise ValueError('Empty split')
    return rows, sha256(raw).hexdigest()


def prepare(rows):
    from .scope_policy import require_training_scope
    train = [x for x in rows if x.split == 'train']
    require_training_scope(train)
    catalog = load_catalog()
    intent_names = tuple(sorted(catalog['intents']))
    entity_names = tuple(sorted(catalog['entities']))
    if any(x.intent not in intent_names or any(y.entity_type not in entity_names for y in x.spans) for x in rows):
        raise ValueError('Example label missing from fixed candidate catalog')
    tags = {'O': 0}
    for entity in entity_names:
        tags['B-' + entity] = len(tags); tags['I-' + entity] = len(tags)
    tokenizer = build_from_train((x.text for x in train), VocabularyConfig('word','<pad>','<unk>',(),1,12000))
    characters = tuple(sorted({c for x in train for c in x.text if not c.isspace()}))
    if len(characters) > 1000: raise ValueError('Character vocabulary exceeds limit')
    encoded = []
    char_map = {c: i + 2 for i, c in enumerate(characters)}
    for row in rows:
        tokens = tokenizer.encode(row.text)
        if not tokens or len(tokens) > 96 or any(len(t.text) > 64 for t in tokens): raise ValueError('Sequence exceeds bounds')
        labels = spans_to_bio_ids(row.text, tokens, row.spans, tags)
        encoded.append((row, tokens, [t.token_id for t in tokens],
                        [[char_map.get(c, 1) for c in t.text] for t in tokens], labels))
    return tokenizer, characters, intent_names, tags, encoded


class WeakModel(nn.Module):
    def __init__(self, vocab_size, char_count, intent_count, tag_count, architecture):
        super().__init__()
        self.words = nn.Embedding(vocab_size, 20, padding_idx=0)
        self.chars = nn.Embedding(char_count + 2, 12, padding_idx=0)
        self.encoder = (nn.GRU if architecture == 'bigru' else nn.LSTM)(32, 24, batch_first=True, bidirectional=True)
        self.intent = nn.Linear(48, intent_count); self.bio = nn.Linear(48, tag_count)

    def forward(self, words, chars, mask, dropout=0.0):
        if self.training and dropout:
            words = words.masked_fill((torch.rand(words.shape) < dropout) & mask, 1)
        cmask = (chars != 0).unsqueeze(-1)
        ch = (self.chars(chars) * cmask).sum(2) / cmask.sum(2).clamp(min=1)
        packed = pack_padded_sequence(torch.cat((self.words(words), ch), -1), mask.sum(1).cpu(), batch_first=True, enforce_sorted=False)
        encoded, _ = self.encoder(packed)
        encoded, _ = pad_packed_sequence(encoded, batch_first=True, total_length=words.shape[1])
        return self.intent((encoded * mask.unsqueeze(-1)).sum(1) / mask.sum(1).unsqueeze(-1)), self.bio(encoded)


def batch_for(part, intent_names):
    width = max(len(x[2]) for x in part)
    maxchar = max(len(c) for x in part for c in x[3])
    words = torch.zeros((len(part), width), dtype=torch.long)
    chars = torch.zeros((len(part), width, maxchar), dtype=torch.long)
    mask = torch.zeros((len(part), width), dtype=torch.bool)
    tags = torch.full((len(part), width), -100, dtype=torch.long)
    for i, (_, _, ids, ch, labels) in enumerate(part):
        words[i, :len(ids)] = torch.tensor(ids); mask[i, :len(ids)] = True; tags[i, :len(ids)] = torch.tensor(labels)
        for j, cs in enumerate(ch): chars[i,j,:len(cs)] = torch.tensor(cs)
    return words, chars, mask, torch.tensor([intent_names.index(x[0].intent) for x in part]), tags


def decode(logits, tags):
    labels = list(tags)
    scores = [float(logits[0,i]) if not name.startswith('I-') else float('-inf') for i,name in enumerate(labels)]
    paths = [[i] for i in range(len(labels))]
    for step in logits[1:]:
        new, newpaths = [], []
        global_best = max(range(len(labels)), key=lambda j: (scores[j], -j))
        for i, label in enumerate(labels):
            if label.startswith('I-'):
                previous = (tags['B-' + label[2:]], i)
                best = max(previous, key=lambda j: (scores[j], -j))
            else:
                best = global_best
            new.append(scores[best] + float(step[i])); newpaths.append(paths[best] + [i])
        scores, paths = new, newpaths
    return paths[max(range(len(labels)), key=lambda j: (scores[j], -j))]


def evaluate(model, data, names, tags, *, collect_scores=False, temperature=1.0):
    model.eval(); intent_ok = invalid = correct_spans = predicted = expected_spans = 0
    logits_all, truth_all, scores = [], [], []
    by_intent = {name: {'support': 0, 'correct': 0} for name in names}
    by_entity = {name[2:]: {'support': 0, 'predicted': 0, 'true_positive': 0} for name in tags if name.startswith('B-')}
    with torch.inference_mode():
        for start in range(0, len(data), 32):
            part = data[start:start+32]; w,c,m,y,t = batch_for(part,names); il,tl = model(w,c,m)
            logits_all.append(il); truth_all.append(y)
            for i, (row, tokens, _, _, _) in enumerate(part):
                predicted_intent = names[int(il[i].argmax())]
                intent_ok += int(predicted_intent == row.intent)
                by_intent[row.intent]['support'] += 1; by_intent[row.intent]['correct'] += int(predicted_intent == row.intent)
                for span in row.spans: by_entity[span.entity_type]['support'] += 1
                expected_spans += len(row.spans)
                raw = tl[i,:len(tokens)].argmax(-1).tolist()
                try: bio_ids_to_spans(row.text, tokens, raw, tags); bad = False
                except ValueError: bad = True; invalid += 1
                spans = bio_ids_to_spans(row.text, tokens, decode(tl[i,:len(tokens)],tags), tags)
                predicted += len(spans)
                for span in spans:
                    by_entity[span.entity_type]['predicted'] += 1
                    if span in row.spans:
                        by_entity[span.entity_type]['true_positive'] += 1; correct_spans += 1
                if collect_scores:
                    probabilities = torch.softmax(il[i]/temperature,-1)
                    top = torch.topk(probabilities, k=2).values
                    scores.append({'id': row.id, 'intent': predicted_intent, 'confidence': float(top[0]),
                                   'margin': float(top[0]-top[1]), 'invalid_bio': bad})
    for value in by_intent.values(): value['accuracy'] = value['correct']/value['support'] if value['support'] else None
    for value in by_entity.values():
        den = value['support'] + value['predicted']; value['f1'] = 2*value['true_positive']/den if den else None
    den = expected_spans + predicted
    return {'examples': len(data), 'intent_accuracy': intent_ok/len(data), 'entity_exact_f1': 2*correct_spans/den if den else None,
            'greedy_invalid_bio_sequences': invalid, 'by_intent': by_intent, 'by_entity': by_entity}, torch.cat(logits_all), torch.cat(truth_all), scores


def fit(seed, architecture, dropout, train_data, val_data, names, tag_count):
    torch.random.default_generator.manual_seed(seed)
    model = WeakModel(_VOCAB_SIZE, _CHAR_COUNT, len(names), tag_count, architecture)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.006, weight_decay=0.0001)
    generator = torch.Generator().manual_seed(seed)
    best, state, best_epoch, stale = float('inf'), None, 0, 0
    for epoch in range(1, 4):
        model.train(); order = torch.randperm(len(train_data), generator=generator).tolist()
        for start in range(0,len(order),32):
            w,c,m,y,t = batch_for([train_data[i] for i in order[start:start+32]], names)
            optimizer.zero_grad(set_to_none=True); il,tl=model(w,c,m,dropout)
            loss=joint_intent_bio_loss(il,tl,y,t,names)
            if not torch.isfinite(loss).item(): raise ValueError('Non-finite training loss')
            loss.backward(); nn.utils.clip_grad_norm_(model.parameters(),1.0,error_if_nonfinite=True); optimizer.step()
        model.eval(); total=0.0
        with torch.inference_mode():
            for start in range(0,len(val_data),32):
                part=val_data[start:start+32]; w,c,m,y,t=batch_for(part,names); il,tl=model(w,c,m)
                loss=joint_intent_bio_loss(il,tl,y,t,names)
                total += float(loss)*len(part)
        loss=total/len(val_data)
        if loss < best:
            best,state,best_epoch,stale=loss,{k:v.detach().clone() for k,v in model.state_dict().items()},epoch,0
        else: stale += 1
        if stale >= 2: break
    model.load_state_dict(state); model.eval()
    return model,best_epoch,best


def write_artifact(path, model, tokenizer, chars, names, tags, architecture, temperature):
    path.mkdir(parents=True,exist_ok=True)
    np.savez_compressed(path/'tensors.npz',**{k:v.detach().cpu().numpy() for k,v in model.state_dict().items()})
    meta={'version':1,'architecture':architecture,'vocabulary':list(tokenizer.vocabulary),'characters':list(chars),
          'intents':list(names),'tags':tags,'temperature':temperature,'scope':'weak labels; not human quality or authorization'}
    (path/'metadata.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def load_artifact(path):
    path=Path(path); meta=json.loads((path/'metadata.json').read_text(encoding='utf-8'))
    vocab,chars,names,tags=meta['vocabulary'],meta['characters'],meta['intents'],meta['tags']
    if (meta.get('version') != 1 or meta.get('architecture') not in ('bigru','bilstm') or
        not isinstance(vocab,list) or not 2<=len(vocab)<=12000 or not isinstance(chars,list) or len(chars)>1000 or
        any(not isinstance(c,str) or len(c)!=1 for c in chars) or len(set(chars))!=len(chars) or
        not isinstance(names,list) or len(names)<2 or len(set(names))!=len(names) or
        not isinstance(tags,dict) or tags.get('O')!=0 or sorted(tags.values())!=list(range(len(tags))) or
        meta.get('temperature') not in TEMPERATURES): raise ValueError('Invalid artifact metadata')
    tokenizer=FrozenTokenizer(VocabularyConfig('word','<pad>','<unk>',(),1,12000),tuple(vocab))
    model=WeakModel(len(vocab),len(chars),len(names),len(tags),meta['architecture'])
    expected=model.state_dict(); state={}
    with np.load(path/'tensors.npz',allow_pickle=False) as data:
        if set(data.files)!=set(expected): raise ValueError('Invalid tensor keys')
        for key,reference in expected.items():
            array=data[key]
            if array.dtype!=np.float32 or tuple(array.shape)!=tuple(reference.shape) or not np.isfinite(array).all(): raise ValueError('Invalid tensor')
            state[key]=torch.from_numpy(array.copy())
    model.load_state_dict(state); model.eval()
    return model,tokenizer,tuple(chars),tuple(names),tags,float(meta['temperature'])


def infer_text(path,text):
    """Return model candidate with offsets; never execute or approve an action."""
    if not isinstance(text,str) or not text.strip() or len(text)>512: raise ValueError('Invalid text')
    return _infer_loaded(load_artifact(path),text)


def turn_predictor(path):
    """Lazily load one neural artifact for one turn. Never cache utterances."""
    artifact=None
    def infer(directory,text):
        nonlocal artifact
        if directory!=path or not isinstance(text,str) or not text.strip() or len(text)>512:
            raise ValueError('Invalid turn input')
        if artifact is None:
            artifact=load_artifact(path)
        return _infer_loaded(artifact,text)
    return infer


def _infer_loaded(artifact,text):
    model,tokenizer,chars,names,tags,temp=artifact
    row=Record('inference',text,'test','inference',names[0],(),'local')
    tokens=tokenizer.encode(text)
    if not tokens or len(tokens)>96 or any(len(t.text)>64 for t in tokens): raise ValueError('Text exceeds limits')
    cmap={c:i+2 for i,c in enumerate(chars)}
    data=[(row,tokens,[t.token_id for t in tokens],[[cmap.get(c,1) for c in t.text] for t in tokens],[0]*len(tokens))]
    w,c,m,_,_=batch_for(data,names)
    with torch.inference_mode():
        il,tl=model(w,c,m); probs=torch.softmax(il[0]/temp,-1)
        intent=names[int(il[0].argmax())]
        spans=() if intent=="OUT_OF_SCOPE" else bio_ids_to_spans(text,tokens,decode(tl[0],tags),tags)
    return {'status':'experimental_candidate','intent':intent, 'confidence':float(probs.max()),
            'entities':[{'label':s.entity_type,'start':s.start,'end':s.end,'text':text[s.start:s.end]} for s in spans]}


def run(input_path, output_dir, *, development_only=False):
    """Select architecture by five-seed validation loss, optionally evaluate a separate test."""
    global _VOCAB_SIZE, _CHAR_COUNT
    rows, digest=load_records(input_path, development_only=development_only)
    tokenizer,chars,names,tags,encoded=prepare(rows)
    _VOCAB_SIZE,_CHAR_COUNT=len(tokenizer.vocabulary),len(chars)
    partitions={split:[x for x in encoded if x[0].split==split] for split in ('train','validation','test')}
    old_threads=torch.get_num_threads(); old_det=torch.are_deterministic_algorithms_enabled(); old_warn=torch.is_deterministic_algorithms_warn_only_enabled()
    candidates={}; runs={}
    try:
        torch.set_num_threads(1); torch.use_deterministic_algorithms(True)
        with torch.random.fork_rng(devices=[]):
            for name,architecture,dropout in CONFIGS:
                candidates[name]=[]; runs[name]=[]
                for seed in SEEDS:
                    model,epoch,loss=fit(seed,architecture,dropout,partitions['train'],partitions['validation'],names,len(tags))
                    candidates[name].append(model); runs[name].append({'seed':seed,'best_epoch':epoch,'validation_loss':loss})
            means={name:statistics.fmean(x['validation_loss'] for x in values) for name,values in runs.items()}
            selected=min(means,key=lambda x:(means[x],x))
            best=min(range(len(SEEDS)),key=lambda i:(runs[selected][i]['validation_loss'],i))
            model=candidates[selected][best]
            validation, logits, labels, _=evaluate(model,partitions['validation'],names,tags)
            losses=[float(F.cross_entropy(logits/t,labels)) for t in TEMPERATURES]
            temperature=TEMPERATURES[min(range(len(losses)),key=lambda i:(losses[i],i))]
            test = None if development_only else evaluate(model,partitions['test'],names,tags)[0]
            _,_,_,scores=evaluate(model,partitions['train'],names,tags,collect_scores=True,temperature=temperature)
            output_dir=Path(output_dir); output_dir.mkdir(parents=True,exist_ok=True)
            architecture = next(arch for name, arch, _ in CONFIGS if name == selected)
            write_artifact(output_dir,model,tokenizer,chars,names,tags,architecture,temperature)
            if development_only:
                original = {r.id for r in rows if not r.source.startswith('synthetic-')}
                scores = [r for r in scores if r['id'] in original]
            (output_dir/'train_scores.jsonl').write_text(''.join(json.dumps(x,ensure_ascii=False,allow_nan=False)+'\n' for x in scores),encoding='utf-8')
    finally:
        torch.use_deterministic_algorithms(old_det,warn_only=old_warn); torch.set_num_threads(old_threads)
    report={'scope':'weak-label agreement; not human-reviewed quality or deployment approval','input_sha256':digest,
            'split_counts':{k:len(v) for k,v in partitions.items()},'seeds':list(SEEDS),'torch':str(torch.__version__),
            'numpy':np.__version__,'python':platform.python_version(),'platform':platform.platform(),'threads':1,
            'selection_rule':'mean validation loss across five seeds; best seed validation loss; no test tuning',
            'configuration':{'architectures':list(candidates),'max_epochs':3,'batch_size':32,'learning_rate':0.006,
                             'candidate_configurations':[{'name':name,'architecture':arch,'word_dropout':dropout} for name,arch,dropout in CONFIGS],'clip':1.0,'tokenizer':'word and character fitted only on train'},
            'runs':runs,'validation_mean_loss':means,'selected_configuration':selected,'selected_architecture':architecture,'selected_seed':SEEDS[best],
            'calibration':{'temperature':temperature,'grid':list(TEMPERATURES),'validation_nll_before':losses[2],
                           'validation_nll_after':min(losses)},
            'validation_weak_agreement':validation,'test_weak_agreement':test,
            'limitations':['automatic labels, not a human-labeled quality evaluation','calibration on weak validation only',
                           'BIO Viterbi for entity metrics; greedy invalid BIO recorded separately',
                           'group isolation depends on supplied group identities','experimental CPU model, no action execution']}
    (output_dir/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    return report


def main():
    import argparse
    parser=argparse.ArgumentParser(); parser.add_argument('--input',type=Path,required=True); parser.add_argument('--output-dir',type=Path,required=True)
    args=parser.parse_args(); run(args.input,args.output_dir)

if __name__=='__main__': main()
