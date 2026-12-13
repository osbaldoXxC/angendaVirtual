"""Validation-only paired comparison of complete single-action frames."""
from hashlib import sha256
import json
import torch

from . import weak_training as w
from .baselines import BioCrfBaseline, BioTrainingExample, CrfBaselineConfig
from .bio_alignment import bio_ids_to_spans
from .weak_augmentation_experiment import check_isolation, encode, read_train_validation


def score(pairs):
    hits = total = predicted = joint = intent_ok = exact = 0
    for correct, expected, found in pairs:
        hits += len(expected & found)
        total += len(expected)
        predicted += len(found)
        intent_ok += int(correct)
        exact += int(expected == found)
        joint += int(correct and expected == found)
    return dict(intent_correct=intent_ok, exact_entities=exact, exact_frames=joint,
                frame_accuracy=joint/len(pairs),
                entity_micro_f1=2*hits/(total+predicted) if total+predicted else None)


def run(directory, *, source=None):
    source = source or directory/"training.jsonl"
    fingerprint = sha256(source.read_bytes()).hexdigest()
    if fingerprint != json.loads((directory/"report.json").read_text("utf8"))["input_sha256"]:
        raise ValueError("Baseline and dataset differ")
    rows = read_train_validation(source)
    check_isolation(rows)
    model, tokenizer, chars, names, tags, _ = w.load_artifact(directory)
    records = encode(rows, tokenizer, chars, names, tags)
    labels = {i:label for label,i in tags.items()}
    train = [BioTrainingExample("train",r.text,tokens,tuple(labels[i] for i in ids))
             for r,tokens,_,_,ids in records if r.split=="train"]
    validation = [example for example in records if example[0].split=="validation"]
    crf = BioCrfBaseline(CrfBaselineConfig(1,2,3,.1,.1,40,True),frozenset(tags))
    crf.fit_train(train)
    crf_bytes = crf.native_bytes()
    neural, hybrid = [], []
    invalid = 0
    threads = torch.get_num_threads()
    try:
        torch.set_num_threads(1)
        with torch.inference_mode():
            for offset in range(0,len(validation),32):
                batch = validation[offset:offset+32]
                words, characters, mask, _, _ = w.batch_for(batch,names)
                intents, logits = model(words,characters,mask)
                for i,(row,tokens,*_) in enumerate(batch):
                    correct = names[int(intents[i].argmax())] == row.intent
                    expected = set(row.spans)
                    decoded = w.decode(logits[i,:len(tokens)],tags)
                    spans = set(bio_ids_to_spans(row.text,tokens,decoded,tags))
                    neural.append((correct,expected,spans))
                    try:
                        ids = [tags[t] for t in crf.predict(tokens)]
                        spans = set(bio_ids_to_spans(row.text,tokens,ids,tags))
                    except ValueError:
                        invalid += 1  # Keep the constrained neural prediction.
                    hybrid.append((correct,expected,spans))
    finally:
        torch.set_num_threads(threads)
    (directory/"entities.crfsuite").write_bytes(crf_bytes)
    return dict(crf_sha256=sha256(crf_bytes).hexdigest(),scope="Weak validation only. No evaluation of test or blind examples.",
                input_sha256=fingerprint, baseline_sha256=sha256((directory/"tensors.npz").read_bytes()).hexdigest(),
                train=len(train),validation=len(validation),neural=score(neural),
                neural_intent_crf_entities=score(hybrid), invalid_crf_neural_fallbacks=invalid)


if __name__=="__main__":
    from .owner_approval import local_directory
    directory = local_directory()/"weak"
    result = json.dumps(run(directory),indent=2,allow_nan=False)
    (directory/"hybrid.json").write_text(result+"\n",encoding="utf8")
    print(result)


def infer_local(directory, text):
    """Use only the verified local CRF when its validation frame score improved."""
    candidate = w.infer_text(directory,text)
    if candidate["intent"] == "OUT_OF_SCOPE":
        return dict(candidate,entities=[])
    report = json.loads((directory/"hybrid.json").read_text("utf8"))
    if report["neural_intent_crf_entities"]["exact_frames"] <= report["neural"]["exact_frames"]:
        return candidate
    raw = (directory/"entities.crfsuite").read_bytes()
    if (sha256(raw).hexdigest()!=report["crf_sha256"] or
            sha256((directory/"tensors.npz").read_bytes()).hexdigest()!=report["baseline_sha256"]):
        raise ValueError("Mismatched CRF and neural model")
    tags = json.loads((directory/"metadata.json").read_text("utf8"))["tags"]
    return with_crf_entities(text, candidate, raw, tags)


def with_crf_entities(text, candidate, raw, tags):
    """Apply a verified CRF artifact to the supplied literal utterance."""
    import pycrfsuite
    from .baselines import _features, _validate_bio
    from .tokenizers import TokenSpan, _tokens
    tokens = tuple(TokenSpan(word,start,end,1) for word,start,end in _tokens(text,"word"))
    config = CrfBaselineConfig(1,2,3,.1,.1,40,True)
    model = pycrfsuite.Tagger()
    model.open_inmemory(raw)
    try:
        labels = model.tag([_features(tokens,i,config) for i in range(len(tokens))])
        _validate_bio(labels,frozenset(tags))
        entities = bio_ids_to_spans(text,tokens,[tags[t] for t in labels],tags)
    except ValueError:
        return candidate
    finally:
        model.close()
    return dict(candidate,entities=[dict(label=e.entity_type,start=e.start,end=e.end,text=text[e.start:e.end])
                                    for e in entities],entity_source="crf")
