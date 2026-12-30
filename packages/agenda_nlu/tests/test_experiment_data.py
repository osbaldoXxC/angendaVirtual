from dataclasses import replace
from unittest import TestCase

from agenda_nlu.candidate_dataset import CandidateAnnotation, CandidateDataset
from agenda_nlu.experiment_data import (SpecialPrediction, corpus_fingerprint,
                                        evaluate_special_cases, prepare_experiment)
from agenda_nlu.grouped_split import SplitAssignments
from agenda_nlu.pilot_consensus import AdjudicatedCorpus
from agenda_nlu.semantic_catalog import load_catalog
from agenda_nlu.tokenizers import VocabularyConfig


class ReviewedExperimentTests(TestCase):
    def setUp(self):
        self.catalog = load_catalog()
        assignments = dict(a="train", b="validation", c="test", d="holdout",
                           e="validation", f="train", g="holdout")
        groups = {k: "group-" + k for k in assignments}
        split = SplitAssignments(assignments, groups, {}, "frozen-input")
        actions = {k: ("QUERY_EVENTS",) for k in assignments}
        actions["e"] = ("CREATE_EVENT", "CANCEL_EVENT")
        flags = {k: () for k in assignments}
        flags.update(e=("multiple",), f=("negative",), g=("incomplete",))
        annotations = {k: CandidateAnnotation(k, "texto " + k, actions[k][0] if k != "e" else "[]",
                                               (), "test-only") for k in assignments}
        self.corpus = AdjudicatedCorpus(CandidateDataset(annotations, split), actions, flags,
                                        frozenset("efg"))
        self.options = dict(vocabulary=VocabularyConfig("word", "PAD", "UNK", (), 1, 32),
                            max_sequence_length=10)
        self.release = corpus_fingerprint(self.corpus, self.catalog)

    def prepare(self):
        return prepare_experiment(self.corpus, self.catalog, **self.options,
                                  verify_release=lambda value: value == self.release)

    def test_separate_validation_uses_order_and_preserves_every_source(self):
        data = self.prepare()
        self.assertEqual(set(data.features.examples), {"a", "b"})
        self.assertEqual(len(self.corpus.dataset.annotations), 7)
        self.assertEqual(len(data.tag_ids), 77)
        self.assertEqual(set(data.separate_cases), {"e"})
        self.assertNotIn("f", data.features.tokenizer.vocabulary)
        pred = SpecialPrediction(("CANCEL_EVENT", "CREATE_EVENT"), frozenset({"multiple"}), True, False)
        report = evaluate_special_cases(self.corpus, self.catalog, data, {"e": pred})
        self.assertEqual(report["multiple"]["ordered_actions_correct"], 0)
        self.assertEqual(report["overall"]["clarifications"], 1)
        with self.assertRaises(ValueError):
            evaluate_special_cases(self.corpus, self.catalog, data, {"e": pred, "g": pred})

    def test_no_implicit_approval_or_silent_reassignment(self):
        with self.assertRaises(ValueError):
            prepare_experiment(self.corpus, self.catalog, **self.options, verify_release=lambda _: False)
        self.corpus.dataset.split.assignments["g"] = "train"
        with self.assertRaises(ValueError):
            self.prepare()
        self.corpus = replace(self.corpus, needs_separate_evaluation=frozenset())
        with self.assertRaises(ValueError):
            corpus_fingerprint(self.corpus, self.catalog)
