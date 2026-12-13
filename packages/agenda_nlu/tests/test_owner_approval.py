import hmac
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from agenda_nlu.owner_approval import PURPOSE, inspect_inbox, load_approved_batches, owner_form, verify_approval
from agenda_nlu.pilot import digest
from agenda_nlu.pilot_cli import guide_version, render
from agenda_nlu.semantic_catalog import load_catalog


class OwnerReleaseTests(TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.inbox = Path(self.temp.name)
        self.path = self.inbox / "Agenda-ML-aprobacion-1.json"
        self.key = bytes(range(32))
        self.catalog = load_catalog()
        self.rows = {"fixture": dict(id="fixture", text="test", scenario_group="test")}
        self.item = dict(id="fixture", text_sha256=digest(b"test"), guide_version=guide_version(self.catalog),
                         reviewer_id="titular", recorded_at="2026-01-01T00:00:00Z",
                         evidence_reference="fixture", intents=["QUERY_EVENTS"], entities=[], flags=[])

    def store(self, **changes):
        body = dict(purpose=PURPOSE, approved_at="2026-01-02T00:00:00Z",
                    review=json.dumps(dict(self.item, **changes)) + "\n")
        payload = json.dumps(body)
        signature = hmac.digest(self.key, payload.encode(), "sha256").hex()
        self.path.write_text(json.dumps(dict(payload=payload, signature=signature)), "utf-8")

    def status(self):
        return inspect_inbox(self.inbox, self.rows, self.catalog, self.key)["status"]

    def test_private_and_unapproved_exports(self):
        self.assertNotIn(self.key.hex(), render(self.rows, self.catalog))
        self.assertIn(self.key.hex(), owner_form(self.rows, self.catalog, self.key))
        self.path.write_text(json.dumps(self.item), "utf-8")
        self.assertEqual(self.status(), "waiting")
        self.store()
        self.assertEqual(self.status(), "verified")
        with self.assertRaises(ValueError):
            verify_approval(self.path, self.rows, self.catalog, b"x" * 32)
        self.path.write_text(self.path.read_text("utf-8").replace("QUERY_EVENTS", "CREATE_EVENT"), "utf-8")
        self.assertEqual(self.status(), "waiting")

    def test_ineligible_owner_or_changed_version(self):
        for edit in (dict(reviewer_id="invitado"), dict(guide_version="old"),
                     dict(recorded_at="2026-01-03T00:00:00Z"), dict(text_sha256=digest(b"edit"))):
            self.store(**edit)
            self.assertEqual(self.status(), "waiting")

    def test_conflict_is_not_silently_resolved(self):
        self.store()
        self.path = self.inbox / "Agenda-ML-aprobacion-1 (1).json"
        self.store(intents=["CREATE_EVENT"])
        self.assertEqual(self.status(), "conflict")

    def test_each_new_batch_requires_its_own_owner_approval(self):
        self.store()
        first = self.path
        second_rows = {"new": dict(id="new", text="next", scenario_group="test")}
        batches = [self.rows, second_rows]
        with self.assertRaises(ValueError):
            load_approved_batches([first, first], batches, self.catalog, self.key)
        self.path = self.inbox / "Agenda-ML-aprobacion-extra.json"
        self.store(id="new", text_sha256=digest(b"next"))
        versions, (records, _) = load_approved_batches([first, self.path], batches, self.catalog, self.key)
        self.assertEqual(len(set(versions)), 2)
        self.assertEqual(set(records), {"fixture", "new"})
        with self.assertRaises(ValueError):
            load_approved_batches([first, first], [self.rows, self.rows], self.catalog, self.key)

    def test_signed_batches_connect_to_grouped_partitions(self):
        from unittest.mock import patch
        from agenda_nlu.candidate_dataset import prepare_candidate_dataset
        from agenda_nlu.grouped_split import SplitConfig

        batches, paths, groups = [], [], {}
        for n in range(4):
            key, text = f"fixture-{n}", f"prueba {n}"
            self.path = self.inbox / f"batch-{n}.json"
            self.store(id=key, text_sha256=digest(text.encode()))
            batches.append({key: dict(id=key, text=text, scenario_group="test")})
            paths.append(self.path)
            groups[key] = dict(template_family=f"f{n}", speaker=f"s{n}")
        with patch("agenda_nlu.owner_approval.owner_key", return_value=self.key):
            result = prepare_candidate_dataset(paths, batches, self.catalog, groups,
                                               SplitConfig("fixture", 1, 1, 1, 1),
                                               frozen_holdout_ids=frozenset({"fixture-3"}))
        self.assertEqual(result.dataset.split.assignments["fixture-3"], "holdout")
        self.assertEqual(set(result.dataset.split.assignments.values()), {"train", "validation", "test", "holdout"})
