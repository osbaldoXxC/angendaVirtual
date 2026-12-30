"""Train a PyTorch intent head on train-only word and character TF-IDF features."""
import json
from pathlib import Path

import numpy as np
import torch
from sklearn.feature_extraction.text import TfidfVectorizer
from torch.nn import functional as F

from .compact_features import command_prefix
from .semantic_catalog import load_catalog

# These are development hyperparameters. Only the original validation loss
# selects a checkpoint and a temperature. No probe enters either selection.
FEATURES = (
    dict(analyzer="char_wb", ngram_range=(3, 5), min_df=2, max_features=10000),
    dict(analyzer="word", ngram_range=(1, 2), min_df=1, max_features=10000),
)
TEMPERATURES = (.5, .75, 1., 1.25, 1.5, 2., 3.)


PREFIX = dict(analyzer="char_wb", preprocessor=command_prefix, ngram_range=(2, 5),
              min_df=1, max_features=5000)
PROFILES = {"original": FEATURES, "prefix": (*FEATURES, PREFIX)}


def features(rows, profile="original"):
    if profile not in PROFILES:
        raise ValueError("Unknown feature profile")
    if not rows or any(row.split != "train" for row in rows):
        raise ValueError("Expected training rows only")
    return [TfidfVectorizer(**config, sublinear_tf=True, dtype=np.float32)
            .fit([row.text for row in rows]) for config in PROFILES[profile]]


def matrix(vectorizers, texts):
    # Build only the current minibatch to bound inference memory.
    return torch.from_numpy(np.concatenate(
        [vectorizer.transform(texts).toarray() for vectorizer in vectorizers], axis=1))


def fit(training, validation, *, seed=505, epochs=20, profile="original", balance=False, fixed=False,
        out_of_fold=False, feature_dropout=0., refusal_weight=1.):
    if (type(feature_dropout) not in (int,float) or not 0 <= feature_dropout < 1 or
            type(refusal_weight) not in (int,float) or not 0 < refusal_weight <= 10):
        raise ValueError("Invalid regularization or refusal weight")
    if out_of_fold and not fixed:
        raise ValueError("Out-of-fold predictions require a fixed epoch count")
    if type(epochs) is not int or epochs <= 0:
        raise ValueError("A positive epoch count is required")
    if not validation or any(row.split != "validation" for row in validation):
        raise ValueError("Expected validation rows only")
    from .weak_augmentation_experiment import check_isolation
    from .scope_policy import require_training_scope
    check_isolation([*training, *validation])
    require_training_scope(training)
    names = tuple(sorted(load_catalog()["intents"]))
    if set(row.intent for row in training) != set(names):
        raise ValueError("Every intent needs training support")
    vectorizers = features(training, profile)
    train = matrix(vectorizers, [row.text for row in training])
    if not out_of_fold:
        valid = matrix(vectorizers, [row.text for row in validation])
        truth = torch.tensor([names.index(row.intent) for row in validation])
    target = torch.tensor([names.index(row.intent) for row in training])
    counts = torch.bincount(target).float()
    weights = (counts.max() / counts).sqrt().clamp(max=5)
    weights[names.index("OUT_OF_SCOPE")] *= refusal_weight
    if balance:
        from collections import Counter
        sizes = Counter(row.group for row in training)
        factors = torch.tensor([sizes[row.group] ** -0.5 for row in training])
        factors *= weights[target]
    best = None
    with torch.random.fork_rng(devices=[]):
        torch.random.default_generator.manual_seed(seed)
        head = torch.nn.Linear(train.shape[1], len(names), bias=False)
        optimizer = torch.optim.AdamW(head.parameters(), lr=.04, weight_decay=.002)
        for epoch in range(1, epochs + 1):
            for indices in torch.randperm(len(training)).split(64):
                optimizer.zero_grad(set_to_none=True)
                logits = head(F.dropout(train[indices], p=feature_dropout, training=True))
                if balance:
                    losses = F.cross_entropy(logits, target[indices], reduction="none")
                    loss = (losses * factors[indices]).sum() / factors[indices].sum()
                else:
                    loss = F.cross_entropy(logits, target[indices], weight=weights)
                if not torch.isfinite(loss):
                    raise ValueError("Invalid training loss")
                loss.backward()
                optimizer.step()
            if out_of_fold:
                continue
            with torch.inference_mode():
                logits = head(valid)
                nll = F.cross_entropy(logits, truth).item()
                if fixed or best is None or nll < best[0]:
                    best = (nll, epoch, head.weight.detach().clone())
    if out_of_fold:
        return SubwordIntentModel(vectorizers, names, head.weight.detach().clone(), 1., profile), {
            "seed": seed, "epochs": epochs, "selected_epoch": epochs, "temperature": 1.,
        }
    nll, epoch, weight = best
    valid_logits = F.linear(valid, weight)
    calibrated, temperature = min((F.cross_entropy(valid_logits / t, truth).item(), t)
                                  for t in TEMPERATURES)
    return SubwordIntentModel(vectorizers, names, weight, temperature, profile), {
        "seed": seed, "epochs": epochs, "selected_epoch": epoch, "features": weight.shape[1],
        "temperature": temperature, "validation_nll": nll, "calibrated_validation_nll": calibrated,
    }


