import unittest
from datetime import datetime, timezone

from agenda_nlu.instruction_batch import InstructionInput, prepare_instruction_batch
from agenda_nlu.request_batch import RequestInput, prepare_request_batch
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.transcription_review import (
    begin_transcript_review,
    edit_transcript,
    prepare_reviewed_instructions,
    record_uncertainty_assessment,
)


SCOPE = TemporalScope(*(f"00000000-0000-0000-0000-{n:012d}" for n in range(1, 5)))
NOW = datetime(2028, 3, 1, 12, tzinfo=timezone.utc)
TWO_QUERIES = "Consulta mis citas hoy y luego consulta mis citas mañana"


class InstructionBatchTest(unittest.TestCase):
    def test_connector_preserves_exact_order_and_offsets(self):
        instructions = (InstructionInput(0, 22, "QUERY"), InstructionInput(31, 56, "QUERY"))
        result = prepare_instruction_batch(TWO_QUERIES, SCOPE, instructions, NOW,
                                           segmentation_unambiguous=True)
        self.assertEqual(result.status, "prepared")
        self.assertEqual(
            [(item.ordinal, TWO_QUERIES[item.start:item.end]) for item in result.batch.instructions],
            [(0, "Consulta mis citas hoy"), (1, "consulta mis citas mañana")],
        )

    def test_single_instruction_preserves_surrounding_punctuation(self):
        phrase = "Consulta mis citas hoy"
        text = f" ¿{phrase}? "
        result = prepare_instruction_batch(text, SCOPE, (InstructionInput(2, 2 + len(phrase), "QUERY"),),
                                           NOW, segmentation_unambiguous=True)
        self.assertEqual(result.status, "prepared")
        item = result.batch.instructions[0]
        self.assertEqual(text[item.start:item.end], phrase)

    def test_keeps_quoted_connector_and_second_instruction_negation(self):
        left = "Consulta la cita con el título «Hoy y luego consulta mañana»"
        separator = " y luego "
        right = "no canceles la cita de mañana"
        text = left + separator + right
        instructions = (InstructionInput(0, len(left), "QUERY"),
                        InstructionInput(len(left + separator), len(text), "MUTATION"))
        result = prepare_instruction_batch(text, SCOPE, instructions, NOW, segmentation_unambiguous=True)
        self.assertEqual(result.status, "prepared")
        self.assertEqual([text[item.start:item.end] for item in result.batch.instructions], [left, right])

    def test_connector_cannot_omit_or_merge_an_instruction(self):
        text = TWO_QUERIES + " y muestra mis citas del viernes"
        for spans in (
            (InstructionInput(0, 22, "QUERY"), InstructionInput(59, len(text), "QUERY")),
            (InstructionInput(0, 22, "QUERY"), InstructionInput(31, len(text), "QUERY")),
            (InstructionInput(0, len(text), "QUERY"),),
        ):
            with self.subTest(spans=spans):
                result = prepare_instruction_batch(text, SCOPE, spans, NOW, segmentation_unambiguous=True)
                self.assertEqual(result.status, "clarification_required")
                self.assertIsNone(result.batch)

    def test_cuts_cannot_split_a_title_or_negation(self):
        for left, separator, right in (
            ("Busca la cita «Consulta hoy", "; ", "consulta mañana»"),
            ("Busca la cita «Consulta hoy", " y luego ", "consulta mañana"),
            ("No", " ", "canceles la cita de hoy"),
        ):
            with self.subTest(left=left, separator=separator):
                text = left + separator + right
                instructions = (InstructionInput(0, len(left), "QUERY"),
                                InstructionInput(len(left + separator), len(text), "QUERY"))
                result = prepare_instruction_batch(text, SCOPE, instructions, NOW,
                                                   segmentation_unambiguous=True)
                self.assertEqual(result.status, "clarification_required")
                self.assertIsNone(result.batch)

    def test_review_binds_connector_spans_to_the_current_revision(self):
        review = begin_transcript_review(SCOPE, TWO_QUERIES).review
        review = record_uncertainty_assessment(review, SCOPE, 1, ()).review
        spans = (InstructionInput(0, 22, "QUERY"), InstructionInput(31, 56, "QUERY"))
        outcome = prepare_reviewed_instructions(review, SCOPE, 1, spans, NOW,
                                                segmentation_unambiguous=True)
        self.assertEqual(outcome.status, "prepared")
        self.assertEqual(outcome.prepared.transcript_revision, 1)

        updated = edit_transcript(review, SCOPE, 1, TWO_QUERIES.replace("mañana", "el viernes")).review
        outcome = prepare_reviewed_instructions(updated, SCOPE, 1, spans, NOW,
                                                segmentation_unambiguous=True)
        self.assertEqual(outcome.status, "stale")
        self.assertIsNone(outcome.prepared)

    def test_dialogue_in_a_later_step_does_not_confirm_an_earlier_mutation(self):
        left = "Cancela la cita del viernes"
        separator = " y luego "
        text = left + separator + "confirma"
        requests = (
            RequestInput(InstructionInput(0, len(left), "MUTATION"), "CANCEL_EVENT", {}),
            RequestInput(InstructionInput(len(left + separator), len(text), "DIALOGUE"), "CONFIRM_ACTION", {}),
        )
        result = prepare_request_batch(text, SCOPE, requests, NOW, segmentation_unambiguous=True)
        self.assertEqual(result.status, "prepared")
        self.assertEqual([step.preparation.status for step in result.steps],
                         ["missing_information", "clarification_required"])
