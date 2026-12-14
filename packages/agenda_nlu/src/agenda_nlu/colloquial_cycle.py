"""Reproducible train-only extension of the last PR 60 development snapshot."""
import torch

from .auto_pipeline import check, save
from .colloquial_data import expand
from .colloquial_probes import probes, texts
from .curation import encode
from .frame_cycle import ROOT, inputs, stages, checked_cycle, fit_cycle
from .frame_probes import _key
from .pilot import digest


def datasets(*, with_guards=False):
    base, rows, guards = inputs()
    _, prior, changes = list(stages(rows, guards))[-1]
    previous = checked_cycle(ROOT / "availability.json", base, prior, changes)
    panel = probes(prior + [{"text": text} for text in guards])
    updated, delta = expand(prior, guards + texts())
    check([r for r in updated if r["split"] != "train" or r.get("reviewed_by_human")],
          [r for r in prior if r["split"] != "train" or r.get("reviewed_by_human")])
    check(len(updated), len(prior) + delta["generated"])
    generated = updated[len(prior):]
    protected = {_key(t) for t in guards + texts()} | {_key(r["text"]) for r in prior}
    unique = {_key(r["text"]) for r in generated}
    if len(unique) != len(generated) or unique & protected or not generated:
        raise ValueError("Invalid or overlapping synthetic utterance")
    check(probes(updated), panel)
    delta.update(parent=previous["dataset"]["sha256"], panel_sha256=digest(encode(panel)),
                 turn_sha256=digest(encode(texts())), families=len({r["group"] for r in generated}))
    result = base, previous, updated, delta, panel
    return (*result, guards + texts()) if with_guards else result


def candidate_path(rows):
    return ROOT / ("colloquial-" + digest(encode(rows))[:16] + ".json")


def run():
    base, _, rows, delta, _ = datasets()
    print(delta, flush=True)
    path = candidate_path(rows)
    if not path.exists():
        cycle = fit_cycle(base, rows)
        save(path, dict(cycle, changes=delta))
    checked_cycle(path, base, rows, delta)
    print("Verified", path.name, flush=True)


if __name__ == "__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    lock = ROOT / "campaign.lock"
    lock.touch(exist_ok=False)
    try:
        run()
    finally:
        lock.unlink()
