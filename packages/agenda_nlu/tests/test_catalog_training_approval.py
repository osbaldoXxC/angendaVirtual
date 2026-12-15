import json
import unittest
from copy import deepcopy
from agenda_nlu.catalog_training_approval import DECISION, verify, verify_current
from agenda_nlu.semantic_catalog import load_catalog


class CatalogTrainingApprovalTests(unittest.TestCase):
    def setUp(self):
        self.catalog = load_catalog()
        self.decision = json.loads(DECISION.read_text(encoding='utf-8-sig'))

    def test_current_approval(self):
        self.assertTrue(verify_current())

    def test_rejects_version_change(self):
        self.catalog['version'] = '0.2.1-candidate'
        with self.assertRaises(ValueError):
            verify(self.catalog, self.decision)

    def test_rejects_inventory_change_even_with_same_count(self):
        items = self.catalog['entities']
        items['NEW_ENTITY'] = items.pop(next(iter(items)))
        with self.assertRaises(ValueError):
            verify(self.catalog, self.decision)

    def test_rejects_changed_decision(self):
        decision = deepcopy(self.decision)
        decision['scope'].append('publication')
        with self.assertRaises(ValueError):
            verify(self.catalog, decision)
