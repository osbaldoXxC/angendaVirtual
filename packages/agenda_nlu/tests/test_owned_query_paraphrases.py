from unittest import TestCase

from agenda_nlu.integral_turn import ROOT, interpret, predictors


class OwnedQueryParaphrases(TestCase):
    def test_real_model_owned_queries_and_independent_batches(self):
        try:
            models = predictors(ROOT / 'ml/artifacts')
        except (FileNotFoundError, ImportError) as exc:
            self.skipTest(f'Local INT8 fixture not provisioned: {exc}')
        queries = ['¿Qué traigo agendado para mañana?', 'Por favor, muéstrame mi agenda de hoy',
                   'Enséñame mi agenda de hoy', 'dime qué citas tengo mañana',
                   'qué tengo hoy', 'consulta mis citas mañana', 'muéstrame mi agenda hoy']
        for text, day in zip(queries, ['mañana', 'hoy', 'hoy', 'mañana', 'hoy', 'mañana', 'hoy']):
            assert interpret(text, models) == {'status': 'candidate', 'candidate': {'intent': 'QUERY_EVENTS', 'dateText': day}}
        for count in range(2, 6):
            text = ' y después '.join(queries[2:2+count])
            result = interpret(text, models)
            assert result['status'] == 'multiple'
            assert len(result['steps']) == count
            for step, expected in zip(result['steps'], queries[2:2+count]):
                assert text[step['start']:step['end']] == expected
                assert step['result']['status'] == 'candidate'
        assert interpret(' y después '.join([queries[2]] * 6), models)['status'] == 'split_required'
        assert interpret('¿Qué traigo agendado el 2028-02-30?', models)['status'] == 'clarification_required'
        assert interpret('¿Qué traigo agendado el lunes?', models)['status'] == 'clarification_required'
        assert interpret('¿Qué traigo en la agenda de otra persona mañana?', models)['status'] != 'candidate'
