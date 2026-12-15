import unittest
from dataclasses import replace
from hashlib import sha256
import json

from agenda_nlu.coverage_repair import deficits, generate, render
from agenda_nlu.family_folds import family_folds
from agenda_nlu.repair_experiment import fixed_splits
from agenda_nlu.semantic_catalog import load_catalog
from agenda_nlu.weak_training import Record


class RepairTests(unittest.TestCase):
    def test_recall_heuristic_requires_the_full_catalog(self):
        metrics = {i: dict(correct=3, support=5) for i in load_catalog()["intents"]}
        metrics["RESTORE_EVENT"] = dict(correct=2, support=5)
        self.assertEqual(deficits(metrics), ["RESTORE_EVENT"])
        metrics.pop("DELETE_EVENT")
        with self.assertRaises(ValueError):
            deficits(metrics)

    def test_unicode_offsets_provenance_and_missing_roles(self):
        catalog = load_catalog()
        _, rows = render("ASSIGN_EVENT", "Asigna 📅 {EVENT_REFERENCE} a {ASSIGNEE}", catalog)
        self.assertEqual(len({r["group"] for r in rows}), 1)
        self.assertEqual(len({r["id"] for r in rows}), 5)
        for row in rows:
            self.assertIs(row["reviewed_by_human"], False)
            self.assertEqual(row["split"], "train")
            self.assertEqual(row["text_sha256"], sha256(row["text"].encode()).hexdigest())
            for e in row["entities"]:
                self.assertEqual(row["text"][e["start"]:e["end"]], e["value"])
        for template in ("Asigna {EVENT_REFERENCE}", "Asigna {ASSIGNEE} a {ASSIGNEE} para {EVENT_REFERENCE}"):
            with self.assertRaises(ValueError):
                render("ASSIGN_EVENT", template, catalog)
        with self.assertRaises(ValueError):
            render("OUT_OF_SCOPE", "Consulta mi agenda", catalog)
        with self.assertRaises(ValueError):
            render("DELETE_EVENT", "Compra un boleto para {EVENT_REFERENCE}", catalog)

    def test_one_unseen_slot_collision_rejects_an_entire_family(self):
        patterns = [("ASSIGN_EVENT", "Asigna {EVENT_REFERENCE} a {ASSIGNEE}"),
                    ("DELETE_EVENT", "Elimina {EVENT_REFERENCE}")]
        guards = [{"text":"¿ASIGNA la entrevista de Becas a Aurelia?", "split":"test"}]
        rows, skipped = generate(patterns, {"ASSIGN_EVENT"}, guards)
        self.assertEqual(rows, [])
        self.assertEqual(skipped, {"ASSIGN_EVENT":1})

    def test_original_folds_are_not_reshuffled_or_scored_on_new_templates(self):
        base = [Record(str(i), "muestra "+str(i), "train", str(i), "QUERY_EVENTS", (), "test") for i in range(5)]
        before = family_folds(base)
        ids = [[r.id for r in validation] for _, validation in before]
        selection = dict(folds_sha256=sha256(json.dumps(ids).encode()).hexdigest(), fold_sizes=list(map(len,ids)))
        additional = replace(base[0], id="new", group="new-family", text="Consulta mis citas")
        after = fixed_splits(base, [additional], selection)
        for (train, valid), (new_train,new_valid) in zip(before,after,strict=True):
            self.assertEqual(valid, new_valid)
            self.assertEqual(new_train, train+[additional])
        for row in (replace(additional, split="validation"), replace(additional, group=base[2].group),
                    replace(additional, id=base[4].id)):
            with self.assertRaises(ValueError):
                fixed_splits(base, [row], selection)
