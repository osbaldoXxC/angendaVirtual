from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock

from agenda_nlu.experimental_cli import Preview
from agenda_nlu.quoted_reference import cancellation_candidate, completion_title
from agenda_nlu.reference_experiment import generate


class QuotedTest(TestCase):
    def test_typographic_quotes_preserve_unicode_and_reject_mismatched_or_nested(self):
        preview=Mock(return_value=Preview('missing_information',('CANCEL_EVENT',)))
        for opening,closing in (('«','»'),('"','"'),('“','”')):
            text=f'{opening}📅 Revisión{closing}'
            self.assertEqual(cancellation_candidate('Cancela la cita '+text,Path('.'),preview=preview),
                             {'intent':'CANCEL_EVENT','title':'📅 Revisión'})
            self.assertEqual(completion_title('Completa la cita '+text),'📅 Revisión')
        for title in ('“Visita»','«Visita”','“Visita"','“Visita “extra””',
                      '«Visita “extra”»','"Visita “extra”"','“ Visita”','“Visita ”','“Visita; otra”'):
            self.assertIsNone(cancellation_candidate('Cancela '+title,Path('.'),preview=preview),title)
            self.assertIsNone(completion_title('Completa '+title),title)

    def test_no_command_or_identity_in_literal(self):
        def preview(text, model, *, rules):
            self.assertEqual(rules(text)["intents"], ["CANCEL_EVENT"])
            return Preview("missing_information",("CANCEL_EVENT",))
        result = cancellation_candidate('Cancela la cita «Consulta ficticia»',Path("."),preview=preview)
        self.assertEqual(result,dict(intent="CANCEL_EVENT",title="Consulta ficticia"))

    def test_refuse_ambiguous_and_mixed(self):
        preview = Mock(return_value=Preview("clarification_required",("CANCEL_EVENT",)))
        for text in ('No canceles «Prueba»','Cancela «Prueba» y compra pan','Cancela «A» y «B»',
                     'Sí','Cancela « »','Cancela «A»; cancela «B»'):
            self.assertIsNone(cancellation_candidate(text,Path("."),preview=preview))
        preview.assert_not_called()
        self.assertIsNone(cancellation_candidate('Cancelar "Prueba"',Path("."),preview=preview))

    def test_family_isolation_and_offsets(self):
        rows = list(generate([],{"a":{"text":'Cancela «Otra cosa»'}}))
        self.assertTrue(rows)
        self.assertFalse(any(r["text"].startswith(('Cancela «','Cancela "')) for r in rows))
        for row in rows:
            self.assertEqual(row["split"],"train")
            self.assertFalse(row["reviewed_by_human"])
            span, = row["entities"]
            self.assertEqual(span["value"],row["text"][span["start"]:span["end"]])
