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


def _validate_tokens(text: str, tokens: Sequence[TokenSpan]) -> None:
    if not isinstance(text, str):
        raise TypeError("Text must be a string")
    previous_end = 0
    for token in tokens:
        if (not isinstance(token, TokenSpan) or type(token.start) is not int or type(token.end) is not int or
                token.start < previous_end or token.end <= token.start or token.end > len(text) or
                token.text != text[token.start:token.end] or not text[previous_end:token.start].isspace() and token.start != previous_end):
            raise ValueError("Tokens must preserve ordered original text and offsets")
        previous_end = token.end
    if previous_end < len(text) and not text[previous_end:].isspace():
        raise ValueError("Tokenization omits non-whitespace text")


def _validate_catalog(label_ids: Mapping[str, int]) -> None:
    if not isinstance(label_ids, Mapping) or "O" not in label_ids:
        raise ValueError("An explicit BIO catalog with O is required")
    if any(not isinstance(name, str) or not name or type(index) is not int or index < 0
           for name, index in label_ids.items()) or len(set(label_ids.values())) != len(label_ids):
        raise ValueError("BIO label IDs must be unique nonnegative integers")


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
    _validate_tokens(text, tokens)
    _validate_catalog(label_ids)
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


def bio_ids_to_spans(
    text: str,
    tokens: Sequence[TokenSpan],
    predicted_ids: Sequence[int],
    label_ids: Mapping[str, int],
) -> tuple[EntitySpan, ...]:
    """Decode explicit BIO IDs without repairing invalid transitions.

    An entity extends from its B-token start to its last I-token end, including
    any original whitespace between those tokens. Offsets remain code points.
    """
    _validate_tokens(text, tokens)
    _validate_catalog(label_ids)
    if len(predicted_ids) != len(tokens):
        raise ValueError("Each token requires exactly one prediction")
    id_to_label = {value: name for name, value in label_ids.items()}
    result: list[EntitySpan] = []
    current_type: str | None = None
    current_start = 0
    current_end = 0
    for token, predicted in zip(tokens, predicted_ids):
        if type(predicted) is not int or predicted not in id_to_label:
            raise ValueError("Unknown BIO prediction")
        label = id_to_label[predicted]
        if label == "O":
            if current_type is not None:
                result.append(EntitySpan(current_start, current_end, current_type))
                current_type = None
            continue
        if (len(label) < 3 or label[0] not in ("B", "I") or label[1] != "-" or
                not label[2:].strip() or label[2:] != label[2:].strip()):
            raise ValueError("Invalid BIO label")
        entity_type = label[2:]
        if label[0] == "B":
            if current_type is not None:
                result.append(EntitySpan(current_start, current_end, current_type))
            current_type, current_start, current_end = entity_type, token.start, token.end
        elif current_type != entity_type:
            raise ValueError("I label must follow B or I of the same type")
        else:
            current_end = token.end
    if current_type is not None:
        result.append(EntitySpan(current_start, current_end, current_type))
    return tuple(result)
