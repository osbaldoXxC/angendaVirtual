from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

from agenda_nlu.auto_pipeline import read
from agenda_nlu.specialist_cycle import cycle, probe, step


class SpecialistCycleTests(TestCase):
    def setUp(self):
        directory=TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root=Path(directory.name)

    def test_pins_the_first_result_and_reuses_it_without_overwriting(self):
        path=self.root/"result.json"
        report={"sha256":"a"*64}
        self.assertEqual(step(path,lambda _:report),(report,"built"))
        self.assertEqual(step(path,lambda previous:previous),(report,"reused"))
        with self.assertRaises(ValueError):
            step(path,lambda _:{"sha256":"b"*64})
        self.assertEqual(read(path),report)

    def test_failure_is_scoped_and_checkpoint_does_not_contain_private_data(self):
        with patch("agenda_nlu.specialist_cycle.branch",side_effect=[
            ValueError("Rebuild development after new owner decisions private-text"),
            {"status":"verified","fit":"reused"},
            {"status":"verified","fit":"built"},
        ]) as run:
            result=cycle(self.root)
        self.assertEqual([args.args[1] for args in run.call_args_list],["dialogue","civil","short_titles"])
        self.assertEqual(result["branches"]["short_titles"]["fit"],"built")
        self.assertEqual(result["status"],"partial")
        self.assertEqual(result["branches"]["dialogue"],dict(status="blocked",reason="owner_sync"))
        self.assertEqual(result["branches"]["civil"]["status"],"verified")
        self.assertNotIn("private-text",str(result))
        self.assertEqual(read(self.root/"specialist-cycle.json"),result)
        self.assertFalse((self.root/"cycle.lock").exists())
        for flag in ("test_evaluated","holdout_evaluated","activated"):
            self.assertIs(result[flag],False)

    def test_missing_civil_branch_prevents_reusing_a_stale_short_title_model(self):
        with patch("agenda_nlu.specialist_cycle.branch",side_effect=[
            {"status":"verified"},ValueError("private-text")
        ]) as run:
            result=cycle(self.root)
        self.assertEqual(run.call_count,2)
        self.assertEqual(result["branches"]["short_titles"],dict(status="blocked",reason="civil_dependency"))
        self.assertEqual(result["status"],"partial")

    def test_lock_contention_never_starts_or_releases_another_cycle(self):
        lock=self.root/"cycle.lock"
        lock.touch()
        with patch("agenda_nlu.specialist_cycle.branch") as branch,self.assertRaises(FileExistsError):
            cycle(self.root)
        branch.assert_not_called()
        self.assertTrue(lock.exists())

    def test_resume_fails_closed_on_changed_diagnostic_hash_or_blind_use(self):
        report=dict(input_sha256="v",baseline_sha256="p",probes_sha256="d",
                    activated=False,holdout_evaluated=False,test_evaluated=False)
        build=Mock()
        def resume(item):
            return probe(item,{"input_sha256":"v"},{"input_sha256":"p"},"d",build)
        self.assertIs(resume(report),report)
        for key in report:
            with self.subTest(key=key),self.assertRaises(ValueError):
                resume({**report,key:True})
        build.assert_not_called()
