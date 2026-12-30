import unittest
from datetime import date
from agenda_nlu.request_preparation import prepare_request
from agenda_nlu.temporal_preparation import TemporalPreparation


class RequestPreparationTest(unittest.TestCase):
    def test_missing_and_clarification_questions(self):
        result = prepare_request('CREATE_EVENT', {})
        self.assertIn('¿Cuál es el título de la cita?', result.questions)
        self.assertEqual(prepare_request('CANCEL_EVENT', {}, ambiguous=True).status, 'clarification_required')
        self.assertIn('ocurrencia', prepare_request('UPDATE_EVENT', {'EVENT_REFERENCE':'cita', 'CHANGE':'hora'}, recurring_target=True).questions[0])
        self.assertEqual(prepare_request('CONFIRM_ACTION', {}).status, 'clarification_required')

    def test_confirmation_and_all_day(self):
        fields = {'EVENT_TITLE':'x', 'DATE':'lunes', 'REASON':'x', 'LOCATION':'x',
                  'EVENT_TYPE':'ALL_DAY', 'MODALITY':'VIRTUAL'}
        self.assertEqual(prepare_request('CREATE_EVENT', fields).status, 'missing_information')
        fields['END_DATE'] = 'lunes'
        self.assertEqual(prepare_request('CREATE_EVENT', fields).status, 'temporal_resolution_required')
        temporal = TemporalPreparation('ready', kind='ALL_DAY', civil_start=date(2027, 1, 4), civil_end=date(2027, 1, 5))
        self.assertEqual(prepare_request('CREATE_EVENT', fields, temporal=temporal).status, 'confirmation_required')
        self.assertEqual(prepare_request('QUERY_EVENTS', {}).status, 'ready')
        self.assertEqual(prepare_request('CONFIRM_ACTION', {}, active_dialogue=True).status, 'ready')


if __name__ == '__main__':
    unittest.main()
