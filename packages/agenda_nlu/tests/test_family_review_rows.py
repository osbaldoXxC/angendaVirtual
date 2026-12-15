from copy import deepcopy
from hashlib import sha256
import math
import unittest

from agenda_nlu.active_learning import check_links, select, private_form
from agenda_nlu.family_review_rows import family_payload


def fixture():
    candidates,index,weak,scores,development={},{},{},{},[]
    cases=[('a','g1','train','Envía un correo personal a Clara','OUT_OF_SCOPE'),
           ('b','g1','train','Consulta mis citas de hoy','QUERY_EVENTS'),
           ('c','g2','train','Consulta mis citas de mañana','QUERY_EVENTS'),
           ('d','g3','train','Consulta mis citas de ayer','QUERY_EVENTS'),
           ('h1','hgroup','holdout','Texto ciego uno','QUERY_EVENTS'),
           ('h2','hgroup','holdout','Texto ciego dos','QUERY_EVENTS'),
           ('h3','hother','holdout','Texto ciego tres','QUERY_EVENTS')]
    for key,group,split,text,intent in cases:
        digest=sha256(text.encode()).hexdigest()
        candidates[key]=dict(id=key,text=text,scenario_group='consulta')
        index[key]=dict(group=group,split=split,text_sha256=digest)
        weak[key]=dict(id=key,group=group,split=split,text_sha256=digest,reviewed_by_human=False,
                       intents=[intent],entities=[],flags=[],issues=['critical'],eligible_single=True,
                       votes={'template':intent,'rules':[intent]})
        if split=='train':
            scores[key]=dict(intent='CREATE_EVENT',confidence=.6,margin=.3)
            development.append(dict(id=key,text=text,intent=intent,entities=[],group=group,split='train',
                                    source='synthetic_template_v2',reviewed_by_human=False))
    return candidates,index,weak,development,scores


class FamilyReviewTest(unittest.TestCase):
    def test_older_fold_scores_cannot_revive_a_quarantined_draft(self):
        c,i,w,d,s=fixture()
        text="Pasado mañana no, en dos semanas mejor, a las 13:00 pon consulta."
        c["c"]["text"]=text
        i["c"]["text_sha256"]=w["c"]["text_sha256"]=sha256(text.encode()).hexdigest()
        row=next(r for r in d if r["id"]=="c")
        row.update(text=text,intent="CREATE_EVENT",
                   entities=[dict(label="DATE",start=0,end=13,value="Pasado mañana")])
        payload=family_payload(c,i,w,d,s,set())
        self.assertNotIn("c",{r["id"] for r in payload["rows"]})

    def test_review_order_corrected_draft_and_blind_selector(self):
        c,i,w,d,s=fixture(); snapshot=deepcopy((c,i,w,d,s))
        payload=family_payload(c,i,w,d,s,{'d'},budget=3,evaluation=3)
        self.assertEqual((c,i,w,d,s),snapshot)
        active=[x for x in payload['rows'] if not x['blind']]
        self.assertEqual([x['id'] for x in active],['a','c','b'])
        self.assertEqual(active[0]['draft'],dict(intents=['OUT_OF_SCOPE'],entities=[],flags=['out_of_scope']))
        self.assertEqual(active[1]['draft']['intents'],['QUERY_EVENTS'])
        self.assertNotIn('CREATE_EVENT',str([x['draft'] for x in active]))
        _,expected=select(c,i,w,{},budget=0,evaluation=3,reviewed={'d'})
        blind=[x for x in payload['rows'] if x['blind']]
        self.assertEqual([x['id'] for x in blind],expected)
        self.assertTrue(all(x['draft'] is None and x['scenario']=='' and x['reasons']==['blind'] for x in blind))
        self.assertNotIn('partition',payload)
        self.assertIn('Texto ciego',private_form({**payload,'partition':'fixture'},bytes(32)))

    def test_entities_use_corrected_literal_action(self):
        c,i,w,d,s=fixture()
        item=next(x for x in d if x['id']=='c')
        start=item['text'].index('mañana')
        item['entities']=[dict(start=start,end=start+6,value='mañana',label='DATE')]
        payload=family_payload(c,i,w,d,s,set(),evaluation=0)
        draft=next(x['draft'] for x in payload['rows'] if x['id']=='c')
        self.assertEqual(draft['entities'][0],dict(start=start,end=start+6,value='mañana',label='DATE',action=0))

    def test_single_action_correction_clears_weak_action_count_metadata(self):
        key = 'ML02-CAND-3842'
        text = 'Rechaza la solicitud SOL-SINT-291 de mover entrega del informe al 10 de febrero de 2028.'
        group = 'solicitudes_de_cambio:02'
        intent = 'REJECT_CHANGE_REQUEST'
        assignment = dict(group=group, split='train', text_sha256=sha256(text.encode('utf8')).hexdigest())
        candidates = {key: dict(id=key, text=text, scenario_group='solicitudes_de_cambio')}
        index = {key: assignment}
        entities = []
        for label, value in [('REQUEST_REFERENCE', 'SOL-SINT-291'), ('EVENT_REFERENCE', 'entrega del informe'),
                             ('DATE', '10 de febrero de 2028')]:
            start = text.index(value)
            entities.append(dict(label=label, value=value, start=start, end=start + len(value)))
        development = [dict(id=key, text=text, intent=intent, entities=entities, group=group, split='train',
                            source='synthetic_template_v2', reviewed_by_human=False)]
        scores = {key: dict(intent=intent, confidence=.9, margin=.8)}
        flags = ['ambiguous', 'incomplete', 'multiple']
        for split_required in (False, True):
            with self.subTest(split_required=split_required):
                issues = ['split_required'] if split_required else []
                intents = [] if split_required else [intent, 'UPDATE_CHANGE_REQUEST']
                weak = {key: dict(assignment, id=key, reviewed_by_human=False, intents=intents, entities=[],
                                  flags=flags, issues=issues, eligible_single=False, votes={})}
                payload = family_payload(candidates, index, weak, development, scores, set(), evaluation=0)
                row, = payload['rows']
                review = dict(row['draft'], id=key, text_sha256=row['sha'], guide_version=payload['version'],
                              reviewer_id='titular', split_required=row['split_required'],
                              context=dict(mode='standalone', previous_id=None))
                check_links(review, candidates[key], candidates, index, payload['catalog'])
                self.assertFalse(row['split_required'])
                self.assertEqual(row['draft'], dict(intents=[intent], entities=[dict(e, action=0) for e in entities],
                                                    flags=['ambiguous', 'incomplete']))
                self.assertEqual(weak[key]['flags'], ['ambiguous', 'incomplete', 'multiple'])

    def test_rejects_invalid_train_inputs_and_ignores_evaluation_scores(self):
        c,i,w,d,s=fixture()
        s['h1']={'intent':'secret','confidence':float('nan'),'margin':float('nan')}
        family_payload(c,i,w,d,s,set(),evaluation=0)
        s['a']['confidence']=math.nan
        with self.assertRaises(ValueError): family_payload(c,i,w,d,s,set())
        s['a']['confidence']=.5
        i['a']['text_sha256']='corrupt'
        with self.assertRaises(ValueError): family_payload(c,i,w,d,s,set())
        i['a']['text_sha256']=sha256(c['a']['text'].encode()).hexdigest()
        d[0]['split']='validation'
        with self.assertRaises(ValueError): family_payload(c,i,w,d,s,set())

if __name__=='__main__': unittest.main()
