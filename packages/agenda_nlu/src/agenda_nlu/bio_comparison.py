"""Single deterministic CRF ablation, with the intent heads and policy held fixed."""
import torch

from .auto_pipeline import check, read, save
from .bio_revision import revised
from .context_entities import PROFILE
from .context_training import build, development as load_data
from .crf_inference import with_crf_entities
from .curation import encode
from .integral_evaluation import ARTIFACTS, DOCS, choose, development, outcomes, panels
from .integral_turn import components, predictors, strategy
from .literal_bio import VERSION, hybrid, tags
from .pilot import digest


def extractor():
    from .catalog_training_approval import verify_current
    verify_current()
    source = components()["secondary"]
    data = read(DOCS / "EVIDENCIA-REVISION-BIO.json")
    check(data["parent_sha256"], source["input_sha256"])
    rows, _ = development()
    proposal, delta = revised(rows)
    for key, value in delta.items():
        check(data[key], value)
    sha = digest(encode(proposal))
    check(data["dataset"]["sha256"], sha)
    check(data["calibration_sha256"], source["validation_sha256"])
    meta = dict(input_sha256=sha, validation_sha256=source["validation_sha256"], train_count=data["train"])
    root = ARTIFACTS / "frame-cycles"
    records = load_data(root, meta)
    path = build(root, meta, records, profile=PROFILE)
    raw = (path / "entities.crfsuite").read_bytes()
    check(digest(raw), read(path / "hybrid.json")["crf_sha256"])
    return raw, dict(meta, crf_directory=path.name, profile=PROFILE, crf_sha256=digest(raw))


def variant(models, raw):
    directory, primary = strategy(models, literal=False)

    def extract(selected, text):
        frame = primary(selected, text)
        if frame.get("status") != "experimental_candidate" or frame["intent"] == "OUT_OF_SCOPE":
            return frame
        # Never leak a previous decoder's fields when this decoder abstains.
        candidate = dict(status=frame["status"], intent=frame["intent"], entities=[])
        return with_crf_entities(text, candidate, raw, tags(), profile=PROFILE)
    return hybrid((directory, extract), replies=models["secondary"])


def run():
    raw, meta = extractor()
    baseline = read(DOCS / "EVIDENCIA-INTEGRAL-V2.json")
    check(baseline["rule_version"], VERSION)
    check(baseline["components"], components())
    items = panels()
    check(digest(encode([items])), baseline["panels_sha256"])
    previous = baseline["selection"]["preferred"]
    reference = components()["secondary"]
    control_raw = (ARTIFACTS / "frame-cycles" / reference["crf_directory"] / "entities.crfsuite").read_bytes()
    check(digest(control_raw), reference["crf_sha256"])
    models = [predictors(ARTIFACTS, int8=mode) for mode in (False, True)]
    control = outcomes(items, *(variant(m, control_raw) for m in models))
    trial = outcomes(items, *(variant(m, raw) for m in models))
    isolated = choose(control, trial)
    result = choose(baseline["results"][previous], trial)
    selected = "revised_crf" if all(r["preferred"] == "hybrid" for r in (isolated, result)) else previous
    report = dict(scope="Only a new entity decoder. No retraining of intent or tuning on the validation panels.",
                  previous=previous, selected=selected, decoder=meta, models=components(), results=trial,
                  control=dict(decoder=reference["crf_directory"], results=control,
                               regressions=isolated["regressions"], improved_panels=isolated["improved_panels"]),
                  panels_sha256=baseline["panels_sha256"],
                  regressions=result["regressions"], improved_panels=result["improved_panels"],
                  test_evaluated=False, holdout_evaluated=False, activated=False, frozen=False)
    save(DOCS / "EVIDENCIA-CONTRASTE-BIO-V2.json", dict(report, rule_version=VERSION))
    print(selected, report["regressions"], flush=True)


if __name__ == "__main__":
    torch.set_num_threads(1)
    run()
