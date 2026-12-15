"""Paired metrics for local AgendaNLU cycles; no access to blind labels or actions."""
from collections import Counter, defaultdict
from functools import partial
from importlib.metadata import version
import platform
from statistics import fmean, pstdev
from threadpoolctl import threadpool_limits

from .auto_pipeline import check, save
from .baselines import IntentTrainingExample, IntentBaseline, IntentBaselineConfig
from .civil_probe import measure, probes as civil
from .context_experiment import evaluate
from .context_training import DOCS
from .curation import encode
from .experimental_cli import preview_text
from .frame_cycle import ROOT, SOURCE, inputs, stages, checked_cycle
from .frame_quantization import optimize
from .frame_dialogue import diagnostic_texts, evaluate as dialogue
from .frame_probes import probes
from .pilot import digest
from .frame_scope import EXTERNAL
from .rejection_probe import CASES as ORIGINAL_CASES
from .semantic_catalog import load_catalog
from .specialist_cache import require_development
from .subword_turn import load_predictor
from .text_turn import _interpret
from .weak_training import SEEDS

CASES = [*ORIGINAL_CASES, *EXTERNAL]


def classical(data, validation, model):
    """Use the PR's TF-IDF logistic recipe with the same fitted BIO decoder."""
    from .subword_experiment import evaluate_frames
    from .context_training import development
    records = development(ROOT, model)
    valid = [r for r in records if r.split == "validation"]
    check([r.id for r in valid], [r["id"] for r in validation])
    train = [IntentTrainingExample("train", r["text"], r["intent"]) for r in data if r["split"] == "train"]
    samples = []
    with threadpool_limits(limits=1):
        for seed in SEEDS:
            baseline = IntentBaseline(IntentBaselineConfig(1, 2, 1, 12000, True, "l2", 4., 200, "lbfgs", seed))
            baseline.fit_train(train)
            decisions = baseline.predict([r.text for r in valid])
            metrics = evaluate_frames(ROOT / model["crf_directory"], valid, decisions)
            samples.append(dict(seed=seed, **metrics))
    return dict(input_sha256=model["input_sha256"], crf_sha256=model["crf_sha256"], samples=samples,
                summary={key: dict(mean=fmean(r[key] for r in samples),
                                   population_sd=pstdev(r[key] for r in samples))
                         for key in ("intent_correct", "exact_frames", "entity_micro_f1")})


def details(rows, results, *, sources=("crf",)):
    catalog = load_catalog()["intents"]
    by_intent, by_operation, by_entity = (defaultdict(Counter) for _ in range(3))
    for row, result in zip(rows, results, strict=True):
        expected, observed = row["intent"], result["intent"]
        gold, prediction = ({(e["label"], e["start"], e["end"]) for e in r["entities"]}
                            for r in (row, result))
        for key, table in ((expected, by_intent), (catalog[expected]["kind"], by_operation)):
            table[key].update(support=1, intent_correct=int(expected == observed),
                              exact_frames=int(expected == observed and gold == prediction and
                                               (observed == "OUT_OF_SCOPE" or result.get("entity_source") in sources)),
                              false_refusal=int(expected != observed and observed == "OUT_OF_SCOPE"),
                              wrong_mutation_or_approval=int(expected != observed and
                                  catalog[observed]["kind"] in ("mutation", "approval")))
        for name, spans in (("expected", gold), ("predicted", prediction), ("correct", gold & prediction)):
            for label, _, _ in sorted(spans):
                by_entity[label][name] += 1
    return dict(by_intent=by_intent, by_operation=by_operation, by_entity=by_entity)


