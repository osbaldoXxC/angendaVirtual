from hashlib import sha256
from unittest import TestCase

from agenda_nlu.curation import checked
from agenda_nlu.refusal_templates import generate
from agenda_nlu.scope_policy import rejects_request


class RefusalTemplatesTest(TestCase):
    def test_distinct_valid_training_rows_and_stable_groups(self):
        rows=generate([])
        self.assertGreaterEqual(len(rows),70)
        self.assertEqual(rows,generate([]))
        self.assertEqual(len({r['id'] for r in rows}),len(rows))
        self.assertGreaterEqual(len({r['group'] for r in rows}),8)
        for row in rows:
            self.assertEqual(checked(row),row)
            self.assertTrue(rejects_request(row['text']))
            self.assertEqual(row['intent'],'OUT_OF_SCOPE')
            self.assertEqual(row['entities'],[])
            self.assertEqual(row['source'],'synthetic-refusal-es-v1')
            self.assertEqual(row['annotation_method'],'synthetic-refusal-es-v1')
            self.assertEqual(row['split'],'train')
            self.assertIs(row['reviewed_by_human'],False)
            self.assertEqual(row['text_sha256'],sha256(row['text'].encode()).hexdigest())
            self.assertEqual(len(row['pattern_sha256']),64)

    def test_entire_family_dropped_for_text_id_group_and_skeleton_collision(self):
        rows=generate([])
        first=rows[0]
        family={r['id'] for r in rows if r['group']==first['group']}
        for guard in (dict(text=first['text'].upper()), dict(text='texto aislado',id=first['id']),
                      dict(text='texto aislado',group=first['group']),
                      dict(text='ENVÍA EL CORREO DISTINTO NO PRESENTE')):
            actual=generate([guard])
            self.assertFalse(family & {r['id'] for r in actual},guard)
            self.assertEqual(len(rows)-len(actual),len(family))
