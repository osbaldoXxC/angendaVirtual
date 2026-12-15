import unittest
from agenda_nlu.semantic_bridge import prepare_candidate
from agenda_nlu.slot_inference import SlotCandidate, SlotMention


class SemanticBridgeTest(unittest.TestCase):
    def candidate(self, text='Ana'):
        return SlotCandidate('policy_required', 'ASSIGN_EVENT', {'ASSIGNEE': ('Ana',)},
                             (SlotMention('ASSIGNEE', text, 0, 3),), None)

    def call(self, candidate, **kwargs):
        options = dict(accept=lambda text, candidate, canonical: True, ambiguous=False,
                       negated=False, active_dialogue=False, recurring_target=False)
        options.update(kwargs)
        return prepare_candidate('Ana', candidate, **options)

    def test_verified_draft_and_policy(self):
        result = self.call(self.candidate())
        self.assertEqual(result.status, 'draft')
        self.assertEqual(result.draft.entities['ASSIGNEE'], 'Ana')
        self.assertEqual(result.draft.preparation.status, 'missing_information')
        self.assertEqual(self.call(self.candidate(), accept=lambda *args: False).status, 'rejected')
        self.assertEqual(self.call(SlotCandidate('rejected', None, {}, (), 'invalid_bio')).status, 'rejected')
        self.assertEqual(self.call(self.candidate(), negated=True).draft.preparation.status, 'clarification_required')

    def test_source_and_canonical(self):
        self.assertEqual(self.call(self.candidate('Bob')).status, 'invalid')
        self.assertEqual(self.call(self.candidate(), canonical={'ASSIGNEE': ('',)}).status, 'invalid')
        observed = []
        def policy(text, candidate, canonical):
            observed.append((text, canonical['ASSIGNEE']))
            return True
        result = self.call(self.candidate(), canonical={'ASSIGNEE': ('normalized',)}, accept=policy)
        self.assertEqual(result.draft.entities['ASSIGNEE'], 'normalized')
        self.assertEqual(observed, [('Ana', ('normalized',))])

    def test_multiple_values(self):
        candidate = SlotCandidate('policy_required', 'ASSIGN_EVENT', {'ASSIGNEE': ('Ana', 'Luis')},
                                  (SlotMention('ASSIGNEE','Ana',0,3), SlotMention('ASSIGNEE','Luis',6,10)), None)
        args = dict(accept=lambda *args: True, ambiguous=False, negated=False, active_dialogue=False, recurring_target=False)
        self.assertEqual(prepare_candidate('Ana y Luis', candidate, **args).status, 'clarification_required')
        result = prepare_candidate('Ana y Luis', candidate, multiple_slots=frozenset({'ASSIGNEE'}), **args)
        self.assertEqual(result.draft.entities['ASSIGNEE'], ('Ana', 'Luis'))


if __name__ == '__main__':
    unittest.main()
