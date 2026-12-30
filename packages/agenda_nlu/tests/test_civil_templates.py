from dataclasses import replace
from hashlib import sha256
from unittest import TestCase

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.civil_templates import generate
from agenda_nlu.curation import checked
from agenda_nlu.weak_training import Record


def training_record(index, intent='CREATE_EVENT'):
    text=f'fecha de prueba {index} 2028-01-02'
    start=text.index('2028-01-02')
    return Record(str(index),text,'train','grupo-'+str(index),intent,
                  (EntitySpan(start,start+10,'END_DATE'),),'synthetic-test')


class CivilTemplatesTest(TestCase):
    def test_low_support_generates_deterministic_verified_families(self):
        rows=generate([])
        self.assertEqual(len(rows),36)
        self.assertEqual(rows,generate([]))
        self.assertEqual(sum(any(e['label']=='END_DATE' for e in r['entities']) for r in rows),24)
        self.assertEqual(len({r['id'] for r in rows}),36)
        self.assertEqual(len({r['group'] for r in rows}),3)
        for row in rows:
            self.assertEqual(checked(row),row)
            self.assertEqual(row['source'],'synthetic_civil_v1')
            self.assertEqual(row['annotation_method'],'civil-template-es-v1')
            self.assertEqual(row['split'],'train')
            self.assertFalse(row['reviewed_by_human'])
            self.assertEqual(row['text_sha256'],sha256(row['text'].encode()).hexdigest())
            self.assertEqual(row['provenance']['text_sha256'],row['text_sha256'])
            self.assertEqual(row['provenance']['split_group'],row['group'])
            self.assertTrue(row['text'].startswith(('Agenda «','Crea «','Programa «')))
            self.assertNotRegex(row['text'],r'(?i)\b(?:reserva|agéndame|agendame|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b')
            self.assertTrue(all(row['text'][e['start']:e['end']]==e['value'] for e in row['entities']))
            self.assertFalse({'TIME','END_TIME'} & {e['label'] for e in row['entities']})
            self.assertFalse({'ownerId','calendarId','proposalId'} & row.keys())

    def test_threshold_and_nontrain_are_strict(self):
        self.assertEqual(generate([training_record(i) for i in range(24)]),[])
        self.assertEqual(len(generate([training_record(i) for i in range(23)])),36)
        self.assertEqual(len(generate([training_record(i,'QUERY_EVENTS') for i in range(24)])),36)
        for split in ('validation','test','holdout'):
            with self.assertRaises(ValueError):
                generate([replace(training_record(0),split=split)])
        with self.assertRaises(ValueError):
            generate([training_record(0),training_record(0)])

    def test_collision_drops_complete_family(self):
        rows=generate([])
        first=rows[0]
        spans=tuple(EntitySpan(e['start'],e['end'],e['label']) for e in first['entities'])
        occupied=Record('existing',first['text'],'train','another-group','CREATE_EVENT',spans,'synthetic-test')
        remaining=generate([occupied])
        self.assertFalse(any(r['group']==first['group'] for r in remaining))
        self.assertEqual(len(remaining),12)

    def test_isolation_blocks_all_variants_before_fitting(self):
        from agenda_nlu.civil_augmentation import isolated
        rows=generate([])
        self.assertEqual(rows,isolated(rows,[],[],set()))
        seed=rows[0]
        for occupied,protected,groups in (
            ([seed["text"].upper()],[],set()),
            ([],[seed["text"].replace("Agenda","Aparta")],set()),
            ([],[],{seed["group"]}),
        ):
            result=isolated(rows,occupied,protected,groups)
            self.assertNotIn(seed["group"],{r["group"] for r in result})
        for change in (dict(text_sha256="a"*64),dict(reviewed_by_human=True),dict(provenance={}),
                       dict(split="validation"),dict(annotation_method="owner")):
            with self.assertRaises(ValueError):
                isolated([{**seed,**change}],[],[],set())

    def test_probe_spans_and_diagnostics_are_separate(self):
        from agenda_nlu.civil_probe import measure,probes
        from agenda_nlu.intent_probe import key
        rows=list(probes())
        self.assertEqual(len(rows),24)
        self.assertFalse({key(r["text"]) for r in rows}&{key(r["text"]) for r in generate([])})
        for row in rows:
            self.assertTrue(all(e["value"]==row["text"][e["start"]:e["end"]] for e in row["entities"]))
        result=measure(rows,None,lambda *_:dict(status="experimental_candidate",intent="CREATE_EVENT",entities=[]))
        self.assertEqual(result["raw"]["exact_frames"],0)
        self.assertEqual(result["exact_after_rules"],24)
        self.assertEqual(result["roles"]["END_DATE"],dict(correct=0,total=12))

    def test_balanced_locations_share_the_original_family_and_preserve_its_rows(self):
        old=generate([])
        new=generate([],expand_locations=True)
        self.assertEqual({r["group"] for r in old},{r["group"] for r in new})
        self.assertEqual([r for r in new if r["annotation_method"]=="civil-template-es-v1"],old)
        self.assertEqual(len(new),72)
        for family in {r["group"] for r in new}:
            places=[e["value"] for r in new if r["group"]==family for e in r["entities"] if e["label"]=="LOCATION"]
            self.assertEqual(2*sum(" " in place for place in places),len(places))

    def test_date_link_excludes_quoted_days_and_cross_command_links(self):
        from agenda_nlu.context_entities import tokens_of,profile_features,INTERVALS,BOUNDS
        for day in ("2028-05-02","2 de mayo de 2028"):
            text=f'Agenda «2027-05-02» del 2028-05-01 al {day} inclusive todo el día'
            tokens=tokens_of(text)
            features=profile_features(text,tokens,"CREATE_EVENT",INTERVALS)
            linked=[token for token,f in zip(tokens,features) if f.get("day_sequence")=="linked"]
            self.assertEqual(text[linked[0].start:linked[-1].end],day)
            self.assertFalse(any(f.get("day_sequence") for t,f in zip(tokens,features) if t.end<=text.index('»')))
            self.assertEqual(len(profile_features(text,tokens,"CREATE_EVENT",BOUNDS)),len(tokens))
        text='Agenda mi cita el 2027-08-09 y consulta mi agenda el 2027-08-15'
        self.assertFalse(any(f.get("day_sequence")=="linked" for f in
                            profile_features(text,tokens_of(text),"CREATE_EVENT",INTERVALS)))
