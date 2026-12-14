import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import torch

from agenda_nlu.intent_probe import PROBES
from agenda_nlu.regularization_experiment import cached_pairs, choose
from agenda_nlu.subword_intents import fit
from agenda_nlu.weak_training import Record


class RegularizationTest(unittest.TestCase):
    def test_fold_resume_checks_code_inputs_hyperparameters_and_bytes(self):
        original = Record("1", "texto ficticio", "train", "a", "QUERY_EVENTS", (), "test")
        held = Record("2", "pregunta privada de ejemplo", "validation", "b", "QUERY_EVENTS", (), "test")
        fold = ([original],[held])
        result = ({"2":{"intent":"QUERY_EVENTS"}},[])
        with TemporaryDirectory() as temp, patch(
                "agenda_nlu.regularization_experiment.fold_predictions", return_value=result) as fit_fold:
            root = Path(temp)
            first = cached_pairs(root,"abc",fold,{"seed":1})
            self.assertEqual(first,{"2":("QUERY_EVENTS","QUERY_EVENTS")})
            path, = root.glob("*.json")
            self.assertNotIn(held.text,path.read_text("utf8"))
            self.assertEqual(cached_pairs(root,"abc",fold,{"seed":1}),first)
            self.assertEqual(fit_fold.call_count,1)
            cached_pairs(root,"abc",fold,{"seed":2})
            cached_pairs(root,"def",fold,{"seed":1})
            self.assertEqual(fit_fold.call_count,3)
            path.write_bytes(b"{}")
            with self.assertRaises(ValueError):
                cached_pairs(root,"abc",fold,{"seed":1})
            self.assertEqual(fit_fold.call_count,3)

    def test_no_tradeoff_against_rejection_or_original_accuracy(self):
        def entry(score):
            return {"all": dict(macro_f1=score, missed_refusals=3, false_refusals=2),
                    "package": dict(correct=20, missed_refusals=1, false_refusals=1)}

        base, improved = entry(.5), entry(.6)
        for split in ("package", "all"):
            for error in ("missed_refusals", "false_refusals"):
                worse = entry(.8)
                worse[split][error] += 1
                self.assertIs(choose([base, worse, improved]), improved)
        worse = entry(.9)
        worse["package"]["correct"] -= 1
        self.assertIs(choose([base, worse, entry(.4)]), base)
        self.assertIs(choose([base, entry(.5)]), base)

    def test_fixed_training_is_reproducible_and_does_not_fit_validation(self):
        train = [Record(str(i), "ejemplo de cita " + name, "train", str(i), name, (), "test")
                 for i, name in enumerate(PROBES)]
        config = dict(epochs=2, balance=True, fixed=True, out_of_fold=True, seed=505,
                      feature_dropout=.25, refusal_weight=2.)
        previous = torch.get_num_threads()
        try:
            torch.set_num_threads(1)
            def logits(text, intent):
                valid = [Record("reserved", text, "validation", "reserved", intent, (), "test")]
                model, _ = fit(train, valid, **config)
                self.assertNotIn(text, model.vectorizers[1].vocabulary_)
                return model.logits(["cita", "comprar"])
            torch.testing.assert_close(logits("reservada", "OUT_OF_SCOPE"),
                                       logits("desconocida", "CREATE_EVENT"), rtol=0, atol=0)
        finally:
            torch.set_num_threads(previous)
        for bad in (dict(feature_dropout=1), dict(feature_dropout=float("nan")),
                    dict(refusal_weight=0), dict(refusal_weight=True)):
            with self.assertRaisesRegex(ValueError, "regularization"):
                fit([], [], **bad)
