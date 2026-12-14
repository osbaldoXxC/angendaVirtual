from dataclasses import replace
import unittest
from unittest.mock import Mock, patch

from agenda_nlu.auto_pipeline import read
from agenda_nlu.context_entities import PHRASES, TEMPORAL, extract, profile_features, tokens_of
from agenda_nlu.context_training import DOCS, train
from agenda_nlu.phrase_experiment import verify_selection
from agenda_nlu.phrase_folds import score_fold, select, summarize
from agenda_nlu.subword_turn import refusal_evidence
from agenda_nlu.weak_training import EntitySpan, Record


class PhraseFeaturesTest(unittest.TestCase):
    def setUp(self):
        text = "Agenda «🗓 mañana» pasado mañana a las tres de la tarde"
        self.row = Record("a",text,"train","g","CREATE_EVENT",
                          (EntitySpan(text.index("🗓"),text.index("»"),"EVENT_TITLE"),),"synthetic-test")

    def test_profiles_share_training_features_and_do_not_annotate_quoted_dates_as_times(self):
        row = self.row
        tokens = tokens_of(row.text)
        for profile in (PHRASES,TEMPORAL):
            with self.subTest(profile=profile):
                seen = []
                def capture(*args):
                    seen.append(profile_features(*args))
                    return seen[-1]
                with patch("agenda_nlu.context_training.profile_features",side_effect=capture):
                    raw,tags = train([row],profile=profile)
                self.assertTrue(raw)
                tagger = Mock()
                tagger.tag.return_value = ["O"]*len(tokens)
                self.assertEqual(extract(tagger,row.text,row.intent,tags,profile=profile),())
                tagger.tag.assert_called_once_with(seen[0])
                quoted,relative = [f for t,f in zip(tokens,seen[0],strict=True) if t.text=="mañana"]
                self.assertTrue(quoted["quoted"])
                self.assertFalse(relative["quoted"])
                key = "kind" if profile==PHRASES else "temporal/temporal_relative"
                self.assertNotIn(key,quoted)
                self.assertIn(key,relative)
        with self.assertRaises(ValueError):
            profile_features(row.text,tokens,row.intent,"unknown")

    def test_held_family_cannot_cross_a_fold(self):
        row = self.row
        valid = replace(row,id="b",split="validation",text="Agenda una cita")
        for invalid in (valid,replace(valid,group="other",id="a"),
                        replace(valid,group="other",text=row.text),replace(valid,group="other",split="test")):
            with self.assertRaises(ValueError):
                score_fold([row],[invalid],{},TEMPORAL)

    def test_competing_objectives_and_evidence_integrity(self):
        def item(exact,hits):
            return dict(summary=summarize([dict(rows=10,exact=exact,expected=20,predicted=20,hits=hits,
                                                invalid=0,false_refusals=1)]))
        baseline = item(5,14)
        self.assertEqual(select({"baseline":baseline,PHRASES:item(6,13),TEMPORAL:item(4,15)}),"baseline")
        self.assertEqual(select({"baseline":baseline,TEMPORAL:item(6,15)}),TEMPORAL)
        report = read(DOCS/"EVIDENCIA-TRAMOS-FAMILIAS.json")
        base = refusal_evidence(DOCS)
        self.assertEqual(verify_selection(report,base),report["selected"])
        with self.assertRaises(ValueError):
            verify_selection(dict(report,test_evaluated=True),base)
        report["comparisons"]["baseline"]["summary"]["exact"] += 1
        with self.assertRaises(ValueError):
            verify_selection(report,base)
