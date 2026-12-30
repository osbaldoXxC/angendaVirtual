"""Train-only vocabulary builders and frozen Unicode-offset tokenizers.

This module does not load examples, infer labels, train a model or serve NLU.
Offsets are Python Unicode code-point indices into the exact input string.
"""

from collections import Counter
from dataclasses import dataclass
from types import MappingProxyType
from typing import Iterable, Literal, Mapping, NamedTuple
import unicodedata

TokenizerKind = Literal["word", "character"]


@dataclass(frozen=True)
class VocabularyConfig:
    kind: TokenizerKind
    pad_token: str
    unknown_token: str
    extra_special_tokens: tuple[str, ...]
    min_frequency: int
    max_vocabulary_size: int


class TokenSpan(NamedTuple):
    text: str
    start: int
    end: int
    token_id: int


def _tokens(text: str, kind: TokenizerKind) -> Iterable[tuple[str, int, int]]:
    if not isinstance(text, str):
        raise TypeError("Examples must be strings")
    if kind == "character":
        for index, character in enumerate(text):
            if not character.isspace():
                yield character, index, index + 1
        return
    index = 0
    while index < len(text):
        if text[index].isspace():
            index += 1
            continue
        start = index
        if unicodedata.category(text[index])[0] in ("L", "M", "N"):
            index += 1
            while index < len(text) and unicodedata.category(text[index])[0] in ("L", "M", "N"):
                index += 1
        else:
            index += 1
        yield text[start:index], start, index


def _validate_config(config: VocabularyConfig) -> tuple[str, ...]:
    if config.kind not in ("word", "character"):
        raise ValueError("Unsupported tokenizer kind")
    if not isinstance(config.extra_special_tokens, tuple):
        raise ValueError("Extra special tokens must be an immutable tuple")
    special = (config.pad_token, config.unknown_token, *config.extra_special_tokens)
    if any(not isinstance(token, str) or not token for token in special) or len(set(special)) != len(special):
        raise ValueError("Special tokens must be nonempty and distinct")
    if type(config.min_frequency) is not int or config.min_frequency < 1:
        raise ValueError("Minimum frequency must be positive")
    if type(config.max_vocabulary_size) is not int or config.max_vocabulary_size < len(special):
        raise ValueError("Vocabulary size must fit all special tokens")
    return special


@dataclass(frozen=True)
class FrozenTokenizer:
    """Immutable vocabulary. Encoding never updates counts or vocabulary."""

    config: VocabularyConfig
    vocabulary: tuple[str, ...]

    def __post_init__(self) -> None:
        special = _validate_config(self.config)
        if (not isinstance(self.vocabulary, tuple) or self.vocabulary[:len(special)] != special or
                any(not isinstance(token, str) or not token for token in self.vocabulary) or
                len(set(self.vocabulary)) != len(self.vocabulary) or
                len(self.vocabulary) > self.config.max_vocabulary_size):
            raise ValueError("Invalid frozen vocabulary")

    @property
    def token_to_id(self) -> Mapping[str, int]:
        return MappingProxyType({token: index for index, token in enumerate(self.vocabulary)})

    @property
    def pad_id(self) -> int:
        return 0

    @property
    def unknown_id(self) -> int:
        return 1

    def encode(self, text: str) -> tuple[TokenSpan, ...]:
        mapping = self.token_to_id
        special = set(_validate_config(self.config))
        return tuple(TokenSpan(token, start, end, self.unknown_id if token in special else mapping.get(token, self.unknown_id))
                     for token, start, end in _tokens(text, self.config.kind))


def build_from_train(train_examples: Iterable[str], config: VocabularyConfig) -> FrozenTokenizer:
    """Build exclusively from the explicitly supplied train split; freeze on return.

    Ordering is frequency descending then Unicode code-point order. Input text is
    not normalized, lowercased, truncated or retained in the tokenizer.
    """
    special = _validate_config(config)
    if isinstance(train_examples, (str, bytes)):
        raise TypeError("Train examples must be an iterable of strings")
    counts: Counter[str] = Counter()
    for example in train_examples:
        counts.update(token for token, _, _ in _tokens(example, config.kind) if token not in special)
    selected = sorted((token for token, count in counts.items() if count >= config.min_frequency),
                      key=lambda token: (-counts[token], token))
    capacity = config.max_vocabulary_size - len(special)
    return FrozenTokenizer(config=config, vocabulary=(*special, *selected[:capacity]))
