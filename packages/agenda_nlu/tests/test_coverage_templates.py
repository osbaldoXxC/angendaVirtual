from collections import Counter
from string import Formatter
import unittest

from agenda_nlu.coverage_templates import templates
from agenda_nlu.semantic_catalog import load_catalog
from agenda_nlu.scope_policy import rejects_request


class CoverageTemplatesTest(unittest.TestCase):
    def test_catalog_roles_complete_and_independent_patterns(self):
        expected={'DELETE_EVENT','RESTORE_EVENT','SHARE_EVENT','CONFIRM_ACTION','QUERY_CHANGE_REQUESTS',
                  'ACKNOWLEDGE_EVENT','REMOVE_ASSIGNEE','ADD_COMMENT','CHECK_AVAILABILITY','ASSIGN_EVENT',
                  'UPDATE_EVENT','COMPLETE_EVENT','QUERY_EVENTS','UPDATE_CHANGE_REQUEST','REASSIGN_EVENT',
                  'RESCHEDULE_EVENT','OUT_OF_SCOPE'}
        catalog=load_catalog()
        rows=list(templates())
        self.assertEqual(rows,list(templates()))
        self.assertEqual({intent for intent,_ in rows},expected)
        self.assertTrue(all(5 <= count <= 7 for count in Counter(intent for intent,_ in rows).values()))
        self.assertEqual(len({pattern.casefold() for _,pattern in rows}),len(rows))
        values=dict(EVENT_REFERENCE='la consulta de ortodoncia',ASSIGNEE='Sofía',DATE='mañana',
                    REQUEST_REFERENCE='la solicitud de cambio de la reunión técnica',COMMENT='llevaré los recibos',
                    CHANGE='cambiar el lugar a la sala verde',TIME='15:30')
        for intent,pattern in rows:
            fields=[field for _,field,_,_ in Formatter().parse(pattern) if field is not None]
            self.assertEqual(len(fields),len(set(fields)))
            self.assertTrue(set(fields) <= set(catalog['entities']))
            self.assertTrue(set(catalog['intents'][intent]['required']) <= set(fields))
            self.assertTrue(set(fields) <= set(values))
            rendered=pattern.format(**values)
            self.assertNotIn('{',rendered)
            if intent=='OUT_OF_SCOPE':
                self.assertFalse(fields)
                self.assertTrue(rejects_request(rendered))
            if intent=='ADD_COMMENT': self.assertIn('comentario',rendered.lower())
            if intent=='SHARE_EVENT':
                self.assertNotIn('visibilidad',rendered.lower())
                self.assertIn('compart',rendered.lower())
            if 'DATE' in fields: self.assertNotIn('el mañana',rendered.lower())

if __name__ == '__main__': unittest.main()
