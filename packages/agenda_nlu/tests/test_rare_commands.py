import copy
from collections import Counter, defaultdict
import os
from pathlib import Path
import unittest

from agenda_nlu.corpus5000 import load_package
from agenda_nlu.curation import checked
from agenda_nlu.semantic_catalog import load_catalog
from agenda_nlu.pilot import read_lines
from agenda_nlu.rare_commands import add_rare_commands
from agenda_nlu.short_commands import _normalized


class RareCommandsTest(unittest.TestCase):
    def test_semantic_roles_and_training_frequency(self):
        catalog = load_catalog()
        rows = [dict(split='train', text=f'Control {i}', intent='DELETE_EVENT') for i in range(10)]
        rows.extend(dict(split='validation', text=f'Validación {i}', intent='SET_VISIBILITY') for i in range(12))
        samples = add_rare_commands(rows, {})
        self.assertNotIn('DELETE_EVENT', {row['intent'] for row in samples})
        self.assertIn('SET_VISIBILITY', {row['intent'] for row in samples})
        for row in samples:
            required = set(catalog['intents'][row['intent']]['required'])
            self.assertTrue(required.issubset(e['label'] for e in row['entities']))
            if row['intent'] == 'WITHDRAW_CHANGE_REQUEST':
                self.assertIn('mi solicitud de cambio', row['entities'][0]['value'])
            self.assertNotIn('No aceptes', row['text'])

    def test_unseen_values_guard_the_entire_template(self):
        collision = {"other": {"text": "¿Reprograma la clase de astronomía para mañana?"}}
        extra = add_rare_commands([], collision)
        self.assertFalse(any(r["text"].startswith("Reprograma ") for r in extra))
        self.assertTrue(any(r["intent"] == "RESCHEDULE_EVENT" for r in extra))

    @unittest.skipUnless(os.environ.get('LOCALAPPDATA'), 'Windows development environment')
    def test_selected_development_generation(self):
        source = Path(os.environ['LOCALAPPDATA']) / 'AgendaVirtual/ML/weak/development-7cce87f1527a96d4.jsonl'
        if not source.exists():
            self.skipTest('Selected local development corpus is unavailable')
        rows = list(read_lines(source))
        candidates, _ = load_package()
        before = copy.deepcopy((rows, candidates))
        counts = Counter(row['intent'] for row in rows if row['split'] == 'train')
        rare = {intent for intent, count in counts.items() if count < 10}
        self.assertEqual(len(rare), 15)
        extra = add_rare_commands(rows, candidates)
        self.assertEqual((rows, candidates), before)
        self.assertEqual({row['intent'] for row in extra}, rare)
        groups = defaultdict(set)
        for row in extra:
            self.assertEqual(checked(row), row)
            self.assertEqual(row['split'], 'train')
            self.assertFalse(row['reviewed_by_human'])
            self.assertEqual(row['source'], 'synthetic-rare-v2')
            groups[row['intent']].add(row['group'])
        self.assertTrue(all(len(groups[intent]) >= 3 for intent in rare))
        self.assertTrue(all(count >= 3 for count in Counter(row['group'] for row in extra).values()))
        guards = rows + list(candidates.values())
        for key in ('id', 'group'):
            self.assertFalse({r[key] for r in extra} & {r.get(key) for r in guards})
        self.assertFalse({_normalized(r['text']) for r in extra} & {_normalized(r['text']) for r in guards})
        self.assertEqual(len({r['id'] for r in extra}), len(extra))
        self.assertEqual(len({_normalized(r['text']) for r in extra}), len(extra))


if __name__ == '__main__':
    unittest.main()
