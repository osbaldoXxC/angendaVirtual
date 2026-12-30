from dataclasses import replace
from hashlib import sha256
from unittest import TestCase

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.civil_templates import SHORT, SOURCE, generate, generate_short
from agenda_nlu.curation import checked, encode
from agenda_nlu.weak_training import Record


def from_row(row):
    return Record(row['id'],row['text'],'train',row['group'],row['intent'],
                  tuple(EntitySpan(e['start'],e['end'],e['label']) for e in row['entities']),row['source'])


def sample(title,kind,quoted=False):
    visible=f'«{title}»' if quoted else title
    marker='sin hora' if kind=='date_only' else 'todo el día'
    text=f'Agenda {visible} el 2029-04-05 {marker}'
    spans=[]
    for label,value in (('EVENT_TITLE',title),('DATE','2029-04-05'),('EVENT_TYPE',marker)):
        start=text.index(value)
        spans.append(EntitySpan(start,start+len(value),label))
    return Record(kind+'-'+title+('-quoted' if quoted else ''),text,'train',
                  kind+'-'+title,'CREATE_EVENT',tuple(spans),'synthetic-test')


class ShortCivilTemplatesTest(TestCase):
    def test_legacy_bytes_and_groups_are_preserved(self):
        legacy=generate([])
        before=encode(legacy)
        rows=generate_short([])
        self.assertEqual(encode(generate([])),before)
        self.assertEqual(len(rows),36)
        self.assertEqual(rows,generate_short([]))
        self.assertEqual({row['group'] for row in rows},{row['group'] for row in legacy})
        self.assertEqual(len({row['id'] for row in rows}),len(rows))
        self.assertFalse({row['id'] for row in rows}&{row['id'] for row in legacy})
        self.assertEqual(sum(any(e['label']=='END_DATE' for e in row['entities']) for row in rows),24)
        forbidden={'taller','visita','fotografía','concurso','sesión','mesa','congreso','encuentro',
                   'cerámica','ensayo','audiencia','capacitación','recital','jornada'}
        for row in rows:
            self.assertEqual(checked(row),row)
            self.assertEqual(row['source'],SOURCE)
            self.assertEqual(row['annotation_method'],SHORT)
            self.assertEqual(row['split'],'train')
            self.assertFalse(row['reviewed_by_human'])
            self.assertEqual(row['text_sha256'],sha256(row['text'].encode()).hexdigest())
            self.assertEqual(row['provenance']['id'],row['id'])
            self.assertEqual(row['provenance']['split_group'],row['group'])
            title=next(e for e in row['entities'] if e['label']=='EVENT_TITLE')
            self.assertNotIn(title['value'].casefold(),forbidden)
            self.assertNotRegex(title['value'],r'\s')
            self.assertNotIn('«',row['text'])
            self.assertTrue(row['text'].startswith(('Agenda ','Crea ','Programa ')))
            self.assertTrue(all(row['text'][e['start']:e['end']]==e['value'] for e in row['entities']))

    def test_civil_short_coverage_gates_each_type_and_rejects_nontrain(self):
        titles=('Abaco','Alambre','Amapola','Armonía','Bordado','Calado','Corte','Diseño','Escala','Fibra','Lacre','Madera')
        dateonly=[sample(title,'date_only') for title in titles]
        allday=[sample(title,'all_day') for title in titles]
        self.assertEqual(generate_short(dateonly+allday),[])
        self.assertEqual(len(generate_short(dateonly)),30)
        self.assertEqual(len(generate_short(allday)),6)
        quoted=[sample(title,'date_only',quoted=True) for title in titles]
        self.assertEqual(len(generate_short(quoted)),36)
        for split in ('validation','test','holdout'):
            with self.assertRaises(ValueError): generate_short([replace(dateonly[0],split=split)])

    def test_existing_quoted_family_is_allowed_and_collision_skips_family(self):
        legacy=generate([])
        with_legacy=generate_short([from_row(row) for row in legacy])
        self.assertEqual(len(with_legacy),36)
        self.assertEqual({row['group'] for row in with_legacy},{row['group'] for row in legacy})
        first=with_legacy[0]
        remaining=generate_short([from_row(first)])
        self.assertFalse(any(row['group']==first['group'] for row in remaining))
        self.assertEqual(len(remaining),12)
