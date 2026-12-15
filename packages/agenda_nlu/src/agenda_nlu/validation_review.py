"""Read-only weak-label review of the reserved development validation panel."""
from collections import Counter
import re

from .auto_pipeline import save
from .curation import encode
from .integral_evaluation import DOCS, development
from .pilot import digest

VERSION = 'validation-review-es-v1'
# These patterns locate candidates for human review; they are not annotation rules.
TITLE_CHANGE = re.compile(
    r'\b(?:cambia|modifica|actualiza)\s+el\s+título\s+de\s+(?P<reference>.+?)\s+del\s+'
    r'\d{1,2}\s+de\s+[a-záéíóúñ]+(?:\s+de\s+\d{4})?\s+a\s+[«“"](?P<title>[^»”"]+)[»”"]', re.I)
TIME = re.compile(
    r'\ba\s+las?\s+\d{1,2}(?:\s+y\s+(?:\d{1,2}|cuarto|media)|\s+en\s+punto)'
    r'(?:\s+de\s+la\s+(?:mañana|tarde|noche))?\b', re.I)


def coverage(row, span, labels):
    start, end = span
    overlaps = [e for e in row['entities'] if e['label'] in labels and e['start'] < end and start < e['end']]
    if any(e['start'] <= start and e['end'] >= end for e in overlaps):
        return None
    return 'subspan' if overlaps else 'omission'


def inspect(row):
    if row['split'] != 'validation':
        raise ValueError('Only validation records can be reviewed')
    signals = []
    if row['intent'] == 'UPDATE_EVENT':
        for match in TITLE_CHANGE.finditer(row['text']):
            for field, labels in (('reference', {'EVENT_REFERENCE'}), ('title', {'CHANGE', 'EVENT_TITLE'})):
                status = coverage(row, match.span(field), labels)
                if status:
                    signals.append(dict(kind=field, issue=status, start=match.start(field), end=match.end(field)))
    if row['intent'] in ('CHECK_AVAILABILITY', 'CREATE_EVENT'):
        for match in TIME.finditer(row['text']):
            status = coverage(row, match.span(), {'TIME', 'END_TIME'})
            if status:
                signals.append(dict(kind='time', issue=status, start=match.start(), end=match.end()))
    return signals


def review():
    _, rows = development()
    if len(rows) != 139 or any(row['split'] != 'validation' for row in rows):
        raise ValueError('Unexpected validation panel')
    findings = []
    for row in rows:
        signals = inspect(row)
        if signals:
            findings.append(dict(id=row['id'], original_sha256=digest(encode([row])),
                                 intent=row['intent'], signals=signals))
    counts = Counter((item['intent'], signal['kind'], signal['issue'])
                     for item in findings for signal in item['signals'])
    report = dict(version=VERSION, scope='diagnostic only; weak labels unchanged',
                  validation_sha256=digest(encode(rows)), validation_count=len(rows),
                  findings=findings,
                  counts=[dict(intent=intent, kind=kind, issue=issue, count=count)
                          for (intent, kind, issue), count in sorted(counts.items())],
                  limitations=['Pattern-based signals are incomplete and require owner review.',
                               'CHANGE versus EVENT_TITLE remains undecided.'],
                  owner_approved=False, training_used=False, model_evaluated=False,
                  test_accessed=False, holdout_accessed=False)
    save(DOCS / 'EVIDENCIA-REVISION-VALIDACION.json', report)
    return report


if __name__ == '__main__':
    print(review()['counts'])
