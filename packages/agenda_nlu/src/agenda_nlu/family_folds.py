"""Deterministic grouped internal folds, isolated from external evaluation splits."""
from collections import Counter, defaultdict
from dataclasses import replace
import unicodedata

from .weak_training import Record
from .bio_alignment import EntitySpan


def _normalized(text):
    return ' '.join(unicodedata.normalize('NFKC', text).casefold().split())


def family_folds(training, k=3):
    """Split training records by connected group/text, preserving intent coverage.

    Identical normalized texts connect their groups. Validation records are copies;
    no caller record is mutated. Raises ValueError if the constraints cannot hold.
    """
    if not isinstance(training, list) or not training or type(k) is not int or k < 2:
        raise ValueError('Expected nonempty training list and at least two folds')
    ids, groups, text_groups = set(), defaultdict(list), defaultdict(set)
    for row in training:
        if (not isinstance(row, Record) or row.split != 'train' or
                any(not isinstance(value, str) or not value.strip() or value != value.strip()
                    for value in (row.id, row.text, row.group, row.intent, row.source)) or
                len(row.text) > 512 or row.id in ids):
            raise ValueError('Invalid or duplicate training record')
        if (not isinstance(row.spans, tuple) or any(
                not isinstance(span, EntitySpan) or type(span.start) is not int or type(span.end) is not int
                or not 0 <= span.start < span.end <= len(row.text)
                or not isinstance(span.entity_type, str) or not span.entity_type.strip()
                for span in row.spans)):
            raise ValueError('Invalid entity spans')
        ordered_spans = sorted(row.spans, key=lambda span: (span.start, span.end))
        if any(left.end > right.start for left, right in zip(ordered_spans, ordered_spans[1:])):
            raise ValueError('Overlapping entity spans')
        ids.add(row.id)
        groups[row.group].append(row)
        text_groups[_normalized(row.text)].add(row.group)
    parent = {group: group for group in groups}

    def root(group):
        while parent[group] != group:
            parent[group] = parent[parent[group]]
            group = parent[group]
        return group

    for names in text_groups.values():
        roots = sorted({root(name) for name in names})
        for other in roots[1:]:
            parent[other] = roots[0]
    components = defaultdict(list)
    for group, rows in groups.items():
        components[root(group)].extend(rows)
    if len(components) < k:
        raise ValueError('Not enough independent families for folds')
    intent_groups = Counter(intent for rows in components.values() for intent in {r.intent for r in rows})
    if any(count < 2 for count in intent_groups.values()):
        raise ValueError('Every intent needs at least two independent families')
    parts = []
    for name, rows in components.items():
        counts = Counter(row.intent for row in rows)
        parts.append((name, sorted(rows, key=lambda row: row.id), counts))
    parts.sort(key=lambda p: (min(intent_groups[i] for i in p[2]), -len(p[2]), -len(p[1]), p[0]))

    # Incremental constraint search: the last family of any intent cannot enter
    # the sole fold already containing that intent. Empty-fold symmetry is pruned.
    fold_groups = [Counter() for _ in range(k)]
    fold_rows = [0] * k
    remaining = intent_groups.copy()
    chosen = [-1] * len(parts)
    choices = [None] * len(parts)
    index = 0
    while index >= 0 and index < len(parts):
        _, rows, counts = parts[index]
        if choices[index] is None:
            empty = next((f for f in range(k) if fold_rows[f] == 0), None)
            candidates = []
            for fold in range(k):
                if fold_rows[fold] == 0 and fold != empty:
                    continue
                empty_after = sum(size == 0 for size in fold_rows) - (fold_rows[fold] == 0)
                if empty_after > len(parts) - index - 1:
                    continue
                if any(remaining[intent] == 1 and fold_groups[fold][intent] == intent_groups[intent] - 1
                       for intent in counts):
                    continue
                candidates.append(fold)
            candidates.sort(key=lambda f: (sum(fold_groups[f][i] for i in counts), fold_rows[f], f))
            choices[index] = candidates
        if choices[index]:
            fold = choices[index].pop(0)
            chosen[index] = fold
            fold_rows[fold] += len(rows)
            for intent in counts:
                remaining[intent] -= 1
                fold_groups[fold][intent] += 1
            index += 1
        else:
            choices[index] = None
            index -= 1
            if index >= 0:
                fold = chosen[index]
                _, previous, prev_counts = parts[index]
                fold_rows[fold] -= len(previous)
                for intent in prev_counts:
                    remaining[intent] += 1
                    fold_groups[fold][intent] -= 1
    if index < 0 or any(size == 0 for size in fold_rows):
        raise ValueError('No valid family partition')
    ordered = sorted(training, key=lambda row: row.id)
    family_fold = {root(row.group): chosen[index] for index, (_, rows, _) in enumerate(parts) for row in rows}
    return [([row for row in ordered if family_fold[root(row.group)] != fold],
             [replace(row, split='validation') for row in ordered if family_fold[root(row.group)] == fold])
            for fold in range(k)]
