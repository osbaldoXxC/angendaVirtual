"""Explicit span-to-BIO conversion on original Unicode code-point offsets.

No tokenizer fitting, entity detection, normalization or dataset I/O occurs here.
"""

from dataclasses import dataclass
from typing import Mapping, Sequence

from .tokenizers import TokenSpan


@dataclass(frozen=True)
class EntitySpan:
    start: int
    end: int
    entity_type: str


def spans_to_bio_ids(
    text: str,
    tokens: Sequence[TokenSpan],
    entities: Sequence[EntitySpan],
    label_ids: Mapping[str, int],
) -> tuple[int, ...]:
    """Map explicit non-overlapping spans to caller-supplied O/B-/I- IDs.

    Boundaries are [start, end), measured in Python Unicode code points. Entity
    boundaries must coincide exactly with token boundaries; whitespace between
    tokens may be inside an entity, but unrepresented non-whitespace is rejected.
    """
    if not isinstance(text, str):
        raise TypeError("Text must be a string")
    if not isinstance(label_ids, Mapping) or "O" not in label_ids:
        raise ValueError("An explicit BIO catalog with O is required")
    if any(not isinstance(name, str) or not name or type(index) is not int or index < 0
           for name, index in label_ids.items()) or len(set(label_ids.values())) != len(label_ids):
        raise ValueError("BIO label IDs must be unique nonnegative integers")
    previous_end = 0
    for token in tokens:
        if (not isinstance(token, TokenSpan) or type(token.start) is not int or type(token.end) is not int or
                token.start < previous_end or token.end <= token.start or token.end > len(text) or
                token.text != text[token.start:token.end] or not text[previous_end:token.start].isspace() and token.start != previous_end):
            raise ValueError("Tokens must preserve ordered original text and offsets")
        previous_end = token.end
    if previous_end < len(text) and not text[previous_end:].isspace():
        raise ValueError("Tokenization omits non-whitespace text")
    ordered: list[EntitySpan] = []
    for entity in entities:
        if (not isinstance(entity, EntitySpan) or type(entity.start) is not int or type(entity.end) is not int or
                not 0 <= entity.start < entity.end <= len(text) or
                not isinstance(entity.entity_type, str) or not entity.entity_type or entity.entity_type != entity.entity_type.strip()):
            raise ValueError("Invalid entity span")
        ordered.append(entity)
    ordered.sort(key=lambda entity: (entity.start, entity.end))
    result = [label_ids["O"]] * len(tokens)
    previous_entity_end = 0
    for entity in ordered:
        if entity.start < previous_entity_end:
            raise ValueError("Overlapping entities are unsupported")
        previous_entity_end = entity.end
        covered = [index for index, token in enumerate(tokens)
                   if token.start >= entity.start and token.end <= entity.end]
        if (not covered or tokens[covered[0]].start != entity.start or tokens[covered[-1]].end != entity.end or
                covered != list(range(covered[0], covered[-1] + 1))):
            raise ValueError("Entity span does not align exactly with tokens")
        begin = f"B-{entity.entity_type}"
        inside = f"I-{entity.entity_type}"
        if begin not in label_ids or (len(covered) > 1 and inside not in label_ids):
            raise ValueError("Entity is missing from the explicit BIO catalog")
        result[covered[0]] = label_ids[begin]
        for index in covered[1:]:
            result[index] = label_ids[inside]
    return tuple(result)
