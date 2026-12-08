#!/usr/bin/env python3
"""Compare two caller-configured independent annotation exports locally."""

import argparse
import json
import sys
from pathlib import Path

from validate_jsonl import reject_non_json_constant, unique_object


def read_reviews(path, label, layout):
    records = {}
    errors = []
    count = 0
    try:
        with Path(path).open(encoding="utf-8", errors="strict") as stream:
            for line_number, line in enumerate(stream, 1):
                count += 1
                try:
                    record = json.loads(
                        line,
                        object_pairs_hook=unique_object,
                        parse_constant=reject_non_json_constant,
                    )
                    if not isinstance(record, dict):
                        raise ValueError
                    identifier = record[layout.id_field]
                    text = record[layout.text]
                    intent = record[layout.intent]
                    entities = record[layout.entities]
                    if not all(
                        isinstance(value, str) and value
                        for value in (identifier, text, intent)
                    ):
                        raise ValueError
                    # Reject lone surrogate escapes even though json.loads accepts them.
                    text.encode("utf-8")
                    if not isinstance(entities, list) or identifier in records:
                        raise ValueError
                    spans = []
                    for entity in entities:
                        if not isinstance(entity, dict):
                            raise ValueError
                        kind = entity[layout.entity_type]
                        start, end = entity[layout.start], entity[layout.end]
                        if (
                            not isinstance(kind, str)
                            or not kind
                            or type(start) is not int
                            or type(end) is not int
                            or not 0 <= start < end <= len(text)
                        ):
                            raise ValueError
                        if layout.value and entity.get(layout.value) != text[start:end]:
                            raise ValueError
                        spans.append((start, end, kind))
                    spans.sort()
                    if any(
                        current[0] < previous[1]
                        for previous, current in zip(spans, spans[1:])
                    ):
                        raise ValueError
                    records[identifier] = (line_number, text, intent, tuple(spans))
                except (KeyError, ValueError, UnicodeEncodeError, json.JSONDecodeError):
                    errors.append(f"{label}: línea {line_number}: registro inválido o ID duplicado")
    except (OSError, UnicodeDecodeError):
        errors.append(f"{label}: no se pudo leer el archivo UTF-8")
    if not count:
        errors.append(f"{label}: no se encontraron registros")
    return records, errors


def compare(first, second):
    issues = []
    for identifier, (line, text, intent, spans) in first.items():
        other = second.get(identifier)
        if other is None:
            issues.append(f"Revisión 1: línea {line}: falta en revisión 2")
            continue
        other_line, other_text, other_intent, other_spans = other
        location = f"Revisión 1: línea {line}; revisión 2: línea {other_line}"
        if text != other_text:
            issues.append(f"{location}: texto diferente")
            continue
        if intent != other_intent:
            issues.append(f"{location}: intención diferente")
        if spans != other_spans:
            issues.append(f"{location}: entidades diferentes")
    for identifier, (line, _, _, _) in second.items():
        if identifier not in first:
            issues.append(f"Revisión 2: línea {line}: falta en revisión 1")
    return issues


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--review", action="append", nargs=2,
        metavar=("REVISOR", "ARCHIVO"), required=True,
    )
    parser.add_argument("--id-field", required=True)
    parser.add_argument("--text", required=True)
    parser.add_argument("--intent", required=True)
    parser.add_argument("--entities", required=True)
    parser.add_argument("--entity-type", required=True)
    parser.add_argument("--start", required=True)
    parser.add_argument("--end", required=True)
    parser.add_argument("--value")
    args = parser.parse_args(argv)
    if len(args.review) != 2:
        parser.error("se requieren exactamente dos archivos de revisión")
    first_reviewer, first_path = args.review[0]
    second_reviewer, second_path = args.review[1]
    if (
        not first_reviewer.strip()
        or not second_reviewer.strip()
        or first_reviewer.strip().casefold() == second_reviewer.strip().casefold()
    ):
        parser.error("se requieren dos identificadores de revisor distintos")
    try:
        if Path(first_path).samefile(second_path):
            parser.error("se requieren dos archivos de revisión distintos")
    except OSError:
        # File errors are reported below without revealing paths.
        pass

    first, first_errors = read_reviews(first_path, "Revisión 1", args)
    second, second_errors = read_reviews(second_path, "Revisión 2", args)
    issues = first_errors + second_errors
    # Invalid inputs must not be mistaken for complete or comparable reviews.
    if not issues:
        issues.extend(compare(first, second))
    for message in issues:
        print(message, file=sys.stderr)
    print(
        f"Revisión 1: {len(first)} registros; revisión 2: {len(second)} registros; "
        f"incidencias: {len(issues)}"
    )
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
