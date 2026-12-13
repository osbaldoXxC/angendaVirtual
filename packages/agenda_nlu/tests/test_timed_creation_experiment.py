import unittest
from agenda_nlu.curation import checked
from agenda_nlu.timed_creation_experiment import generate


class TimedCreationExperimentTest(unittest.TestCase):
    def test_creation_and_contrast_are_train_only_with_literal_offsets(self):
        existing=[{'id':'v','text':'otra frase','split':'validation','group':'existing'}]
        generated=generate(existing)
        self.assertTrue(generated)
        self.assertTrue({'CREATE_EVENT','QUERY_EVENTS','CANCEL_EVENT'} <= {r['intent'] for r in generated})
        self.assertTrue(all(r['split']=='train' and not r['reviewed_by_human'] and checked(r)==r for r in generated))
        self.assertTrue(all(r['text'][e['start']:e['end']]==e['value'] for r in generated for e in r['entities']))
        self.assertTrue(any(e['label']=='END_TIME' for r in generated for e in r['entities']))
        self.assertTrue(all(any(e['label']==('EVENT_TITLE' if r['intent']=='CREATE_EVENT' else 'EVENT_REFERENCE') for e in r['entities']) for r in generated))
        self.assertEqual(generated,generate(existing))
        self.assertFalse(any('2028-05-20' in r['text'] for r in generated))

    def test_family_collision_blocks_whole_family(self):
        examples=generate([]); sample=examples[0]
        others=generate([{'id':'v','text':sample['text'],'split':'validation','group':'v'}])
        self.assertFalse(any(r['group']==sample['group'] for r in others))
        candidates={'x':{'id':'x','text':sample['text']}}
        guarded=generate([],candidates,{'x':{'template_family':'external','split_group':'external'}})
        self.assertFalse(any(r['group']==sample['group'] for r in guarded))
        with self.assertRaises(ValueError): generate([{'id':'x','text':'x','split':'test','group':'x'}])


if __name__=='__main__': unittest.main()
