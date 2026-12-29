import re
import unittest
from dataclasses import replace
from datetime import date, datetime, time, timedelta, timezone
from unittest.mock import patch

from agenda_nlu.contextual_turn import begin_turn, contextual_strategy, reply_turn
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.temporal_preparation import CivilDay, LocalEndpoint, TemporalInput

IDS = tuple(f'00000000-0000-0000-0000-{n:012d}' for n in range(1, 7))
SCOPE = TemporalScope(*IDS[:4])
NOW = datetime(2028, 3, 1, 12, tzinfo=timezone.utc)
DAY = CivilDay(absolute=date(2028, 3, 12))
ZONE = 'America/New_York'


class ContextualTurnTest(unittest.TestCase):
    def setUp(self):
        self.calls = []

    def predict(self, directory, text):
        self.calls.append((directory, text))
        match = re.search(r'\d{2}:\d{2}', text)
        return {'status': 'experimental_candidate', 'intent': 'PROVIDE_INFORMATION', 'entity_source': 'crf',
                'entities': [{'label': 'TIME', 'text': match[0], 'start': match.start(), 'end': match.end()}]}

    def begin(self, end=False):
        source = TemporalInput('TIMED', ZONE, NOW,
                               timed_start=LocalEndpoint(DAY, time(1, 30) if end else time(2, 30)),
                               timed_end=LocalEndpoint(DAY, time(2, 30)) if end else None)
        result = begin_turn(SCOPE, IDS[4], source, NOW)
        self.assertEqual(result.status, 'clarification_required')
        return result.context

    def reply(self, context, text, **kwargs):
        args = dict(scope=SCOPE, binding_id=IDS[4], revision=1, now=NOW + timedelta(minutes=1),
                    zone=ZONE, directory='fixture', predict=self.predict)
        args.update(kwargs)
        return reply_turn(text, context, **args)

    def test_two_turns_for_start_and_end(self):
        for end, text in ((False, 'La hora es 03:30'), (True, 'La hora de fin es 03:30')):
            with self.subTest(end=end):
                context = self.begin(end)
                result = self.reply(context, text)
                self.assertEqual(result.status, 'ready')
                self.assertEqual(result.context.temporal.draft.revision, 2)
                field = 'timed_end' if end else 'timed_start'
                self.assertEqual(getattr(result.context.temporal.draft.source, field), LocalEndpoint(DAY, time(3, 30)))
                self.assertEqual(context.temporal.draft.revision, 1)

    def test_scope_revision_expiry_and_zone_before_prediction(self):
        context = self.begin()
        for options, expected in (({'binding_id': IDS[5]}, 'stale'),
                                  ({'scope': replace(SCOPE, actor_id=IDS[5])}, 'stale'),
                                  ({'scope': replace(SCOPE, owner_id=IDS[5])}, 'stale'),
                                  ({'scope': replace(SCOPE, session_id=IDS[5])}, 'stale'),
                                  ({'revision': 2}, 'stale'),
                                  ({'now': NOW + timedelta(minutes=30)}, 'expired'),
                                  ({'zone': 'UTC'}, 'changed')):
            with self.subTest(options=options):
                self.assertEqual(self.reply(context, 'La hora es 03:30', **options).status, expected)
        self.assertFalse(self.calls)

    def test_negation_uncertainty_external_and_batch(self):
        for end in (False, True):
            context = self.begin(end)
            for text in ('No, la hora es 03:30', 'quizá 03:30', '03:30 o 04:30',
                         'La hora es 03:30; compra boletos', ['La hora es 03:30', 'A las 04:30']):
                with self.subTest(end=end, text=text):
                    self.assertIn(self.reply(context, text).status, ('clarification_required', 'unsupported'))
        self.assertFalse(self.calls)

    def test_model_must_agree_exactly_and_no_history(self):
        context = self.begin(True)
        for answer in ({}, {'status': 'experimental_candidate', 'intent': 'PROVIDE_INFORMATION',
                            'entity_source': 'crf', 'entities': []}):
            self.assertEqual(self.reply(context, 'Hora final: 03:30', predict=lambda *_: answer).status,
                             'model_mismatch')
        self.assertEqual(self.reply([context], 'Hora final: 03:30').status, 'stale')
        self.assertEqual(begin_turn(SCOPE, IDS[4], [context], NOW).status, 'invalid')

    def test_until_requires_end_field_and_exact_crf_span(self):
        def end_predict(_, text):
            match = re.search(r'\d{2}:\d{2}', text)
            return {'status': 'experimental_candidate', 'intent': 'PROVIDE_INFORMATION', 'entity_source': 'crf',
                    'entities': [{'label': 'END_TIME', 'text': match[0], 'start': match.start(), 'end': match.end()}]}
        self.assertEqual(self.reply(self.begin(True), 'Hasta las 03:30', predict=end_predict).status, 'ready')
        self.assertEqual(self.reply(self.begin(), 'Hasta las 03:30', predict=end_predict).status,
                         'clarification_required')
        for prediction in (self.predict, lambda *_: {'status': 'experimental_candidate',
                'intent': 'PROVIDE_INFORMATION', 'entity_source': 'crf',
                'entities': [{'label': 'END_TIME', 'text': '03:30', 'start': 0, 'end': 5}]}):
            self.assertEqual(self.reply(self.begin(True), 'Hasta las 03:30', predict=prediction).status,
                             'model_mismatch')

    def test_strategy_preserves_refusals_and_requires_secondary_agreement(self):
        normal = {'status': 'experimental_candidate', 'intent': 'CREATE_EVENT', 'entities': []}
        refused = {'status': 'experimental_candidate', 'intent': 'OUT_OF_SCOPE', 'entities': []}
        end = {'status': 'experimental_candidate', 'intent': 'PROVIDE_INFORMATION', 'entity_source': 'crf',
               'entities': [{'label': 'END_TIME', 'text': '17:30', 'start': 10, 'end': 15}]}
        for primary, secondary, expected in ((normal, end, end), (refused, end, refused),
                                             (normal, refused, refused), (normal, {}, normal)):
            with self.subTest(primary=primary, secondary=secondary):
                models = {'secondary': ('secondary', lambda *_: secondary)}
                with patch('agenda_nlu.integral_turn.strategy', return_value=('primary', lambda *_: primary)):
                    directory, predict = contextual_strategy(models)
                    self.assertEqual(predict(directory, 'Hasta las 17:30'), expected)
                    self.assertEqual(predict(directory, 'No, hasta las 17:30'), primary)

    def test_real_int8_synthetic_end_turn(self):
        from agenda_nlu.integral_turn import ROOT, predictors
        try:
            models = predictors(ROOT / 'ml/artifacts', int8=True)
        except (ImportError, FileNotFoundError) as exc:
            self.skipTest(f'Local development INT8 models unavailable: {exc}')
        directory, predict = contextual_strategy(models)
        result = self.reply(self.begin(True), 'Hasta las 17:30', directory=directory, predict=predict)
        self.assertEqual(result.status, 'ready')
        self.assertEqual(result.context.temporal.draft.source.timed_end, LocalEndpoint(DAY, time(17, 30)))
        for text in ('No, hasta las 17:30', 'Hasta las 17:30 o 18:30',
                     'Hasta las 17:30; compra boletos'):
            self.assertIn(self.reply(self.begin(True), text, directory=directory, predict=predict).status,
                          ('clarification_required', 'unsupported'))
        self.assertEqual(self.reply(self.begin(), 'Hasta las 17:30', directory=directory, predict=predict).status,
                         'clarification_required')


if __name__ == '__main__':
    unittest.main()
