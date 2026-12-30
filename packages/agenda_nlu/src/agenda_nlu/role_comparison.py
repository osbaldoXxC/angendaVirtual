"""Paired ablation on the general decoder. No repeat fitting of intent models."""
import torch

from .auto_pipeline import check, read, save
from .context_entities import PROFILE
from .context_training import build, development
from .crf_inference import with_crf_entities
from .curation import encode
from .integral_evaluation import ARTIFACTS, DOCS, choose, outcomes, panels
from .integral_turn import components, predictors, strategy
from .literal_bio import VERSION, tags
from .pilot import digest
from .role_increment import prepare

ROLES = ("CHECK_AVAILABILITY", "UPDATE_EVENT")


def experimental(models, raw):
    """Only replace a complete frame for one of the two targeted intents."""
    directory, primary = models["primary"]

    def predict(selected, text):
        frame = primary(selected, text)
        if frame.get("status") != "experimental_candidate" or frame["intent"] not in ROLES:
            return frame
        empty = dict(status=frame["status"], intent=frame["intent"], entities=[])
        return with_crf_entities(text, empty, raw, tags(), profile=PROFILE)
    return strategy(dict(models, primary=(directory, predict)), literal=True)


def run():
    baseline = read(DOCS / "EVIDENCIA-INTEGRAL-V2.json")
    check(baseline["rule_version"], VERSION)
    check(baseline["components"], components())
    check(baseline["selection"]["preferred"], "hybrid")
    items = panels()
    check(digest(encode([items])), baseline["panels_sha256"])
    root = ARTIFACTS / "frame-cycles"
    meta = prepare()
    check(meta["validation_sha256"], components()["primary"]["validation_sha256"])
    records = development(root, meta)
    path = build(root, meta, records, profile=PROFILE)
    raw = (path / "entities.crfsuite").read_bytes()
    check(digest(raw), read(path / "hybrid.json")["crf_sha256"])
    trial = outcomes(items, *(experimental(predictors(ARTIFACTS, int8=mode), raw) for mode in (False, True)))
    result = choose(baseline["results"]["hybrid"], trial)
    result["preferred"] = "role_increment" if result["preferred"] == "hybrid" else "hybrid"
    report = dict(scope="Deterministic CRF on augmented primary training data, routed by two intents only.",
                  intents=ROLES, components=components(), panels_sha256=baseline["panels_sha256"],
                  decoder=dict(**meta, crf_directory=path.name, profile=PROFILE, crf_sha256=digest(raw)),
                  results=trial, comparison=result, test_evaluated=False, holdout_evaluated=False,
                  activated=False, frozen=False)
    save(DOCS / "EVIDENCIA-CONTRASTE-ROLES-V2.json", dict(report, rule_version=VERSION))
    print(result, flush=True)


if __name__ == "__main__":
    torch.set_num_threads(1)
    run()
