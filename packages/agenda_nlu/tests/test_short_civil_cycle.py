import unittest
from unittest.mock import patch

from agenda_nlu.civil_augmentation import isolated
from agenda_nlu.civil_probe import probes
from agenda_nlu.civil_templates import generate, generate_short
from agenda_nlu.context_entities import SHORT_TITLES
from agenda_nlu.short_civil_cycle import decoder, diagnostic_cases


class ShortCivilCycleTest(unittest.TestCase):
    def test_duplicate_and_shared_family_excluded_together(self):
        additions=generate_short([])
        combined=generate([],expand_locations=True)+additions
        sample=additions[0]
        expected=[r for r in combined if r["group"]!=sample["group"]]
        self.assertTrue(expected)
        self.assertEqual(isolated(combined,[],[],{sample["group"]}),expected)
        self.assertEqual(isolated(combined,[sample["text"]],[],set()),expected)
        self.assertFalse(any(r["group"]==sample["group"] for r in
                             isolated(combined,[],[sample["text"]],set())))

    def test_short_diagnostics_are_literal_and_disjoint(self):
        original=list(probes())
        cases=diagnostic_cases([r["text"] for r in original+generate_short([])])
        self.assertEqual(len(cases),24)
        for row in cases:
            for e in row["entities"]:
                self.assertEqual(row["text"][e["start"]:e["end"]],e["value"])
        with self.assertRaises(ValueError):
            diagnostic_cases([cases[0]["text"].upper()])

    @patch("agenda_nlu.short_civil_cycle.load_predictor")
    def test_disallowed_reports_never_load_artifacts(self,load):
        model=dict(input_sha256="a",validation_sha256="v",activated=False,
                   test_evaluated=False,holdout_evaluated=False)
        report=dict(model,probes_sha256="p",profile=dict(crf_profile=SHORT_TITLES,
                                                        crf_directory="dir",crf_sha256="b"))
        for change in (dict(activated=True),dict(test_evaluated=True),dict(holdout_evaluated=True),
                       dict(validation_sha256="other"),dict(probes_sha256="other"),
                       dict(profile=dict(report["profile"],directory="other"))):
            with self.assertRaises(ValueError):
                decoder(None,model,dict(report,**change),SHORT_TITLES,"p")
        load.assert_not_called()
