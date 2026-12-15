import unittest

from agenda_nlu.curation import encode
from agenda_nlu.pilot import digest
from agenda_nlu.slot_expansion import generate, render, INTENTS, VALUES
from agenda_nlu.slot_templates import pairs, templates


class SlotExpansionTest(unittest.TestCase):
    def test_training_only_with_unicode_literal_roles(self):
        extra, _ = generate([*templates(), *pairs()],[],{k:1 for k in VALUES})
        self.assertEqual({row["intent"] for row in extra},INTENTS)
        self.assertEqual(len({row["id"] for row in extra}),len(extra))
        for row in extra:
            self.assertIs(row["reviewed_by_human"],False)
            self.assertEqual(row["split"],"train")
            self.assertEqual(digest(row["text"].encode()),row["text_sha256"])
            for e in row["entities"]:
                self.assertEqual(row["text"][e["start"]:e["end"]],e["value"])

    def test_different_values_of_guarded_pattern_block_entire_family(self):
        pattern = ("CREATE_EVENT","Programa {EVENT_TITLE} para {DATE} a las {TIME} en {LOCATION}.")
        guard = dict(text="¡PROGRAMA otra cosa para ayer a las once en el puerto!")
        self.assertEqual(generate([pattern],[guard],{"DATE":1}),([],{"CREATE_EVENT":1}))
        self.assertEqual(generate([pattern],[],{"DATE":0}),([],{}))
        self.assertEqual(generate([pattern],[],{"DATE":False}),([],{}))

    def test_quoted_actions_emit_references_with_the_original_spans(self):
        rows, skipped = generate(pairs(), [], {"EVENT_REFERENCE": 1})
        legacy_rows, legacy_skipped = generate(pairs(), [], {"EVENT_TITLE": 1}, legacy_titles=True)
        self.assertEqual(skipped, legacy_skipped)
        self.assertEqual({row["intent"] for row in rows}, {"CANCEL_EVENT", "COMPLETE_EVENT"})
        self.assertEqual(len(rows), len(legacy_rows))
        for row, legacy in zip(rows, legacy_rows):
            self.assertEqual(row, dict(
                legacy,
                entities=[dict(legacy["entities"][0], label="EVENT_REFERENCE")],
                source="synthetic-reference-es-v2",
                annotation_method="typed-reference-template",
            ))

    def test_legacy_titles_require_explicit_opt_in_and_reproduce_historical_rows(self):
        self.assertEqual(generate(pairs(), [], {"EVENT_TITLE": 1}), ([], {}))
        legacy_rows, skipped = generate(pairs(), [], {"EVENT_TITLE": 1}, legacy_titles=True)
        self.assertEqual(skipped, {})
        self.assertEqual({row["entities"][0]["label"] for row in legacy_rows}, {"EVENT_TITLE"})
        self.assertEqual(digest(encode(legacy_rows)),
                         "cffb7506bac64b447871c7a158100661ce9f98a8f1110f522cd0250a715287ad")

    def test_quoted_title_must_match_entire_capture_in_both_modes(self):
        for intent, pattern in (
            ("CANCEL_EVENT", "Cancela la cita «Título {EVENT_TITLE}»."),
            ("COMPLETE_EVENT", 'Completa la cita "{EVENT_TITLE} adjunto".'),
        ):
            for legacy_titles in (False, True):
                with self.subTest(intent=intent, legacy_titles=legacy_titles):
                    with self.assertRaisesRegex(ValueError, "Expected an exact quoted appointment title"):
                        render(intent, pattern, legacy_titles=legacy_titles)

    def test_misassigned_duplicate_or_unapproved_roles_fail(self):
        for intent, pattern in (("QUERY_EVENTS","Consulta {EVENT_TITLE}"),
                                ("COMPLETE_EVENT","Cancela la cita «{EVENT_TITLE}»"),
                                ("CANCEL_EVENT","Cancela {EVENT_TITLE}"),
                                ("COMPLETE_EVENT","Completa «{EVENT_TITLE}» el {DATE}"),
                                ("CREATE_EVENT","Pon {EVENT_REFERENCE}"),
                                ("CHECK_AVAILABILITY","Consulta {END_TIME}"),
                                ("CREATE_EVENT","Crea {EVENT_TITLE} el {DATE} o el {DATE}"),
                                ("UPDATE_EVENT","Edita {EVENT_REFERENCE} con {PERMISSION}"),
                                ("UNKNOWN","Consulta {DATE}")):
            with self.assertRaises(ValueError):
                render(intent,pattern)
