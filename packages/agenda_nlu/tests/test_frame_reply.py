import unittest
from dataclasses import replace
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from agenda_nlu.frame_reply import clarify_start_reply
from agenda_nlu.temporal_context import begin_temporal_context
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.temporal_preparation import CivilDay, LocalEndpoint, TemporalInput

SCOPE = TemporalScope(*(f'00000000-0000-0000-0000-{n:012d}' for n in range(1, 5)))
NOW = datetime(2028, 3, 1, 12, tzinfo=timezone.utc)
DAY = CivilDay(absolute=date(2028, 3, 12))


class FrameReplyTest(unittest.TestCase):
    def setUp(self):
        source = TemporalInput('TIMED', 'America/New_York', NOW,
                               timed_start=LocalEndpoint(DAY, time(2, 30)))
        self.context = begin_temporal_context(SCOPE, source, NOW).context
        self.calls = []

    def predict(self, directory, text):
        self.calls.append(text)
        import re
        match = re.search(r'\d{2}:\d{2}', text)
        return {'status': 'experimental_candidate', 'intent': 'PROVIDE_INFORMATION', 'entity_source': 'crf',
                'entities': [{'label': 'TIME', 'text': match[0], 'start': match.start(), 'end': match.end()}]}

    def call(self, text='La hora es 03:30', **overrides):
        args = dict(scope=SCOPE, revision=1, now=NOW + timedelta(minutes=1), zone='America/New_York',
                    directory=Path('fixture'), predict=self.predict)
        args.update(overrides)
        return clarify_start_reply(text, self.context, **args)

    def test_literal_forms_keep_day_and_advance_revision(self):
        for text in ('La hora es 03:30', 'La hora de inicio es 03:30.', 'Hora de inicio: 03:30',
                     'A las 03:30', 'Que sea a las 03:30'):
            with self.subTest(text=text):
                result = self.call(text)
                self.assertEqual(result.status, 'ready')
                self.assertEqual(result.context.draft.revision, 2)
                self.assertEqual(result.context.draft.source.timed_start, LocalEndpoint(DAY, time(3, 30)))
                self.assertEqual(self.context.draft.source.timed_start, LocalEndpoint(DAY, time(2, 30)))

    def test_revalidates_before_predicting(self):
        for options, expected in (({'revision': 2}, 'stale'),
                                  ({'scope': replace(SCOPE, session_id=SCOPE.dialogue_id)}, 'stale'),
                                  ({'now': NOW + timedelta(minutes=30)}, 'expired'),
                                  ({'zone': 'UTC'}, 'changed')):
            with self.subTest(options=options):
                self.assertEqual(self.call(**options).status, expected)
                self.assertEqual(self.calls, [])

    def test_ambiguous_negated_external_and_invalid_are_never_inferred(self):
        for text in ('La hora es 3', 'No, la hora es 03:30', 'La hora es 03:30 o 04:30',
                     'La hora es 25:00', 'La hora es 03:30; compra boletos'):
            with self.subTest(text=text):
                result = self.call(text)
                self.assertIn(result.status, ('clarification_required', 'unsupported'))
                self.assertIsNone(result.context)
                self.assertEqual(self.calls, [])

    def test_model_disagreement_cannot_change_context(self):
        for answer in ({}, {'status': 'experimental_candidate', 'intent': 'PROVIDE_INFORMATION',
                            'entity_source': 'crf', 'entities': []}):
            result = self.call(predict=lambda *_: answer)
            self.assertEqual(result.status, 'model_mismatch')
            self.assertIsNone(result.context)
        self.assertEqual(self.context.draft.revision, 1)


if __name__ == '__main__':
    unittest.main()
