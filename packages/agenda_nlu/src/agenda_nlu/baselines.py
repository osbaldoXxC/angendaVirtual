"""Candidate TF-IDF/logistic and CRF baselines, never trained on import.

The caller is responsible for authorized data, frozen splits and experiment
provenance. Split markers below are safeguards, not proof of provenance.
"""

from dataclasses import dataclass
from math import isfinite
from typing import Any, Literal, Sequence

from .tokenizers import TokenSpan


def _sklearn() -> tuple[Any, Any]:
    try:
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.linear_model import LogisticRegression
    except ImportError as error:
        raise RuntimeError("The TF-IDF baseline requires an audited scikit-learn installation") from error
    return TfidfVectorizer, LogisticRegression


def _crf() -> Any:
    try:
        from sklearn_crfsuite import CRF
    except ImportError as error:
        raise RuntimeError("The BIO baseline requires an audited sklearn-crfsuite installation") from error
    return CRF


@dataclass(frozen=True)
class IntentTrainingExample:
    split: Literal["train"]
    text: str
    intent: str


@dataclass(frozen=True)
class IntentBaselineConfig:
    ngram_min: int
    ngram_max: int
    min_document_frequency: int
    max_features: int
    sublinear_tf: bool
    norm: Literal["l1", "l2"]
    regularization_c: float
    max_iterations: int
    solver: str
    random_seed: int


class IntentBaseline:
    """Only fit_train learns vocabulary, IDF and classifier parameters."""

    def __init__(self, config: IntentBaselineConfig) -> None:
        integers = (config.ngram_min, config.ngram_max, config.min_document_frequency, config.max_features, config.max_iterations)
        if (any(type(value) is not int or value < 1 for value in integers) or config.ngram_min > config.ngram_max or
                type(config.random_seed) is not int or not isfinite(config.regularization_c) or config.regularization_c <= 0 or
                config.norm not in ("l1", "l2") or type(config.sublinear_tf) is not bool or not config.solver):
            raise ValueError("Explicit valid classifier settings are required")
        self.config = config
        self._vectorizer: Any = None
        self._classifier: Any = None

    def fit_train(self, examples: Sequence[IntentTrainingExample]) -> None:
        if not examples or any(not isinstance(x, IntentTrainingExample) or x.split != "train" or
                               not isinstance(x.text, str) or not x.text.strip() or
                               not isinstance(x.intent, str) or not x.intent for x in examples):
            raise ValueError("Only labeled train examples are accepted")
        vectorizer_type, classifier_type = _sklearn()
        config = self.config
        # The analyzer is fixed and visible: Unicode word tokens, no external tokenizer,
        # no lowercasing or accent normalization and no pre-supplied vocabulary or IDF.
        vectorizer = vectorizer_type(token_pattern=r"(?u)\b\w+\b", lowercase=False,
                                     ngram_range=(config.ngram_min, config.ngram_max),
                                     min_df=config.min_document_frequency, max_features=config.max_features,
                                     sublinear_tf=config.sublinear_tf, norm=config.norm)
        matrix = vectorizer.fit_transform([x.text for x in examples])
        classifier = classifier_type(C=config.regularization_c, max_iter=config.max_iterations,
                                     solver=config.solver, random_state=config.random_seed)
        classifier.fit(matrix, [x.intent for x in examples])
        self._vectorizer, self._classifier = vectorizer, classifier

    def predict(self, texts: Sequence[str]) -> tuple[str, ...]:
        if self._vectorizer is None or self._classifier is None:
            raise RuntimeError("The baseline has not been fitted")
        if any(not isinstance(text, str) for text in texts):
            raise TypeError("Inputs must be strings")
        return tuple(str(value) for value in self._classifier.predict(self._vectorizer.transform(texts)))


    def predict_scores(self, texts: Sequence[str]) -> tuple[dict[str, float], ...]:
        """Return uncalibrated candidate class probabilities, never a decision.

        Callers must authenticate data provenance, calibrate using authorized
        validation data, and apply an independently approved rejection policy.
        This method does not fit, select a threshold, or authorize execution.
        """
        if self._vectorizer is None or self._classifier is None:
            raise RuntimeError("The baseline has not been fitted")
        if any(not isinstance(text, str) for text in texts):
            raise TypeError("Inputs must be strings")
        if not texts:
            return ()
        labels = tuple(str(label) for label in self._classifier.classes_)
        values = self._classifier.predict_proba(self._vectorizer.transform(texts))
        result = []
        for row in values:
            scores = tuple(float(value) for value in row)
            if len(scores) != len(labels) or any(not isfinite(value) or not 0 <= value <= 1 for value in scores):
                raise ValueError("Model returned invalid scores")
            result.append(dict(zip(labels, scores)))
        return tuple(result)


