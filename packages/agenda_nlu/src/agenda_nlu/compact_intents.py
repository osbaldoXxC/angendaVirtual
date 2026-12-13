"""Batch-one CPU inference on verified INT8 bytes with no training libraries."""
import json

import numpy as np

from .compact_features import load_features
from .semantic_catalog import load_catalog


def quantized_classifier(metadata, arrays, graph):
    import onnxruntime as ort

    names = json.loads(metadata)["names"]
    if names != sorted(load_catalog()["intents"]):
        raise ValueError("Mismatched intent order")
    encode = load_features(metadata, arrays)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    try:
        session = ort.InferenceSession(graph, options, providers=["CPUExecutionProvider"])
    except Exception as exc:
        raise ValueError("Invalid local ONNX artifact") from exc
    feature, = session.get_inputs()
    output, = session.get_outputs()
    if (feature.name != "tfidf" or feature.type != "tensor(float)" or
            output.name != "logits" or output.type != "tensor(float)" or
            output.shape != [1, len(names)]):
        raise ValueError("Unexpected classifier interface")

    def classify(text):
        vector = encode(text)
        if list(vector.shape) != feature.shape or not np.isfinite(vector).all():
            raise ValueError("Unexpected vector")
        try:
            logits, = session.run(["logits"], {"tfidf": vector})
        except Exception as exc:
            raise ValueError("Local inference unavailable") from exc
        if logits.shape != (1, len(names)) or not np.isfinite(logits).all():
            raise ValueError("Invalid classification")
        best = int(logits[0].argmax())
        probabilities = np.exp(logits[0].astype(np.float64) - float(logits[0, best]))
        return names[best], float(1 / probabilities.sum())

    return classify