def compare(root, model, validation, synthetic, *, predictor=load_predictor):
    require_development(model)
    check(model["validation_sha256"], digest(encode(validation)))
    pair = predictor(root, model, int8=True)
    directory, predict = pair
    calls = {}
    def infer(text):
        if text not in calls:
            calls[text] = predict(directory, text)
        return calls[text]
    _, valid = evaluate(validation, infer)
    _, fresh = evaluate(synthetic, infer)
    valid.update(details(validation, [infer(r["text"]) for r in validation]))
    fresh.update(details(synthetic, [infer(r["text"]) for r in synthetic]))
    adapter = partial(preview_text, infer=predict)
    statuses = Counter(_interpret(t, directory, predict, previewer=adapter)["status"] for t in CASES)
    mixed = Counter(_interpret("Consulta mis citas hoy; " + t, directory, predict,
                               previewer=adapter)["status"] for t in CASES)
    fp_dir, fp = predictor(root, model, int8=False)
    def mismatch(text):
        a, b = infer(text), fp(fp_dir, text)
        return any(a.get(k) != b.get(k) for k in ("intent", "entities", "entity_source"))
    parity = {name: sum(map(mismatch, texts)) for name, texts in (
        ("validation", [r["text"] for r in validation]), ("synthetic", [r["text"] for r in synthetic]),
        ("civil_short", [r["text"] for r in civil(short=True)]),
        ("external", CASES), ("dialogue", diagnostic_texts()))}
    return dict(validation=valid, synthetic=fresh, dialogue=dialogue(*pair),
                civil_short=measure(list(civil(short=True)), *pair),
                external=dict(total=len(CASES), standalone=statuses, mixed=mixed,
                              neural=sum(infer(t)["intent"] == "OUT_OF_SCOPE" for t in CASES)),
                int8_frame_changes=parity, crf_sha256=model["crf_sha256"],
                crf_directory=model["crf_directory"], classifier=model["directory"])


def report():
    base, rows, guards = inputs()
    validation = [r for r in rows if r["split"] == "validation"]
    datasets = list(stages(rows, guards))
    synthetic = probes(datasets[-1][1])
    results = {"pr60": compare(SOURCE, base, validation, synthetic)}
    classic = None
    summaries = {}
    for name, data, delta in datasets:
        cycle = checked_cycle(ROOT / (name + ".json"), base, data, delta)
        models = cycle["models"]
        if name == "availability":
            classic = classical(data, validation, models["anchor"])
        summaries[name] = dict(dataset=cycle["dataset"], changes=delta, models={})
        for head, model in models.items():
            summaries[name]["models"][head] = {k: model[k] for k in
                ("directory", "training", "artifacts", "exports", "train_count", "diagnostics")}
            if model["exports"]["intent.int8.onnx"]["changed_intents"]:
                item = summaries[name]["models"][head]
                item["blocked"] = "Original INT8 validation disagreement"
                model, item["optimization"] = optimize(ROOT, model, validation)
                if model is None:
                    continue
            for profile, overrides in {"classic": {}, **cycle["profiles"]}.items():
                label = f"{name}/{head}/{profile}"
                item = compare(ROOT, dict(model, **overrides), validation, synthetic)
                results[label] = item
                print(label, item["validation"]["metrics"], item["synthetic"]["metrics"],
                      item["dialogue"]["groups"]["temporal_context"], flush=True)
    return dict(scope="Weak validation and adaptive synthetic diagnostics only. No authorization.",
                source_sha256=base["input_sha256"], validation_sha256=base["validation_sha256"],
                diagnostic_sha256=digest(encode([synthetic, diagnostic_texts(), CASES, list(civil(short=True))])),
                environment=dict(machine=platform.machine(), processor=platform.processor(), threads=1,
                    python=platform.python_version(),
                    versions={n: version(n) for n in ("torch","onnx","onnxruntime","scikit-learn","python-crfsuite","numpy")}),
                classical=classic, cycles=summaries, results=results, activated=False,
                test_evaluated=False, holdout_evaluated=False)


if __name__ == "__main__":
    import torch
    torch.set_num_threads(1)
    save(DOCS / "EVIDENCIA-CICLOS-MARCOS.json", report())