@dataclass(frozen=True)
class BioTrainingExample:
    split: Literal["train"]
    text: str
    tokens: tuple[TokenSpan, ...]
    labels: tuple[str, ...]


@dataclass(frozen=True)
class CrfBaselineConfig:
    context_window: int
    prefix_length: int
    suffix_length: int
    c1: float
    c2: float
    max_iterations: int
    all_possible_transitions: bool


def _features(tokens: Sequence[TokenSpan], index: int, config: CrfBaselineConfig) -> dict[str, str | bool]:
    token = tokens[index].text
    features: dict[str, str | bool] = {
        "token": token, "lower": token.lower(), "digit": token.isdigit(),
        "upper": token.isupper(), "title": token.istitle(),
        "prefix": token[:config.prefix_length], "suffix": token[-config.suffix_length:],
        "first": index == 0, "last": index == len(tokens) - 1,
    }
    for offset in range(1, config.context_window + 1):
        if index >= offset:
            features[f"previous_{offset}"] = tokens[index - offset].text
        if index + offset < len(tokens):
            features[f"next_{offset}"] = tokens[index + offset].text
    return features


def _validate_bio(labels: Sequence[str], catalog: frozenset[str]) -> None:
    active: str | None = None
    for label in labels:
        if label not in catalog:
            raise ValueError("BIO label is outside the explicit catalog")
        if label == "O":
            active = None
        elif label.startswith("B-") and len(label) > 2:
            active = label[2:]
        elif label.startswith("I-") and len(label) > 2 and active == label[2:]:
            continue
        else:
            raise ValueError("Invalid BIO sequence")


class BioCrfBaseline:
    """CRF features are explicit token properties, fitted on train examples only."""

    def __init__(self, config: CrfBaselineConfig, label_catalog: frozenset[str]) -> None:
        if (type(config.context_window) is not int or config.context_window < 0 or
                type(config.prefix_length) is not int or config.prefix_length < 1 or
                type(config.suffix_length) is not int or config.suffix_length < 1 or
                type(config.max_iterations) is not int or config.max_iterations < 1 or
                not isfinite(config.c1) or not isfinite(config.c2) or config.c1 < 0 or config.c2 < 0 or
                type(config.all_possible_transitions) is not bool or not isinstance(label_catalog, frozenset) or
                "O" not in label_catalog or any(not isinstance(label, str) or not label for label in label_catalog)):
            raise ValueError("Explicit valid CRF settings and BIO catalog are required")
        self.config = config
        self.label_catalog = label_catalog
        self._model: Any = None

    def fit_train(self, examples: Sequence[BioTrainingExample]) -> None:
        if not examples:
            raise ValueError("Train examples are required")
        for example in examples:
            if (not isinstance(example, BioTrainingExample) or example.split != "train" or
                    not isinstance(example.text, str) or not example.tokens or len(example.tokens) != len(example.labels)):
                raise ValueError("Explicit aligned train labels are required")
            previous_end = 0
            for token in example.tokens:
                if (not isinstance(token, TokenSpan) or token.start < previous_end or token.end <= token.start or
                        token.end > len(example.text) or token.text != example.text[token.start:token.end]):
                    raise ValueError("Invalid original-text offsets")
                previous_end = token.end
            _validate_bio(example.labels, self.label_catalog)
        model_type = _crf()
        model = model_type(algorithm="lbfgs", c1=self.config.c1, c2=self.config.c2,
                           max_iterations=self.config.max_iterations,
                           all_possible_transitions=self.config.all_possible_transitions)
        model.fit([[_features(x.tokens, index, self.config) for index in range(len(x.tokens))] for x in examples],
                  [list(x.labels) for x in examples])
        self._model = model

    def native_bytes(self) -> bytes:
        """Export only the locally fitted CRFsuite model, without pickle."""
        from pathlib import Path
        if self._model is None:
            raise RuntimeError("Fit CRF before export")
        return Path(self._model.modelfile.name).read_bytes()

    def predict(self, tokens: Sequence[TokenSpan]) -> tuple[str, ...]:
        if self._model is None:
            raise RuntimeError("The baseline has not been fitted")
        if not tokens or any(not isinstance(token, TokenSpan) for token in tokens):
            raise ValueError("Explicit tokens are required")
        labels = self._model.predict_single([_features(tokens, index, self.config) for index in range(len(tokens))])
        _validate_bio(labels, self.label_catalog)
        return tuple(labels)