class SubwordIntentModel:
    def __init__(self, vectorizers, names, weight, temperature, profile="original"):
        self.profile = profile
        self.vectorizers = vectorizers
        self.names = names
        self.weight = weight
        self.temperature = temperature

    def logits(self, texts):
        if not texts or any(not isinstance(t, str) or not t.strip() or len(t) > 512 for t in texts):
            raise ValueError("Invalid utterances")
        return torch.cat([
            F.linear(matrix(self.vectorizers, texts[i:i+64]), self.weight) / self.temperature
            for i in range(0, len(texts), 64)
        ])

    def predict(self, texts):
        return [self.names[i] for i in self.logits(texts).argmax(1).tolist()]

    def save(self, directory):
        directory = Path(directory)
        metadata = {"names": self.names, "temperature": self.temperature,
                    "terms": [v.get_feature_names_out().tolist() for v in self.vectorizers]}
        if self.profile != "original":
            metadata["profile"] = self.profile
        (directory / "subwords.json").write_text(json.dumps(metadata, ensure_ascii=False), encoding="utf8")
        np.savez(directory / "subwords.npz", weight=self.weight.numpy(),
                 **{f"idf_{i}": v.idf_ for i, v in enumerate(self.vectorizers)})

    @classmethod
    def load(cls, directory):
        directory = Path(directory)
        metadata = json.loads((directory / "subwords.json").read_text(encoding="utf8"))
        names = tuple(metadata["names"])
        temperature = metadata["temperature"]
        if names != tuple(sorted(load_catalog()["intents"])) or temperature not in TEMPERATURES:
            raise ValueError("Unknown catalog or temperature")
        profile = metadata.get("profile", "original")
        if profile not in PROFILES:
            raise ValueError("Unknown feature profile")
        vectorizers = []
        with np.load(directory / "subwords.npz", allow_pickle=False) as arrays:
            for i, (config, terms) in enumerate(zip(PROFILES[profile], metadata["terms"], strict=True)):
                if not 0 < len(terms) <= config["max_features"] or len(set(terms)) != len(terms):
                    raise ValueError("Invalid vocabulary")
                vectorizer = TfidfVectorizer(**config, sublinear_tf=True, dtype=np.float32, vocabulary=terms)
                idf = arrays[f"idf_{i}"]
                if idf.shape != (len(terms),) or not np.isfinite(idf).all() or (idf < 1).any():
                    raise ValueError("Invalid IDF")
                vectorizer.idf_ = idf
                vectorizers.append(vectorizer)
            weight = arrays["weight"]
            width = sum(len(terms) for terms in metadata["terms"])
            if weight.shape != (len(names), width) or weight.dtype != np.float32 or not np.isfinite(weight).all():
                raise ValueError("Invalid model weights")
        return cls(vectorizers, names, torch.from_numpy(weight), temperature, profile)
