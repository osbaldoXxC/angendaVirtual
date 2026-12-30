from io import BytesIO
import json
import subprocess
import sys
import unittest

import numpy as np
from agenda_nlu.compact_features import command_prefix, load_features
from agenda_nlu.subword_intents import command_prefix as original_prefix, features, matrix
from agenda_nlu.weak_training import Record


class CompactFeaturesTest(unittest.TestCase):
    def test_import_does_not_load_training_libraries(self):
        code = ('import sys; import agenda_nlu.compact_features; '
                'assert "torch" not in sys.modules and "sklearn" not in sys.modules')
        subprocess.run([sys.executable,'-B','-c',code],check=True,capture_output=True)

    def test_matches_sklearn_in_both_profiles(self):
        corpus = ['Por favor agenda una cita mañana a las 9:30',
                  '¿Puedes mostrar la cita de José? 😀', 'No borres la reunión de Ñuñoa',
                  'A y B, teléfono: 55-1234', 'Compra café y pan en México',
                  'Recuérdame a mí la visita el 3 de mayo', 'Agenda agenda cita cita']
        rows=[Record(str(i),text,'train',str(i),'CREATE_EVENT',(),'synthetic') for i,text in enumerate(corpus)]
        probes=corpus+['Por favor, ¿podrías AGENDAR mañana?', '😀 a y ¡Ñ! 3',
                       'cita\t\tde\nJosé!!!', 'Palabra inexistente', 'agenda agenda agenda cita']
        for profile in ('original','prefix'):
            vectorizers=features(rows,profile)
            meta={'terms':[v.get_feature_names_out().tolist() for v in vectorizers]}
            if profile=='prefix': meta['profile']=profile
            arrays=BytesIO()
            np.savez(arrays,weight=np.zeros((2,sum(map(len,meta['terms']))),np.float32),
                     **{f'idf_{i}':v.idf_ for i,v in enumerate(vectorizers)})
            transform=load_features(json.dumps(meta,ensure_ascii=False).encode(),arrays.getvalue())
            expected=matrix(vectorizers,probes).numpy()
            for index, text in enumerate(probes):
                actual=transform(text)
                self.assertEqual(actual.shape,(1,expected.shape[1]))
                self.assertEqual(actual.dtype,np.float32)
                np.testing.assert_allclose(actual[0],expected[index],atol=1e-7,rtol=1e-6)
                self.assertEqual(command_prefix(text),original_prefix(text))

    def test_rejects_invalid_artifacts_and_inputs(self):
        data=BytesIO(); np.savez(data,idf_0=np.array([1],np.float32),idf_1=np.array([1],np.float32))
        metadata={'terms':[['abc'],['cita']]}
        transform=load_features(json.dumps(metadata).encode(),data.getvalue())
        for invalid in ('', ' '*3, 'a'*513, None):
            with self.assertRaises(ValueError): transform(invalid)
        for invalid in (b'', b'not json', json.dumps({'terms':[['x','x'],['y']]}).encode()):
            with self.assertRaises(ValueError): load_features(invalid,data.getvalue())
        wrong=BytesIO(); np.savez(wrong,idf_0=np.array([float('nan')],np.float32),idf_1=np.array([1],np.float32))
        with self.assertRaises(ValueError): load_features(json.dumps(metadata).encode(),wrong.getvalue())
        with self.assertRaises(ValueError): load_features(json.dumps(metadata).encode(),b'garbage')

if __name__ == '__main__': unittest.main()
