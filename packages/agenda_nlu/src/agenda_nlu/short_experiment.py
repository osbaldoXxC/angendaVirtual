"""Train one short-command challenger with the baseline configuration frozen."""
import json
import torch
from torch.nn import functional as F

from . import weak_training as w
from .curation import checked, encode, save_version
from .corpus5000 import load_package
from .pilot import digest, read_lines


def build(directory, data):
    from .short_commands import add_short_commands
    source = directory/data["file"]
    if digest(source.read_bytes()) != data["sha256"]:
        raise ValueError("Development data changed")
    rows = list(read_lines(source))
    candidates, _ = load_package()
    extra = add_short_commands(rows,candidates)
    groups = {r["group"] for r in rows}
    for row in extra:
        checked(row)
        if (row["split"]!="train" or row["reviewed_by_human"] is not False
                or not row["source"].startswith("synthetic-") or row["group"] in groups):
            raise ValueError("Untrusted expansion")
    return save_version(directory,"development",encode(rows+extra))


def train(source, stage, baseline):
    prior = json.loads((baseline/"report.json").read_text("utf8"))
    selection, seed = prior["selected_configuration"], prior["selected_seed"]
    [(arch,dropout)] = [(a,d) for k,a,d in w.CONFIGS if k==selection]
    rows, sha = w.load_records(source,development_only=True)
    tokenizer, chars, names, tags, encoded = w.prepare(rows)
    training = [r for r in encoded if r[0].split=="train"]
    valid = [r for r in encoded if r[0].split=="validation"]
    old_threads = torch.get_num_threads()
    deterministic = torch.are_deterministic_algorithms_enabled()
    warn_only = torch.is_deterministic_algorithms_warn_only_enabled()
    try:
        torch.set_num_threads(1)
        torch.use_deterministic_algorithms(True)
        with torch.random.fork_rng(devices=[]):
            w._VOCAB_SIZE,w._CHAR_COUNT = len(tokenizer.vocabulary),len(chars)
            model,epoch,loss = w.fit(seed,arch,dropout,training,valid,names,len(tags))
            metrics,logits,targets,_ = w.evaluate(model,valid,names,tags)
            grid = [(float(F.cross_entropy(logits/t,targets)),t) for t in w.TEMPERATURES]
            nll,temperature = min(grid)
            originals = [r for r in training if not r[0].source.startswith("synthetic-")]
            _,_,_,scores = w.evaluate(model,originals,names,tags,collect_scores=True,temperature=temperature)
            w.write_artifact(stage,model,tokenizer,chars,names,tags,arch,temperature)
    finally:
        torch.set_num_threads(old_threads)
        torch.use_deterministic_algorithms(deterministic,warn_only=warn_only)
    (stage/"train_scores.jsonl").write_bytes(encode(scores))
    report = dict(scope="Weak validation only, frozen architecture and seed. No activation.",
                  input_sha256=sha, selected_configuration=selection,selected_seed=seed,
                  base_input_sha256=prior["input_sha256"], best_epoch=epoch, validation_loss=loss,
                  calibration=dict(temperature=temperature,validation_nll_after=nll),
                  split_counts=dict(train=len(training),validation=len(valid),test=0),
                  validation_weak_agreement=metrics,test_weak_agreement=None,holdout_evaluated=False)
    (stage/"report.json").write_text(json.dumps(report,indent=2,allow_nan=False),"utf8")


def wins(base, challenger):
    """Choose by validation only. Require more exact frames without losing intents."""
    def best(report):
        return max((report["neural"],report["neural_intent_crf_entities"]), key=lambda r:r["exact_frames"])
    a,b = best(base),best(challenger)
    return (base["validation"]==challenger["validation"] and b["exact_frames"]>a["exact_frames"]
            and b["intent_correct"]>=a["intent_correct"])
