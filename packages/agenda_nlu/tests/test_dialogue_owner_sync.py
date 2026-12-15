import unittest

from agenda_nlu.curation import owner_example
from agenda_nlu.dialogue_experiment import check_owner_sync


class DialogueOwnerSyncTest(unittest.TestCase):
    def setUp(self):
        self.rows = {"one": {"text": "Cancela la cita de mapas"}}
        self.index = {"one": {"split": "train", "group": "family-one"}}
        self.entity = dict(label="EVENT_REFERENCE", value="la cita de mapas", start=8, end=24)
        self.decision = dict(
            reviewed_by_human=True, split="train", intents=["CANCEL_EVENT"],
            context={"mode": "standalone"}, flags=[], entities=[dict(self.entity, action=0)],
            approval_sha256="a" * 64,
        )
        self.example = dict(
            id="one", text=self.rows["one"]["text"], group="family-one", split="train",
            intent="CANCEL_EVENT", entities=[self.entity], reviewed_by_human=True,
            source="owner/" + "a" * 64,
        )

    def check(self, source, accepted, conflicts=()):
        check_owner_sync(source, self.rows, self.index, accepted, conflicts)

    def test_matches_exact_materialized_owner_row(self):
        example, reason = owner_example("one", self.rows["one"]["text"], self.index["one"], self.decision)
        self.assertEqual((example, reason), (self.example, "owner"))
        self.check([example, {"id": "synthetic", "reviewed_by_human": False}], {"one": self.decision})

    def test_rejects_missing_stale_and_duplicate_rows(self):
        for rows in ([], [self.example, self.example],
                     [dict(self.example, source="owner/" + "b" * 64)],
                     [dict(self.example, intent="COMPLETE_EVENT")],
                     [dict(self.example, entities=[])],
                     [dict(self.example, text="Otro texto")],
                     [dict(self.example, split="validation")],
                     [dict(self.example, group="other-family")],
                     [dict(self.example, reviewed_by_human=False)]):
            with self.subTest(rows=rows):
                with self.assertRaisesRegex(ValueError, "Rebuild development"):
                    self.check(rows, {"one": self.decision})

    def test_rejects_unsigned_reviews_and_conflicts_in_source(self):
        for row, conflicts in ((self.example, ()),
                               (dict(self.example, reviewed_by_human=False), ()),
                               ({"id": "one", "reviewed_by_human": False}, ("one",))):
            with self.subTest(row=row, conflicts=conflicts):
                with self.assertRaisesRegex(ValueError, "Rebuild development"):
                    self.check([row], {}, conflicts)

    def test_nonstandalone_and_holdout_decisions_stay_out_of_development(self):
        self.index["blind"] = dict(split="holdout", group="family-blind")
        accepted = {
            "one": dict(self.decision, context={"mode": "follow_up"}),
            "blind": dict(self.decision, split="holdout"),
        }
        self.check([], accepted)
        with self.assertRaisesRegex(ValueError, "Rebuild development"):
            self.check([{"id": "one", "reviewed_by_human": False}], accepted)
