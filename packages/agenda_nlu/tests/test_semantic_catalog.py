import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from agenda_nlu.semantic_catalog import assess_batch, assess_instruction, load_catalog


class SemanticCatalogTest(unittest.TestCase):
    def test_product_approval_is_bound_to_the_reviewed_inventory(self):
        catalog = load_catalog(require_product_approval=True)
        self.assertEqual(catalog['version'], '0.2.0-candidate')
        self.assertEqual(len(catalog['intents']), 28)
        self.assertEqual(len(catalog['entities']), 38)
        catalog['intents']['CREATE_EVENT']['description'] = 'Descripción modificada'
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'catalog.json'
            path.write_text(json.dumps(catalog), encoding='utf-8')
            self.assertEqual(load_catalog(path)['version'], catalog['version'])
            with self.assertRaisesRegex(ValueError, 'no recorded product approval'):
                load_catalog(path, require_product_approval=True)

    def test_catalog_and_invalid_reference(self):
        catalog = load_catalog()
        self.assertIn('APPROVE_CHANGE_REQUEST', catalog['intents'])
        catalog['intents']['CREATE_EVENT']['required'].append('UNKNOWN')
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'catalog.json'
            path.write_text(json.dumps(catalog), encoding='utf-8')
            with self.assertRaises(ValueError):
                load_catalog(path)

    def test_creation_and_conditional_fields(self):
        fields = {'EVENT_TITLE':'Junta', 'DATE':'mañana', 'REASON':'plan', 'LOCATION':'oficina', 'EVENT_TYPE':'TIMED'}
        self.assertEqual(assess_instruction('CREATE_EVENT', fields).missing, ('TIME', 'ADDRESS'))
        fields.update(TIME='10', MODALITY='VIRTUAL')
        self.assertEqual(assess_instruction('CREATE_EVENT', fields).status, 'ready')

    def test_expanded_inventory_and_values(self):
        catalog = load_catalog()
        for label in ('REASSIGN_EVENT', 'REMOVE_ASSIGNEE', 'SET_VISIBILITY',
                      'SHARE_EVENT', 'REJECT_CHANGE_REQUEST', 'WITHDRAW_CHANGE_REQUEST'):
            self.assertTrue(catalog['intents'][label]['description'])
        self.assertTrue(all(entry['description'] for entry in catalog['entities'].values()))
        base = {'EVENT_TITLE':'x', 'DATE':'hoy', 'REASON':'x', 'LOCATION':'x',
                'EVENT_TYPE':'ALL_DAY', 'MODALITY':'IN_PERSON', 'ADDRESS':'  '}
        self.assertEqual(assess_instruction('CREATE_EVENT', base).missing, ('END_DATE', 'ADDRESS'))
        base['MODALITY'] = 'en mi oficina'
        self.assertEqual(assess_instruction('CREATE_EVENT', base).clarifications, ('MODALITY',))
        self.assertEqual(assess_instruction('PROVIDE_INFORMATION', {'DATE':'  '}, active_dialogue=True).status, 'missing_information')
        self.assertEqual(assess_instruction('CONFIRM_ACTION', {}, active_dialogue=False).status, 'clarification_required')

    def test_ambiguity_context_and_batch(self):
        self.assertEqual(assess_instruction('CANCEL_EVENT', {}, negated=True).status, 'clarification_required')
        self.assertEqual(assess_instruction('CONFIRM_ACTION', {}).clarifications, ('active_dialogue',))
        self.assertEqual(assess_instruction('UPDATE_EVENT', {'EVENT_REFERENCE':'cita', 'CHANGE':'hora'}, recurring_target=True).missing, ('SERIES_SCOPE',))
        self.assertEqual(assess_instruction('OTHER', {}).status, 'unsupported')
        self.assertEqual(assess_batch([('QUERY_EVENTS', {})] * 6)[0].status, 'invalid_batch')


if __name__ == '__main__':
    unittest.main()
