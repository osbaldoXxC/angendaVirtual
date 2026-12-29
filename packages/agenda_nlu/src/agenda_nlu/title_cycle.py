"""Repair train-only title supervision and supply unambiguous refusal families."""
import torch

from .auto_pipeline import check, save
from .colloquial_probes import probes
from .curation import encode
from .frame_cycle import ROOT, checked_cycle, fit_cycle
from .lexical_cycle import inputs as lexical
from .pilot import digest
from .refusal_templates import _family, _key
from .title_repair import repair

DEVICES = ("el televisor del estudio", "las lámparas del pasillo", "la luz del balcón",
           "el ventilador de techo", "los focos de afuera", "la calefacción de la planta baja")
PATTERNS = (
    ("Por favor prende {value}.", DEVICES),
    ("Necesito apagar {value}.", DEVICES),
    ("Puedes encender {value} por favor", DEVICES),
    ("Porfa apaga {value}.", DEVICES),
    ("Porfa enciende {value}.", DEVICES),
    ("Quisiera que apagaras {value}.", DEVICES),
    ("Por favor compra {value}.", ("pan de centeno", "tres peras", "arroz integral", "un termo", "una libreta", "jabón")),
    ("Necesito comprar {value}.", ("un tablero", "lápices", "una cacerola", "siete naranjas", "algodón", "un mantel")),
)


def negatives(rows, guards):
    occupied = {_key(t) for t in guards} | {_key(r["text"]) for r in rows}
    groups = {r["group"] for r in rows}
    ids = {r["id"] for r in rows}
    additions = []
    for pattern, values in PATTERNS:
        detector, family = _family(pattern, values)
        forms = {_key(r["text"]) for r in family}
        if (forms & occupied or len(forms) != len(family) or family[0]["group"] in groups
                or any(r["id"] in ids for r in family) or any(detector.fullmatch(t) for t in occupied)):
            continue
        for row in family:
            row["annotation_method"] = "explicit-external-family-v2"
        occupied.update(forms)
        groups.add(family[0]["group"])
        ids.update(r["id"] for r in family)
        additions.extend(family)
    return additions


def inputs():
    base, parent, prior, changes, panel, path, guards = lexical(with_guards=True)
    previous = checked_cycle(path, base, prior, changes)
    rows, delta = repair(prior, guards)
    check(len(rows), len(prior))
    check([r for r in rows if r["split"] != "train" or r.get("reviewed_by_human")],
          [r for r in prior if r["split"] != "train" or r.get("reviewed_by_human")])
    additions = negatives(rows, guards)
    if not additions:
        raise ValueError("All external families excluded")
    rows += additions
    check(probes(rows), panel)
    delta.update(parent=previous["dataset"]["sha256"], refusals=len(additions),
                 external_families=len({r["group"] for r in additions}),
                 panel_sha256=changes["panel_sha256"], guard_sha256=digest(encode(guards)))
    path = ROOT / ("titles-" + digest(encode(rows))[:16] + ".json")
    return base, parent, rows, delta, panel, path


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
