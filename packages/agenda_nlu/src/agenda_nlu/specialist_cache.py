"""Resume only an identical development input and a complete, pinned model."""
import json
from .auto_pipeline import check, read
from .curation import encode
from .fit_policy import entity_name
from .pilot import digest
from .scope_policy import require_training_scope
from .subword_turn import load_predictor


def require_development(model):
    if any(model[k] is not False for k in ("test_evaluated","holdout_evaluated","activated")):
        raise ValueError("Expected a development-only checkpoint")


def cached_model(root,report,base,sha,extra,updated):
    if not report:
        return None
    model=report["development"]
    require_training_scope(row for row in updated if row.split=="train")
    require_development(model)
    check(report["baseline_sha256"],base["input_sha256"])
    check(report["added"],len(extra))
    check(report["added_sha256"],digest(encode(extra)))
    check(model["input_sha256"],sha)
    check(model["crf_input_sha256"],sha)
    check(model["crf_directory"],entity_name(sha))
    check(model["training"]["configuration"],base["training"]["configuration"])
    check(model["validation_sha256"],base["validation_sha256"])
    check(model["validation_count"],base["validation_count"])
    check(model["train_count"],base["train_count"]+len(extra))
    check(model["exports"]["intent.int8.onnx"]["validation_examples"],base["validation_count"])
    check(model["exports"]["intent.int8.onnx"]["changed_intents"],0)
    contents={k:v for k,v in model.items() if k!="directory"}
    check(model["directory"],"subword-"+digest(json.dumps(contents,sort_keys=True).encode())[:16])
    check(set(model["artifacts"]),{"intent.onnx","intent.int8.onnx","subwords.json","subwords.npz"})
    directory=root/model["directory"]
    entities=root/model["crf_directory"]
    for folder in (directory,entities):
        if folder.is_symlink() or folder.resolve().parent!=root.resolve():
            raise ValueError("Untrusted artifact path")
    if not directory.exists() or not entities.exists():
        return None
    check(read(directory/"report.json"),model)
    for name,value in model["artifacts"].items():
        path=directory/name
        if path.is_symlink() or path.resolve().parent!=directory.resolve():
            raise ValueError("Untrusted model file")
        check(digest(path.read_bytes()),value)
    load_predictor(root,model,int8=True)
    return model
