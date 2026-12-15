"""Reproducible, local-only PyTorch and ONNX scope ranking experiment."""
from collections import Counter
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import onnx
import onnxruntime as ort
from onnxruntime.quantization import QuantType, quantize_dynamic
from sklearn.metrics import average_precision_score, roc_auc_score
import torch
from torch.nn import functional as F

from .auto_pipeline import check, read, save
from .compact_features import load_features
from .context_training import DOCS, development
from .corpus5000 import load_package
from .intent_probe import key, probes
from .owner_approval import local_directory
from .pilot import digest
from .rejection_probe import CASES, TITLES
from .scope_comparison import CONFIG, OUT, fit_binary
from .subword_intents import SubwordIntentModel, matrix
from .subword_turn import load_predictor, refusal_evidence


def fit(rows,classifier):
    if (not rows or any(r.split!="train" or not r.group or (r.intent==OUT and r.spans) for r in rows)
            or len({r.id for r in rows})!=len(rows)):
        raise ValueError("Expected isolated training rows with slot-free refusals")
    sizes = Counter(r.group for r in rows)
    vectors = F.normalize(matrix(classifier.vectorizers,[r.text for r in rows]))
    target = torch.tensor([float(r.intent==OUT) for r in rows])
    weights = torch.tensor([1/sizes[r.group] for r in rows])
    return fit_binary(vectors,target,weights)


def write_models(directory,layer,width):
    full,compact = directory/"scope.onnx",directory/"scope.int8.onnx"
    with torch.no_grad():
        torch.onnx.export(layer,torch.zeros(1,width),str(full),input_names=["unit_tfidf"],
                          output_names=["logit"],opset_version=17,dynamo=False)
    quantize_dynamic(str(full),str(compact),weight_type=QuantType.QInt8)
    for path in (full,compact):
        graph = onnx.load(str(path))
        onnx.checker.check_model(graph)
        if path==compact and not any(node.op_type=="MatMulInteger" for node in graph.graph.node):
            raise ValueError("Scope layer not quantized")


def logits_from_export(graph,inputs):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(graph,options,providers=["CPUExecutionProvider"])
    source, = session.get_inputs()
    output, = session.get_outputs()
    check((source.name,source.shape,output.name,output.shape),("unit_tfidf",[1,inputs.shape[1]],"logit",[1,1]))
    values = np.array([session.run(["logit"],{"unit_tfidf":x[None,:]})[0].item() for x in inputs])
    if not np.isfinite(values).all():
        raise ValueError("Invalid logits")
    return values


def evaluate(layer,classifier,encoder,graphs,samples):
    texts = [text for _,text in samples]
    labels = np.array([label==OUT for label,_ in samples])
    reference = F.normalize(matrix(classifier.vectorizers,texts))
    encoded = np.concatenate([encoder(t) for t in texts])
    encoded /= np.maximum(np.linalg.norm(encoded,axis=1,keepdims=True),1e-12)
    np.testing.assert_allclose(encoded,reference.numpy(),atol=1e-6)
    with torch.inference_mode():
        original = layer(reference).flatten().numpy()
    result = dict(rows=len(texts),outside=int(labels.sum()))
    for name,values in [("pytorch",original)]+[(k,logits_from_export(g,encoded)) for k,g in graphs.items()]:
        if name=="scope.onnx":
            np.testing.assert_allclose(values,original,atol=1e-5,rtol=1e-5)
        report = dict(max_logit_error=float(abs(values-original).max()),
                      sign_changes=int(np.sum((values>0)!=(original>0))),
                      outside_positive=int(np.sum((values>0)&labels)),
                      in_scope_positive=int(np.sum((values>0)&~labels)))
        if labels.any() and not labels.all():
            report.update(average_precision=float(average_precision_score(labels,values)),
                          auroc=float(roc_auc_score(labels,values)))
        result[name] = report
    return result


def run(root):
    model = refusal_evidence(DOCS)
    comparison = read(DOCS/"EVIDENCIA-DETECCION-AJENAS.json")
    check(comparison["input_sha256"],model["input_sha256"])
    check(comparison["configuration"],CONFIG)
    rows = development(root,model)
    directory,_ = load_predictor(root,model)
    classifier = SubwordIntentModel.load(directory)
    check(classifier.profile,CONFIG["profile"])
    encoder = load_features((directory/"subwords.json").read_bytes(),(directory/"subwords.npz").read_bytes())
    training = [r for r in rows if r.split=="train"]
    check(len(training),model["train_count"])
    layer = fit(training,classifier)
    guards = [dict(text=r.text) for r in rows]+list(load_package()[0].values())
    synthetic = probes(guards)
    occupied = {key(r["text"]) for r in guards}|{key(t) for _,t in synthetic}
    for name,extra in ((OUT,CASES),("quoted_control",TITLES)):
        for text in extra:
            if key(text) not in occupied:
                synthetic.append((name,text))
                occupied.add(key(text))
    validation = [(r.intent,r.text) for r in rows if r.split=="validation"]
    check(len(validation),model["validation_count"])
    with TemporaryDirectory(dir=root) as tmp:
        stage = Path(tmp)/"export"
        stage.mkdir()
        write_models(stage,layer,layer.in_features)
        graphs = {name:(stage/name).read_bytes() for name in ("scope.onnx","scope.int8.onnx")}
        artifacts = {name:dict(bytes=len(raw),sha256=digest(raw)) for name,raw in graphs.items()}
        manifest = dict(input_sha256=model["input_sha256"],classifier=model["directory"],
                        features={k:model["artifacts"][k] for k in ("subwords.json","subwords.npz")},
                        normalization="l2",configuration=CONFIG,artifacts=artifacts)
        save(stage/"manifest.json",manifest)
        target = root/("scope-"+digest((stage/"manifest.json").read_bytes())[:16])
        if target.is_symlink() or target.resolve().parent!=root.resolve():
            raise ValueError("Unsafe local export")
        weak = evaluate(layer,classifier,encoder,graphs,validation)
        diagnostic = evaluate(layer,classifier,encoder,graphs,synthetic)
        if not target.exists():
            stage.rename(target)
        for file in (*graphs,"manifest.json"):
            if (target/file).resolve().parent!=target.resolve():
                raise ValueError("Unexpected model path")
        check(read(target/"manifest.json"),manifest)
        for file,graph in graphs.items():
            check(digest((target/file).read_bytes()),digest(graph))
    return dict(scope="Sign comparisons are diagnostics only. No operational threshold or automatic decisions.",
                directory=target.name,**manifest,train=len(training),
                synthetic_sha256=digest(json.dumps(synthetic).encode()),synthetic=diagnostic,
                validation_sha256=model["validation_sha256"],weak_validation=weak,
                activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = run(root)
        save(DOCS/"EVIDENCIA-INT8-AJENAS.json",report)
        print(report["artifacts"],report["synthetic"],report["weak_validation"])
    finally:
        lock.unlink()
