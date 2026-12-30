"""Out-of-fold diagnostics for refusal errors without assigning new gold labels."""
from collections import Counter
from pathlib import Path

from .auto_pipeline import check, save
from .context_training import DOCS, development, out_of_fold
from .owner_approval import local_directory
from .pilot import digest
from .role_baselines import metrics
from .scope_policy import rejects_request
from .semantic_catalog import load_catalog
from .subword_turn import corrected_evidence


def audit(training, predictions):
    labels = load_catalog()["intents"]
    if (not training or any(r.split!="train" for r in training)
            or len(training)!=len(predictions) or {r.id for r in training}!=predictions.keys()
            or any(x not in labels for x in predictions.values())):
        raise ValueError("Expected exactly one out-of-fold result per training record")
    gold,classified,guarded = [],[],[]
    sources,errors,groups = Counter(),Counter(),set()
    for row in training:
        if row.intent=="OUT_OF_SCOPE":
            if row.spans:
                raise ValueError("Refusal examples cannot supply operation slots")
            sources[row.source]+=1
            groups.add(row.group)
        intent = predictions[row.id]
        if row.intent=="OUT_OF_SCOPE" and intent!=row.intent:
            errors[intent]+=1
        gold.append(row.intent)
        classified.append(intent)
        guarded.append("OUT_OF_SCOPE" if rejects_request(row.text) else intent)
    return dict(refusal_families=len(groups),refusal_sources=dict(sources),
                mistaken_in_scope_labels=dict(errors),classifier=metrics(gold,classified),
                classifier_with_scope_rule=metrics(gold,guarded))


if __name__=="__main__":
    model = corrected_evidence(DOCS)
    training = [r for r in development(local_directory()/"weak",model) if r.split=="train"]
    check(len(training),model["train_count"])
    predictions = out_of_fold(training,model)
    report = audit(training,predictions)
    report.update(scope="Development folds only. Scope rules also supplied weak labels. No independent safety claim.",
                  input_sha256=model["input_sha256"],configuration=model["training"]["configuration"],
                  policy_sha256=digest(Path(__file__).with_name("scope_policy.py").read_bytes()),
                  activated=False,holdout_evaluated=False,test_evaluated=False)
    save(DOCS/"EVIDENCIA-RECHAZO-FAMILIAS.json",report)
    for name in ("classifier","classifier_with_scope_rule"):
        print(name,report[name]["false_acceptance_oos"],report[name]["false_rejection"])
