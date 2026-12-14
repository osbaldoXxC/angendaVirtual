import copy
import unittest

from agenda_nlu.title_repair import repair


def row(identity, text, *, split='train', title=None, human=False, source='curated-es-v2/agreement'):
    entities = []
    if title is not None:
        start = text.index(title)
        entities.append(dict(label='EVENT_TITLE', value=title, start=start, end=start + len(title)))
    return dict(id=identity, group=identity, text=text, split=split, intent='CREATE_EVENT',
                source=source, reviewed_by_human=human, entities=entities)


class TitleRepairTests(unittest.TestCase):
    def test_literal_titles_for_remote_private_and_phone_templates(self):
        title = 'revisión de equipos'
        rows = [row('source', 'Agenda ' + title, title=title)]
        for i, text in enumerate((
            'Programa revisión de equipos por videollamada el 13 de febrero de 2028 a las 12:10.',
            'Aparta 14:00 del 26 de agosto de 2027 por revisión de equipos, que los demás solo vean ocupado.',
            'Crea revisión de equipos telefónica el lunes que viene a las 19:20.',
        )):
            rows.append(row(str(i), text))
        output, result = repair(rows, [])
        self.assertEqual(result['repairs_by_rule'], {'remote': 1, 'private': 1, 'phone': 1})
        for r in output[1:]:
            self.assertEqual(r['entities'][0]['value'], title)

    def test_train_only_weak_and_unchanged_input(self):
        text = 'Pon revisión de equipos el 9 de enero de 2028 a las 07:45 en el taller.'
        rows = [row('vocab', 'Agenda revisión de equipos', title='revisión de equipos'),
                row('weak', text), row('human', text, human=True),
                row('valid', text, split='validation'), row('other', text, source='other')]
        original = copy.deepcopy(rows)
        output, summary = repair(rows, [])
        self.assertEqual(rows, original)
        self.assertEqual(summary['repaired'], 1)
        self.assertEqual(output[1]['entities'][0]['value'], 'revisión de equipos')
        self.assertEqual(len(output[1]['title_repair']['prior_entities_sha256']), 64)
        self.assertEqual(output[2:], original[2:])
        again, result = repair(output, [])
        self.assertEqual(result['repaired'], 0)
        self.assertEqual(again, output)

    def test_no_validation_vocabulary_or_ambiguous_matches(self):
        target = 'Pon revisión de equipos el 9 de enero de 2028 a las 07:45.'
        rows = [row('validation', 'Agenda revisión de equipos', split='validation', title='revisión de equipos'),
                row('target', target)]
        output, result = repair(rows, [])
        self.assertEqual(result['repaired'], 0)
        rows += [row('full', 'Agenda revisión de equipos', title='revisión de equipos'),
                 row('nested', 'Agenda equipos', title='equipos')]
        output, result = repair(rows, [])
        self.assertEqual(result['repaired'], 0)
        self.assertEqual(output[1], rows[1])

    def test_generic_overlap_and_wrong_position_are_excluded(self):
        rows = [row('generic', 'Agenda cita', title='cita'),
                row('title', 'Agenda revisión de equipos', title='revisión de equipos'),
                row('generic_target', 'Pon cita el 9 de enero de 2028 a las 07:45.'),
                row('position', 'Consulta revisión de equipos el 9 de enero de 2028 a las 07:45.'),
                row('overlap', 'Pon revisión de equipos el 9 de enero de 2028 a las 07:45.')]
        rows[-1]['entities'] = [dict(label='REASON', start=4, end=23, value='revisión de equipos')]
        output, summary = repair(rows, [])
        self.assertEqual(summary['repaired'], 0)
        self.assertEqual(output, rows)


if __name__ == '__main__':
    unittest.main()
