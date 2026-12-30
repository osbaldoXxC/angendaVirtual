import unittest
from dataclasses import replace
from datetime import date, datetime, time, timedelta, timezone

from agenda_nlu.experimental_cli import _segments
from agenda_nlu.frame_reply import clarify_start_reply
from agenda_nlu.temporal_context import begin_temporal_context
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.temporal_preparation import CivilDay, LocalEndpoint, TemporalInput
from agenda_nlu.text_turn import _interpret


class ColloquialTurnsTest(unittest.TestCase):
    def setUp(self):
        self.scope = TemporalScope(*(f'00000000-0000-0000-0000-{n:012d}' for n in range(1, 5)))
        self.now = datetime(2028, 3, 1, 12, tzinfo=timezone.utc)
        self.day = CivilDay(absolute=date(2028, 3, 12))
        source = TemporalInput('TIMED', 'America/New_York', self.now,
                               timed_start=LocalEndpoint(self.day, time(2, 30)))
        self.context = begin_temporal_context(self.scope, source, self.now).context
        self.calls = []

    def predict(self, _, text):
        import re
        self.calls.append(text)
        clock = re.search(r'\d{2}:\d{2}', text)
        return {'status': 'experimental_candidate', 'intent': 'PROVIDE_INFORMATION', 'entity_source': 'crf',
                'entities': [{'label': 'TIME', 'text': clock.group(), 'start': clock.start(), 'end': clock.end()}]}

    def reply(self, text, **overrides):
        args = dict(scope=self.scope, revision=1, now=self.now + timedelta(minutes=1),
                    zone='America/New_York', directory=None, predict=self.predict)
        args.update(overrides)
        return clarify_start_reply(text, self.context, **args)

    def test_exact_colloquial_replies_and_original_context(self):
        for text, expected in (('Mejor a las 17:40', time(17, 40)),
                               ('A las 11:50, porfa', time(11, 50)),
                               ('Que sea a las 12:05, por favor', time(12, 5))):
            with self.subTest(text=text):
                result = self.reply(text)
                self.assertEqual(result.status, 'ready')
                self.assertEqual(result.context.draft.source.timed_start, LocalEndpoint(self.day, expected))
                self.assertEqual(result.context.draft.revision, 2)
                self.assertEqual(self.context.draft.revision, 1)

    def test_ambiguity_negation_and_stale_context_never_inferred(self):
        for text in ('No, mejor a las 17:40', 'Más o menos a las 17:40',
                     'A las 11:50 o 12:05, porfa', 'A las 24:00, porfa'):
            with self.subTest(text=text):
                self.assertEqual(self.reply(text).status, 'clarification_required')
                self.assertEqual(self.calls, [])
        self.assertEqual(self.reply('Mejor a las 17:40', revision=2).status, 'stale')
        self.assertEqual(self.reply('Mejor a las 17:40', scope=replace(
            self.scope, session_id=self.scope.dialogue_id)).status, 'stale')
        self.assertEqual(self.calls, [])
        self.assertEqual(self.reply('Mejor a las 17:40', predict=lambda *_: {}).status, 'model_mismatch')

    def test_connectors_and_quotes_keep_offsets(self):
        for connector in ('y luego', 'y después', 'y también'):
            text = f'Consulta mis citas hoy {connector} consulta mis citas mañana'
            spans = _segments(text)
            self.assertEqual([text[a:b] for a, b in spans],
                             ['Consulta mis citas hoy', 'consulta mis citas mañana'])
        for quote in ('"', '«', '“'):
            end = {'"': '"', '«': '»', '“': '”'}[quote]
            text = f'Busca {quote}pan y luego consulta té{end} y también consulta mis citas hoy'
            self.assertEqual([text[a:b] for a, b in _segments(text)],
                             [f'Busca {quote}pan y luego consulta té{end}', 'consulta mis citas hoy'])
        text = 'Consulta mis citas hoy y luego las de mañana'
        self.assertEqual(_segments(text), [(0, len(text))])

    def test_turn_limit_dependencies_and_external_are_safe(self):
        def predictor(_, text):
            return {'status': 'experimental_candidate', 'intent': 'QUERY_EVENTS', 'entities': []}
        query = 'Consulta mis citas hoy'
        for size, expected in ((5, 'multiple'), (6, 'split_required')):
            result = _interpret(' y luego '.join([query] * size), None, predictor)
            self.assertEqual(result['status'], expected)
            if size == 5:
                self.assertEqual(len(result['steps']), 5)
        self.assertEqual(_interpret(query + ' y después cancela esa cita', None, predictor)['status'],
                         'clarification_required')
        self.assertEqual(_interpret(query + ' y también compra boletos', None, predictor)['status'],
                         'unsupported')


if __name__ == '__main__':
    unittest.main()
