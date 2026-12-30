"""Candidate code-point BPE built only from explicitly supplied train text.

No external vocabulary, weights, data loading or model execution is involved.
The frozen tokenizer retains vocabulary and merge rules, never training texts.
"""

from collections import Counter
from dataclasses import dataclass
from typing import Iterable

from .tokenizers import TokenSpan, _tokens


@dataclass(frozen=True)
class BpeConfig:
    pad_token: str
    unknown_token: str
    extra_special_tokens: tuple[str, ...]
    max_vocabulary_size: int
    max_merges: int
    min_pair_frequency: int


def _special(config: BpeConfig) -> tuple[str, ...]:
    if not isinstance(config.extra_special_tokens, tuple):
        raise ValueError("Special tokens must be an immutable tuple")
    special = (config.pad_token, config.unknown_token, *config.extra_special_tokens)
    if any(not isinstance(token, str) or not token for token in special) or len(set(special)) != len(special):
        raise ValueError("Special tokens must be distinct nonempty strings")
    if (type(config.max_vocabulary_size) is not int or config.max_vocabulary_size < len(special) or
            type(config.max_merges) is not int or config.max_merges < 0 or
            type(config.min_pair_frequency) is not int or config.min_pair_frequency < 1):
        raise ValueError("Explicit BPE limits are invalid")
    return special


def _merge_symbols(symbols: tuple[str, ...], pair: tuple[str, str]) -> tuple[str, ...]:
    merged: list[str] = []
    index = 0
    while index < len(symbols):
        if index + 1 < len(symbols) and (symbols[index], symbols[index + 1]) == pair:
            merged.append(symbols[index] + symbols[index + 1])
            index += 2
        else:
            merged.append(symbols[index])
            index += 1
    return tuple(merged)


@dataclass(frozen=True)
class FrozenBpeTokenizer:
    config: BpeConfig
    vocabulary: tuple[str, ...]
    merges: tuple[tuple[str, str], ...]

    def __post_init__(self) -> None:
        special = _special(self.config)
        if (not isinstance(self.vocabulary, tuple) or not isinstance(self.merges, tuple) or
                self.vocabulary[:len(special)] != special or
                any(not isinstance(token, str) or not token for token in self.vocabulary) or
                len(set(self.vocabulary)) != len(self.vocabulary) or
                len(self.vocabulary) > self.config.max_vocabulary_size or len(self.merges) > self.config.max_merges):
            raise ValueError("Invalid frozen BPE vocabulary")
        # Every non-special vocabulary item is either a base code point or a
        # merge produced in sequence; prevent ambiguous or unresolvable rules.
        generated = {token for token in self.vocabulary[len(special):] if len(token) == 1}
        for pair in self.merges:
            if (not isinstance(pair, tuple) or len(pair) != 2 or
                    any(not isinstance(part, str) or not part for part in pair) or
                    pair[0] not in generated or pair[1] not in generated):
                raise ValueError("Invalid BPE merge dependency")
            result = pair[0] + pair[1]
            if result in generated or result in special or result not in self.vocabulary:
                raise ValueError("Invalid BPE merge output")
            generated.add(result)
        if generated != set(self.vocabulary[len(special):]):
            raise ValueError("Vocabulary contains an unresolvable BPE token")

    @property
    def pad_id(self) -> int:
        return 0

    @property
    def unknown_id(self) -> int:
        return 1

    def encode(self, text: str) -> tuple[TokenSpan, ...]:
        mapping = {token: index for index, token in enumerate(self.vocabulary)}
        reserved = set(_special(self.config))
        output: list[TokenSpan] = []
        # The shared word splitter covers all non-whitespace code points and
        # never applies merges across a word/punctuation or whitespace boundary.
        for word, start, _ in _tokens(text, "word"):
            pieces = [(character, start + index, start + index + 1) for index, character in enumerate(word)]
            for left, right in self.merges:
                combined: list[tuple[str, int, int]] = []
                index = 0
                while index < len(pieces):
                    if index + 1 < len(pieces) and pieces[index][0] == left and pieces[index + 1][0] == right:
                        combined.append((left + right, pieces[index][1], pieces[index + 1][2]))
                        index += 2
                    else:
                        combined.append(pieces[index])
                        index += 1
                pieces = combined
            for piece, begin, end in pieces:
                if text[begin:end] != piece:
                    raise ValueError("BPE offset mismatch")
                output.append(TokenSpan(piece, begin, end, self.unknown_id if piece in reserved else mapping.get(piece, self.unknown_id)))
        return tuple(output)


def build_bpe_from_train(train_examples: Iterable[str], config: BpeConfig) -> FrozenBpeTokenizer:
    """Learn deterministic merges from supplied train examples and freeze them.

    If the complete training alphabet cannot fit, fail instead of truncating it.
    Pair-frequency ties use Unicode code-point ordering; no text normalization.
    """
    special = _special(config)
    if isinstance(train_examples, (str, bytes)):
        raise TypeError("Train examples must be an iterable of strings")
    sequences: Counter[tuple[str, ...]] = Counter()
    alphabet: set[str] = set()
    for text in train_examples:
        for word, _, _ in _tokens(text, "word"):
            symbols = tuple(word)
            alphabet.update(symbols)
            sequences[symbols] += 1
    if not alphabet:
        raise ValueError("Train examples contain no tokens")
    if alphabet.intersection(special) or len(special) + len(alphabet) > config.max_vocabulary_size:
        raise ValueError("Training alphabet cannot fit without collision or truncation")
    vocab = [*special, *sorted(alphabet)]
    known = set(vocab)
    merges: list[tuple[str, str]] = []
    while len(merges) < config.max_merges and len(vocab) < config.max_vocabulary_size:
        counts: Counter[tuple[str, str]] = Counter()
        for sequence, frequency in sequences.items():
            for index in range(len(sequence) - 1):
                pair = (sequence[index], sequence[index + 1])
                if pair[0] + pair[1] not in known:
                    counts[pair] += frequency
        eligible = [(pair, count) for pair, count in counts.items() if count >= config.min_pair_frequency]
        if not eligible:
            break
        pair = min(eligible, key=lambda entry: (-entry[1], entry[0]))[0]
        merges.append(pair)
        vocab.append(pair[0] + pair[1])
        known.add(pair[0] + pair[1])
        updated: Counter[tuple[str, ...]] = Counter()
        for sequence, frequency in sequences.items():
            updated[_merge_symbols(sequence, pair)] += frequency
        sequences = updated
    return FrozenBpeTokenizer(config=config, vocabulary=tuple(vocab), merges=tuple(merges))
