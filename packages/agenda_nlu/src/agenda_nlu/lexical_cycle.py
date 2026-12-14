"""One additional grouped training increment. Keep earlier checkpoints immutable."""
import torch

from .auto_pipeline import check, save
from .colloquial_cycle import candidate_path, datasets
from .colloquial_evaluation import EXTERNAL, REPLIES, TURNS
from .colloquial_probes import probes
from .curation import encode
from .frame_cycle import ROOT, checked_cycle, fit_cycle
from .frame_probes import _key
from .lexical_data import extend
from .pilot import digest


def inputs(*, with_guards=False):
    base, parent, prior, changes, panel, guards = datasets(with_guards=True)
    previous = checked_cycle(candidate_path(prior), base, prior, changes)
    guards += list(EXTERNAL + REPLIES + TURNS)
    guards.extend("Consulta mis citas hoy y luego " + t for t in EXTERNAL)
    rows, delta = extend(prior, guards)
    check(rows[:len(prior)], prior)
    generated = rows[len(prior):]
    check(len(generated), delta["generated"])
    blocked = {_key(t) for t in guards} | {_key(r["text"]) for r in prior}
    forms = {_key(r["text"]) for r in generated}
    if (not generated or len(forms) != len(generated) or forms & blocked or
            any(r["split"] != "train" or r["reviewed_by_human"] is not False for r in generated)):
        raise ValueError("Invalid lexical families or development collision")
    check(probes(rows), panel)
    delta.update(parent=previous["dataset"]["sha256"], families=len({r["group"] for r in generated}),
                 panel_sha256=changes["panel_sha256"], guard_sha256=digest(encode(guards)))
    path = ROOT / ("lexical-" + digest(encode(rows))[:16] + ".json")
    result = base, parent, rows, delta, panel, path
    return (*result, guards) if with_guards else result


def run():
    base, _, rows, delta, _, path = inputs()
    print(delta, flush=True)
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
