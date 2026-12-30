from dataclasses import replace
from unittest.mock import patch
import unittest

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.crf_inference import with_crf_entities
from agenda_nlu.refined_crf import train_crf
from agenda_nlu.semantic_catalog import load_catalog
from agenda_nlu.weak_training import Record


def record(key, text='Agenda reunión de óptica mañana'):
    start=text.index('reunión')
    return Record(key,text,'train','familia-'+key,'CREATE_EVENT',
                  (EntitySpan(start,start+len('reunión de óptica'),'EVENT_TITLE'),),'synthetic-test')


class RefinedCrfTest(unittest.TestCase):
    def test_trains_and_infers_native_crf_bytes(self):
        examples=[record(str(i)) for i in range(12)]
        raw=train_crf(examples)
        self.assertIsInstance(raw,bytes)
        self.assertGreater(len(raw),0)
        tags={'O':0}
        for label in sorted(load_catalog()['entities']):
            for prefix in ('B-','I-'): tags[prefix+label]=len(tags)
        text=examples[0].text
        result=with_crf_entities(text,{'intent':'CREATE_EVENT'},raw,tags)
        self.assertEqual(result['intent'],'CREATE_EVENT')
        self.assertEqual(result['entity_source'],'crf')
        self.assertEqual(result['entities'],[dict(label='EVENT_TITLE',start=7,end=24,text='reunión de óptica')])

    def test_invalid_records_are_rejected_before_fit(self):
        valid=record('a')
        invalid=[[],[replace(valid,split='validation')],[valid,valid],
                 [replace(valid,text='')], [replace(valid,intent='NOT_A_CATALOG_INTENT')],
                 [replace(valid,spans=(EntitySpan(8,9,'EVENT_TITLE'),))],
                 [replace(valid,spans=(EntitySpan(7,24,'UNKNOWN'),))],
                 [replace(valid,intent='OUT_OF_SCOPE')]]
        with patch('agenda_nlu.refined_crf.BioCrfBaseline.fit_train') as fit:
            for rows in invalid:
                with self.assertRaises(ValueError): train_crf(rows)
            fit.assert_not_called()

if __name__ == '__main__': unittest.main()
