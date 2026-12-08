#!/usr/bin/env python3
"""Check a caller-selected JSONL layout without selecting an annotation schema."""

import argparse
import hashlib
import json
import sys
from pathlib import Path


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def reject_non_json_constant(_constant):
    raise ValueError("invalid JSON constant")


def validate(files, layout):
    errors = []
    text_hashes = {}
    ids = set()
    groups = {}
    count = 0

    def error(split, line, message):
        errors.append(f"{split}: línea {line}: {message}")

    for split, path in files:
        try:
            stream = Path(path).open(encoding="utf-8", errors="strict")
            with stream:
                for line_number, line in enumerate(stream, 1):
                    count += 1
                    try:
                        record = json.loads(
                            line,
                            object_pairs_hook=unique_object,
                            parse_constant=reject_non_json_constant,
                        )
                    except (json.JSONDecodeError, ValueError):
                        error(split, line_number, "JSON inválido o clave duplicada")
                        continue
                    if not isinstance(record, dict):
                        error(split, line_number, "se esperaba un objeto JSON")
                        continue

                    text = record.get(layout.text)
                    entities = record.get(layout.entities)
                    if not isinstance(text, str) or not text:
                        error(split, line_number, "texto ausente o inválido")
                    else:
                        try:
                            digest = hashlib.sha256(text.encode("utf-8")).digest()
                        except UnicodeEncodeError:
                            error(split, line_number, "texto Unicode inválido")
                        else:
                            if digest in text_hashes:
                                error(split, line_number, "texto duplicado")
                            else:
                                text_hashes[digest] = split

                    if layout.id_field:
                        record_id = record.get(layout.id_field)
                        if not isinstance(record_id, str) or not record_id:
                            error(split, line_number, "identificador ausente o inválido")
                        elif record_id in ids:
                            error(split, line_number, "identificador duplicado")
                        else:
                            ids.add(record_id)

                    for field in layout.group_field + layout.optional_group_field:
                        group = record.get(field)
                        if group is None and field in layout.optional_group_field:
                            continue
                        if not isinstance(group, str) or not group:
                            error(split, line_number, "grupo inválido")
                            continue
                        key = (field, group)
                        if key in groups and groups[key] != split:
                            error(split, line_number, "grupo presente en varios splits")
                        else:
                            groups[key] = split

                    if not isinstance(entities, list):
                        error(split, line_number, "lista de entidades ausente o inválida")
                        continue
                    if not isinstance(text, str) or not text:
                        continue
                    spans = []
                    for entity in entities:
                        if not isinstance(entity, dict):
                            error(split, line_number, "entidad inválida")
                            continue
                        start = entity.get(layout.start)
                        end = entity.get(layout.end)
                        if type(start) is not int or type(end) is not int or not 0 <= start < end <= len(text):
                            error(split, line_number, "offset Unicode fuera de rango")
                            continue
                        if layout.value:
                            value = entity.get(layout.value)
                            if not isinstance(value, str) or value != text[start:end]:
                                error(split, line_number, "valor no coincide con el span")
                        spans.append((start, end))
                    spans.sort()
                    if any(current[0] < previous[1] for previous, current in zip(spans, spans[1:])):
                        error(split, line_number, "entidades solapadas")
        except (OSError, UnicodeDecodeError):
            errors.append(f"{split}: no se pudo leer el archivo UTF-8")
    if count == 0:
        errors.append("no se encontraron registros")
    return count, errors


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", action="append", nargs=2, metavar=("NOMBRE", "ARCHIVO"), required=True)
    parser.add_argument("--text", required=True, help="nombre del campo de texto")
    parser.add_argument("--entities", required=True, help="nombre de la lista de entidades")
    parser.add_argument("--start", required=True, help="nombre del campo de inicio")
    parser.add_argument("--end", required=True, help="nombre del campo de fin exclusivo")
    parser.add_argument("--value", help="nombre del campo de valor literal de entidad")
    parser.add_argument("--id-field", help="nombre del campo identificador único")
    parser.add_argument("--group-field", action="append", default=[], help="campo de grupo obligatorio; repetible")
    parser.add_argument("--optional-group-field", action="append", default=[], help="campo de grupo opcional; repetible")
    args = parser.parse_args(argv)
    if set(args.group_field) & set(args.optional_group_field):
        parser.error("un campo de grupo no puede ser obligatorio y opcional a la vez")
    count, errors = validate(args.split, args)
    for message in errors:
        print(message, file=sys.stderr)
    print(f"Registros: {count}; errores: {len(errors)}")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
