from unittest import TestCase

from agenda_nlu.context_entities import tokens_of
from agenda_nlu.temporal_features import features


class TemporalFeaturesTest(TestCase):
    def marked(self,text,kind):
        tokens=tokens_of(text)
        values=features(text,tokens)
        return [(t.text,f['temporal_'+kind]) for t,f in zip(tokens,values,strict=True)
                if 'temporal_'+kind in f]

    def test_dates_and_composed_relative_preserve_mention_boundaries(self):
        text='Consulta el 29 de febrero de 2028, 15 de marzo y 2030-04-06; dentro de tres semanas, pasado mañana y próximo sábado.'
        self.assertEqual([word for word,_ in self.marked(text,'absolute')],
            ['29','de','febrero','de','2028','15','de','marzo','2030','-','04','-','06'])
        self.assertEqual([word for word,_ in self.marked(text,'relative')],
            ['dentro','de','tres','semanas','pasado','mañana'])
        self.assertEqual(self.marked(text,'weekday'),[('próximo','start'),('sábado','end')])

    def test_clocks_duration_and_interval_end_are_distinct(self):
        text='De 09:15 a 10:45, durante dos horas y media; a las tres y cuarto de la tarde y al mediodía.'
        tokens=tokens_of(text)
        values=features(text,tokens)
        def feature_at(word,occurrence=0):
            return [f for t,f in zip(tokens,values,strict=True) if t.text==word][occurrence]
        self.assertEqual(feature_at('09')['temporal_clock'],'start')
        self.assertEqual(feature_at('10')['temporal_clock_range'],'end')
        self.assertEqual(feature_at('dos')['temporal_duration'],'start')
        self.assertNotIn('temporal_clock',feature_at('dos'))
        self.assertEqual(feature_at('tres')['temporal_clock'],'start')
        self.assertEqual(feature_at('tarde')['temporal_clock'],'end')
        self.assertEqual(feature_at('mediodía')['temporal_clock'],'single')

    def test_quoted_titles_and_codepoint_offsets(self):
        text='🗓️ «mañana a las tres» y “2028-03-04” el 8 de junio.'
        tokens=tokens_of(text)
        out=features(text,tokens)
        for token,value in zip(tokens,out,strict=True):
            if token.text in ('mañana','tres','2028'):
                self.assertEqual(value['temporal_quoted'],'yes')
                self.assertFalse(any(k in value for k in ('temporal_clock','temporal_absolute','temporal_relative')))
        self.assertIn(('8','start'),self.marked(text,'absolute'))
        broken=list(tokens)
        broken[0]=broken[0]._replace(end=broken[0].end+1)
        with self.assertRaises(ValueError):
            features(text,broken)
        self.assertTrue(all(isinstance(v,str) for d in out for v in d.values()))
