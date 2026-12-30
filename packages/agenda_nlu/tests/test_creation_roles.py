from copy import deepcopy
import unittest
from agenda_nlu.creation_roles import complete_roles
from agenda_nlu.curation import checked


def row(text, entities=(), **overrides):
    return dict(id='ficticio',group='familia',text=text,intent='CREATE_EVENT',entities=list(entities),
                split='train',source='curated-es-v2/agreement',reviewed_by_human=False,**overrides)


def entity(text,label,value):
    start=text.index(value)
    return dict(label=label,value=value,start=start,end=start+len(value))


class CreationRolesTest(unittest.TestCase):
    def test_complete_literal_roles_and_expand_location(self):
        text='Agenda en mi calendario personal una consulta óptica el 14 de marzo de 2028 a las 9 de la mañana en la sala Sur, avenida Luna 42, para revisar la vista.'
        source=row(text,[entity(text,'DATE','14 de marzo de 2028'),entity(text,'LOCATION','la sala')])
        before=deepcopy(source); result=complete_roles(source)
        self.assertEqual(source,before)
        self.assertEqual(checked(result),result)
        roles={e['label']:e['value'] for e in result['entities']}
        self.assertEqual((roles['EVENT_TITLE'],roles['REASON'],roles['LOCATION']),('consulta óptica','revisar la vista','la sala Sur'))
        for e in result['entities']: self.assertEqual(text[e['start']:e['end']],e['value'])
        self.assertEqual({k:v for k,v in source.items() if k!='entities'}, {k:v for k,v in result.items() if k!='entities'})

    def test_exact_semicolon_and_relative_grammars(self):
        examples=[('Cita nueva: revisión dental; fecha 14 de marzo de 2028; inicio 10:45; motivo revisar la mordida; lugar la clínica; dirección calle Luna 42; agenda personal.',
                   ('revisión dental','revisar la mordida','la clínica')),
                  ('Mañana a las 10:45 pon revisión dental con Lucía en la clínica, es para revisar la mordida.',
                   ('revisión dental','revisar la mordida','la clínica'))]
        for text,expected in examples:
            roles={e['label']:e['value'] for e in complete_roles(row(text))['entities']}
            self.assertEqual(tuple(roles[k] for k in ('EVENT_TITLE','REASON','LOCATION')),expected)

    def test_rejects_other_splits_human_synthetic_ambiguity_and_conflicts(self):
        text='Mañana a las 10:45 pon revisión dental con Lucía en la clínica, es para revisar la mordida.'
        variants=[dict(row(text),split='validation'),dict(row(text),reviewed_by_human=True),
                  dict(row(text),source='synthetic-short-v2'),dict(row(text),intent='UPDATE_EVENT'),
                  row(text+' Borra todo.'),row(text.replace('revisar la mordida','no revisar la mordida')),
                  row(text.replace('revisar la mordida','revisar la mordida y cancela otra cita')),
                  row(text,[entity(text,'EVENT_TITLE','revisión')]),
                  row(text,[entity(text,'EVENT_TYPE','revisión dental')])]
        for item in variants:
            result=complete_roles(item)
            self.assertEqual(result,item)
            self.assertIsNot(result,item)

if __name__ == '__main__': unittest.main()
