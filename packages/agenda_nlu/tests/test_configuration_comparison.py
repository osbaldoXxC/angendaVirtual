import unittest
from dataclasses import replace
from unittest.mock import patch
from agenda_nlu.configuration_comparison import CandidateConfiguration, compare_configurations
from agenda_nlu.models import ModelConfig
from agenda_nlu.training_components import LossConfig
from agenda_nlu.training_loop import EpochResult, LoopConfig, TrainingResult
from agenda_nlu.training_step import TrainingStepConfig

class ConfigurationComparisonTest(unittest.TestCase):
    def setUp(self):
        base = LoopConfig(1, 2, 1, 1, 0.01, 0.0, TrainingStepConfig(LossConfig(1, 1), 1, True))
        self.runs = tuple(replace(base, seed=seed) for seed in (1, 2, 3, 4, 5))
        model = ModelConfig(4, 0, 2, 2, 4, 3, 1, 0.0)
        self.configs = (CandidateConfiguration("one", "bigru", model, self.runs),
                        CandidateConfiguration("two", "bilstm", model, self.runs))

    def test_common_seeds_and_selections_are_used_for_all_runs(self):
        def fake(architecture, model, batch, run, features, splits, **kwargs):
            self.assertEqual(kwargs, {"train_ids": ("train",), "validation_ids": ("validation",)})
            return TrainingResult(None, (EpochResult(1, 0.0, float(run.seed)),), 1, run.seed, "test")
        with patch("agenda_nlu.configuration_comparison.train_candidate", side_effect=fake) as train:
            reports = compare_configurations(self.configs, object(), object(), object(),
                                             train_ids=["train"], validation_ids=["validation"])
        self.assertEqual(train.call_count, 10)
        self.assertEqual(reports[0].validation_losses, (1, 2, 3, 4, 5))
        self.assertEqual(reports[0].mean_validation_loss, 3)
        self.assertEqual(reports[0].loss_range, (1, 5))

    def test_inconsistent_seeds_or_hyperparameters_fail_before_any_run(self):
        for runs in (tuple(reversed(self.runs)), self.runs[:-1] + (replace(self.runs[-1], epochs=3),)):
            with patch("agenda_nlu.configuration_comparison.train_candidate") as train:
                with self.assertRaises(ValueError):
                    compare_configurations((self.configs[0], replace(self.configs[1], runs=runs)),
                                           object(), object(), object(), train_ids=["a"], validation_ids=["b"])
                train.assert_not_called()

class SyntheticComparisonIntegrationTest(unittest.TestCase):
    def test_five_seed_comparison_trains_real_cpu_models(self):
        from test_candidate_training import CandidateTrainingTest
        fixture = CandidateTrainingTest()
        fixture.setUp()
        runs = tuple(replace(fixture.config, seed=seed) for seed in (1, 2, 3, 4, 5))
        config = CandidateConfiguration("synthetic", "bigru", fixture.model, runs)
        result = compare_configurations((config,), fixture.features, fixture.splits, fixture.batch,
                                        train_ids=("a",), validation_ids=("b",))
        self.assertEqual(tuple(run.seed for run in result[0].runs), (1, 2, 3, 4, 5))
        self.assertEqual(len(result[0].validation_losses), 5)
