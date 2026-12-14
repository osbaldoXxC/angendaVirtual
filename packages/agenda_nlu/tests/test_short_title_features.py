from unittest import TestCase
from unittest.mock import Mock

from agenda_nlu.context_entities import BOUNDS, PROFILE, PROFILES, SHORT_TITLES, extract, profile_features, tokens_of
from agenda_nlu.bio_alignment import EntitySpan


class ShortTitleFeaturesTest(TestCase):
    def test_general_structural_cue_not_specific_to_a_title(self):
        seen=[]
        for title in ('Alfarería','Canto','Taller','Ñandú'):
            text=f'Agenda {title} mañana sin hora para revisar piezas en oficina modalidad virtual'
            tokens=tokens_of(text)
            result=profile_features(text,tokens,'CREATE_EVENT',SHORT_TITLES)
            index=next(i for i,t in enumerate(tokens) if t.text==title)
            seen.append({k:v for k,v in result[index].items() if k.startswith('opening_')})
            self.assertEqual(seen[-1],{'opening_phrase':'one','opening_edge':'single',
                                      'opening_context':'CREATE_EVENT/one/single'})
            bounds=profile_features(text,tokens,'CREATE_EVENT',BOUNDS)
            for pos in range(len(tokens)):
                self.assertEqual({k:v for k,v in result[pos].items() if not k.startswith('opening_')},bounds[pos])
        self.assertTrue(all(value==seen[0] for value in seen))

    def test_multiword_and_explicit_day_boundaries(self):
        for text,words in (('Programa ensayo de teatro el 2029-05-17',('ensayo','de','teatro')),
                           ('Por favor, crea práctica coral próximo viernes',('práctica','coral'))):
            tokens=tokens_of(text)
            result=profile_features(text,tokens,'CREATE_EVENT',SHORT_TITLES)
            marked=[(token.text,item['opening_edge']) for token,item in zip(tokens,result,strict=True)
                    if 'opening_edge' in item]
            self.assertEqual([value[0] for value in marked],list(words))
            self.assertEqual((marked[0][1],marked[-1][1]),('first','last'))

    def test_no_cues_for_quoted_non_creation_or_unbounded_phrases(self):
        for text,intent in (('Agenda «Taller» mañana','CREATE_EVENT'),
                            ('Consulta taller mañana','QUERY_EVENTS'),
                            ('Agenda modalidad taller mañana','CREATE_EVENT'),
                            ('Agenda taller sin fecha','CREATE_EVENT'),
                            ('Agenda cita para reunión mañana','CREATE_EVENT'),
                            ('Agenda uno dos tres cuatro cinco mañana','CREATE_EVENT')):
            with self.subTest(text=text):
                result=profile_features(text,tokens_of(text),intent,SHORT_TITLES)
                self.assertFalse(any('opening_edge' in value for value in result))
        self.assertIn(SHORT_TITLES,PROFILES)
        self.assertEqual(PROFILE,'spanish-context-v1')

    def test_inference_uses_same_features_without_assigning_a_role(self):
        text='Agenda Ensayo mañana'
        tokens=tokens_of(text)
        expected=profile_features(text,tokens,'CREATE_EVENT',SHORT_TITLES)
        tagger=Mock()
        tagger.tag.return_value=['O','B-EVENT_TITLE','O']
        tags={'O':0,'B-EVENT_TITLE':1,'I-EVENT_TITLE':2}
        self.assertEqual(extract(tagger,text,'CREATE_EVENT',tags,profile=SHORT_TITLES),
                         (EntitySpan(7,13,'EVENT_TITLE'),))
        tagger.tag.assert_called_once_with(expected)
