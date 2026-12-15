import unittest

from agenda_nlu.curation import encode
from agenda_nlu.pilot import digest
from agenda_nlu.role_increment import augment, render, guarded_pattern, GROUPS, PATTERNS


def source(intent, group, text, entities):
    spans = []
    for label, value in entities:
        start = text.index(value)
        spans.append(dict(label=label, value=value, start=start, end=start + len(value)))
    return dict(id='sample-' + intent, group=group, split='train', text=text, intent=intent,
                entities=spans, source='fixture-v1', reviewed_by_human=False)


def fixtures():
    availability = source('CHECK_AVAILABILITY', sorted(GROUPS['CHECK_AVAILABILITY'])[0],
                          'Tengo espacio mañana a las 09:00.', [('DATE', 'mañana'), ('TIME', '09:00')])
    update = source('UPDATE_EVENT', sorted(GROUPS['UPDATE_EVENT'])[0],
                    'Cambia mi cita a la sala roja.', [('EVENT_REFERENCE', 'mi cita'), ('LOCATION', 'la sala roja')])
    return [availability, update]


def test_deterministic_train_only_and_literal_provenance():
    rows = fixtures()
    result = augment(rows, [], {})
    assert encode(result) == encode(augment(rows, [], {}))
    assert result[:2] == rows
    assert len(result) == 6
    for row in result[2:]:
        original = next(r for r in rows if r['id'] == row['source_id'])
        assert row['group'] == original['group'] and row['split'] == 'train'
        assert row['reviewed_by_human'] is False
        assert row['source_origin'] == original['source']
        assert row['source_sha256'] == digest(encode([original]))
        assert {(e['label'], e['value']) for e in row['entities']} == {(e['label'], e['value']) for e in original['entities']}
        assert all(row['text'][e['start']:e['end']] == e['value'] for e in row['entities'])


def test_guard_text_hash_id_and_nontrain_group():
    rows = fixtures()
    first, _ = render(rows[0], PATTERNS[rows[0]['intent']][0])
    guarded = augment(rows, [first.upper()], {})
    assert all(r['text'] != first for r in guarded[2:])
    indexed = {'reserved': dict(text_sha256=digest(first.encode('utf8')), group='other', split='holdout')}
    assert all(r['text'] != first for r in augment(rows, [], indexed)[2:])
    indexed['reserved']['group'] = rows[0]['group']
    assert all(r['intent'] != rows[0]['intent'] for r in augment(rows, [], indexed)[2:])
    candidate = augment(rows, [], {})[2]
    indexed = {candidate['id']: dict(text_sha256='0' * 64, group='other', split='test')}
    assert candidate['id'] not in [r['id'] for r in augment(rows, [], indexed)[2:]]


def test_excludes_reviewed_and_validation_rows():
    rows = fixtures()
    rows[0]['reviewed_by_human'] = True
    rows[1]['split'] = 'validation'
    assert augment(rows, [], {}) == rows


class RoleIncrementTests(unittest.TestCase):
    def test_provenance(self):
        test_deterministic_train_only_and_literal_provenance()

    def test_guards(self):
        test_guard_text_hash_id_and_nontrain_group()

    def test_protected_shape_excludes_family(self):
        pattern = PATTERNS['UPDATE_EVENT'][0]
        self.assertTrue(guarded_pattern(pattern, ['Cambia el sitio de otra cita por el patio azul.']))
        result = augment(fixtures(), ['Cambia el sitio de otra cita por el patio azul.'], {})
        self.assertFalse(any(r.get('pattern_sha256') == digest(pattern.encode('utf8')) for r in result))
        self.assertEqual({r['intent'] for r in result[2:]}, set(GROUPS))

    def test_exclusions(self):
        test_excludes_reviewed_and_validation_rows()
