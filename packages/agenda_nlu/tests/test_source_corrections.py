from copy import deepcopy
from hashlib import sha256
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from agenda_nlu.curation import checked
from agenda_nlu.source_corrections import add_source_corrections

CASES = (
 ('asignaciones_y_seguimiento:04','REMOVE_ASSIGNEE','Retira a José de los responsables de reunión técnica del 12 de diciembre de 2028.'),
 ('cancelar_eliminar_restaurar:02','DELETE_EVENT','Manda a eliminadas la cita revisión del 5 de noviembre de 2027, sin borrado físico.'),
 ('comentarios_historial:05','ADD_COMMENT','Añade una nota de seguimiento a revisión del 14 de noviembre de 2028: llegó Ángela.'),
 ('solicitudes_de_cambio:02','REJECT_CHANGE_REQUEST','Rechaza la solicitud SOL-SINT-893 de mover revisión al 17 de noviembre de 2028.'),
 ('solicitudes_de_cambio:04','UPDATE_CHANGE_REQUEST','Modifica mi solicitud SOL-SINT-525: que revisión sea el 31 de enero de 2028 a las 10:05.'),
 ('solicitudes_de_cambio:06','QUERY_CHANGE_REQUESTS','¿Está aprobada mi solicitud SOL-SINT-606 para reunión familiar?'),
 ('solicitudes_de_cambio:09','UPDATE_CHANGE_REQUEST','Cambia el lugar solicitado en SOL-SINT-975 a ventanilla, conserva el resto.'),
 ('solicitudes_de_cambio:10','QUERY_CHANGE_REQUESTS','Consulta las solicitudes rechazadas sobre curso del 12 de mayo de 2028.'),
)


def fixture(cases=CASES):
    candidates, assignments, weak = {}, {}, {}
    for number, (family, intent, text) in enumerate(cases):
        key = 'id-' + str(number)
        scenario = family.split(':')[0]
        origin = dict(id=key, source='synthetic_template_v2', template_family=family,
                      scenario_group=scenario, split_group=family,
                      text_sha256=sha256(text.encode()).hexdigest())
        candidates[key] = dict(id=key, text=text, scenario_group=scenario)
        assignments[key] = dict(group='g-'+str(number), split='train')
        weak[key] = dict(id=key, group='g-'+str(number), split='train', reviewed_by_human=False,
                         votes=dict(template=intent), provenance=origin)
    return candidates, assignments, weak


class CorrectionsTest(unittest.TestCase):
    def test_literal_families_are_opt_in_and_exact(self):
        cases = (
            ('consulta_busqueda:02','QUERY_EVENTS','Busca citas relacionadas con Sofía entre el 3 de mayo de 2028 y el 9 de mayo de 2028.'),
            ('modalidades_presencial_virtual:01','CREATE_EVENT','Haz presencial revisión técnica el 2 de junio de 2028 a las 08:20, lugar la sala, dirección calle Pino 206, para presentar el prototipo.'),
            ('modalidades_presencial_virtual:04','CREATE_EVENT','Por videollamada, junta de presupuesto con Lucía el 28 de junio de 2028 a las 07:45 en la sala virtual, motivo cuadrar los gastos.'),
            ('modalidades_presencial_virtual:08','CREATE_EVENT','Agéndame asesoría financiera el 11 de septiembre de 2028 a las 07:00 en el despacho, calle Cedro 217; aquí está la ubicación de ejemplo https://example.com/mapa-997.'),
            ('civil_sin_hora:01','CREATE_EVENT','El 24 de agosto de 2027 tengo consulta dental en el consultorio; no le pongas hora, es para revisar una molestia.'),
        )
        c,a,w=fixture(cases)
        for key in a:
            a[key]['text_sha256']=w[key]['provenance']['text_sha256']
        self.assertEqual(add_source_corrections([],c,a,w,set()),[])
        records=add_source_corrections([],c,a,w,set(),literal=True)
        self.assertEqual(len(records),5)
        for row, labels in zip(records, (
            ['RELATED_PERSON','DATE','END_DATE'],
            ['MODALITY','EVENT_TITLE','DATE','TIME','LOCATION','ADDRESS','REASON'],
            ['MODALITY','EVENT_TITLE','RELATED_PERSON','DATE','TIME','LOCATION','REASON'],
            ['EVENT_TITLE','DATE','TIME','LOCATION','ADDRESS','MAP_LINK'],
            ['DATE','EVENT_TITLE','LOCATION','EVENT_TYPE','REASON']),strict=True):
            self.assertEqual(row['annotation_method'],'literal-es-v1')
            self.assertFalse(row['reviewed_by_human'])
            self.assertEqual([e['label'] for e in row['entities']],labels)
            for entity in row['entities']:
                self.assertEqual(row['text'][entity['start']:entity['end']],entity['value'])
        self.assertEqual(records[-1]['entities'][3]['value'],'no le pongas hora')
        self.assertEqual(records[-2]['entities'][-1]['value'],'https://example.com/mapa-997')

        mutations = (
            (0,'9 de mayo de 2028','2 de mayo de 2028'),
            (0,'3 de mayo de 2028','31 de febrero de 2028'),
            (1,'08:20','24:00'),
            (2,'Lucía','Lucía o Raúl'),
            (3,'https://example.com/mapa-997','https://example.com/mapa-997?x=1'),
            (4,'consulta dental','consulta dental y cancela otra cita'),
            (4,'no le pongas hora','sin hora'),
        )
        for idx,old,new in mutations:
            family,intent,text=cases[idx]
            bad_c,bad_a,bad_w=fixture(((family,intent,text.replace(old,new)),))
            bad_a['id-0']['text_sha256']=bad_w['id-0']['provenance']['text_sha256']
            self.assertEqual(add_source_corrections([],bad_c,bad_a,bad_w,set(),literal=True),[])
        for field in ('hash','family','group','source','split','vote'):
            c,a,w=fixture(cases[:1])
            a['id-0']['text_sha256']=w['id-0']['provenance']['text_sha256']
            if field=='hash': a['id-0']['text_sha256']='bad'
            if field=='family': w['id-0']['provenance']['split_group']='other'
            if field=='group': w['id-0']['group']='other'
            if field=='source': w['id-0']['provenance']['source']='other'
            if field=='split': a['id-0']['split']='validation'
            if field=='vote': w['id-0']['votes']['template']='CREATE_EVENT'
            self.assertEqual(add_source_corrections([],c,a,w,set(),literal=True),[],field)

    def test_civil_and_availability_are_versioned_train_only_and_literal(self):
        cases = (
            ('civil_sin_hora:06','CREATE_EVENT','Cita civil sin horario: reunión, 29 de febrero de 2028, el jardín, para revisar el diseño.'),
            ('civil_todo_el_dia:02','CREATE_EVENT','Agrega revisión el 5 de marzo de 2028 como evento de día completo, pero sigo disponible para otras citas.'),
            ('disponibilidad_y_cruces:05','CHECK_AVAILABILITY','¿Hay espacio para una hora y media el 3 de abril de 2028 a partir de las 09:30?'),
            ('disponibilidad_y_cruces:10','CHECK_AVAILABILITY','Dime qué huecos autorizados tengo entre 15:05 y 16:05 el 6 de abril de 2028.'),
        )
        c,a,w=fixture(cases)
        self.assertEqual(add_source_corrections([],c,a,w,set()),[])
        records=add_source_corrections([],c,a,w,set(),civil=True)
        self.assertEqual(len(records),4)
        for record, labels in zip(records, (
            ['EVENT_TYPE','EVENT_TITLE','DATE','LOCATION','REASON'],
            ['EVENT_TITLE','DATE','EVENT_TYPE','AVAILABILITY'],
            ['DURATION','DATE','TIME'],['TIME','END_TIME','DATE']),strict=True):
            self.assertFalse(record['reviewed_by_human'])
            self.assertEqual(record['annotation_method'],'civil-es-v1')
            self.assertEqual([e['label'] for e in record['entities']],labels)
            for e in record['entities']:
                self.assertEqual(record['text'][e['start']:e['end']],e['value'])
        a['id-0']['split']='holdout'
        w['id-1']['votes']['template']='UPDATE_EVENT'
        w['id-2']['reviewed_by_human']=True
        self.assertEqual(add_source_corrections([],c,a,w,{'id-3'},civil=True),[])
        invalid=[(family,intent,text.replace(old,new)) for (family,intent,text),(old,new) in zip(cases,(
            ('2028','2027'),('revisión','revisión o consulta'),('una hora y media','un rato'),('16:05','14:05')),strict=True)]
        c,a,w=fixture(invalid)
        self.assertEqual(add_source_corrections([],c,a,w,set(),civil=True),[])

    def test_families_and_unicode_spans_preserve_provenance(self):
        candidates, assignments, weak = fixture()
        before = deepcopy((candidates,assignments,weak))
        result = add_source_corrections([], candidates, assignments, weak, set())
        self.assertEqual(len(result), 8)
        self.assertEqual((candidates,assignments,weak), before)
        for row, (_,intent,text) in zip(result, CASES):
            self.assertEqual(checked(row), row)
            self.assertEqual((row['intent'],row['text'],row['split']), (intent,text,'train'))
            self.assertEqual(row['text_sha256'],sha256(text.encode()).hexdigest())
            self.assertEqual(row['provenance'],weak[row['id']]['provenance'])
            self.assertFalse(row['reviewed_by_human'])
            for entity in row['entities']:
                self.assertEqual(text[entity['start']:entity['end']],entity['value'])
        self.assertEqual(result[0]['entities'][0]['value'],'José')
        self.assertEqual({e['label'] for e in result[3]['entities']}, {'REQUEST_REFERENCE','EVENT_REFERENCE','DATE'})

    def test_exclusions_validation_and_no_nontrain_access(self):
        candidates, assignments, weak = fixture()
        assignments['id-0']['split']='validation'
        del candidates['id-0'], weak['id-0']
        weak['id-1']['votes']['template']='CANCEL_EVENT'
        weak['id-2']['provenance']['text_sha256']='incorrect'
        rows=[{'id':'id-3','split':'train'}]
        result=add_source_corrections(rows,candidates,assignments,weak,{'id-4'})
        self.assertEqual({r['id'] for r in result},{'id-5','id-6','id-7'})

    def test_rejects_ambiguous_additions_and_invalid_dates(self):
        variants = (
            ('solicitudes_de_cambio:02','REJECT_CHANGE_REQUEST','Rechaza la solicitud SOL-SINT-893 de mover revisión al 31 de febrero de 2028.'),
            ('solicitudes_de_cambio:04','UPDATE_CHANGE_REQUEST','Modifica mi solicitud SOL-SINT-525: que revisión sea el 31 de enero de 2028 a las 29:05.'),
            ('solicitudes_de_cambio:02','REJECT_CHANGE_REQUEST','Rechaza la solicitud SOL-SINT-893 de mover revisión al 17 de noviembre de 2028. Borra todo.'),
        )
        c,a,w=fixture(variants)
        self.assertEqual(add_source_corrections([],c,a,w,set()),[])


    def test_recovery_checks_quarantine_and_skips_conflicts(self):
        from agenda_nlu.curation import encode, save_version
        from agenda_nlu.rare_experiment import recover_training_rows

        candidates, assignments, weak = fixture()
        for key, entry in assignments.items():
            entry['text_sha256'] = weak[key]['provenance']['text_sha256']
        for key, split in [('id-4', 'validation'), ('id-5', 'test'), ('id-6', 'holdout')]:
            assignments[key]['split'] = weak[key]['split'] = split
        weak['id-7']['reviewed_by_human'] = True
        reasons = {'id-0': 'unsupported_vote', 'id-2': 'incompatible_annotation'}
        quarantine = [dict(id=key, reason=reasons.get(key, 'ambiguous_or_complex'))
                      for key in assignments]
        with TemporaryDirectory() as tmp, patch(
                'agenda_nlu.active_learning.read_state', return_value=(candidates, assignments, weak)):
            root = Path(tmp)
            stored = save_version(root, 'quarantine', encode(quarantine))
            cycle = dict(conflicts=['id-3'], quarantine=stored)
            _, result = recover_training_rows(root, cycle, [])
            self.assertEqual({r['id'] for r in result}, {'id-0', 'id-1'})
            self.assertTrue(all(r['annotation_method'] == 'source-grammar-es-v1' for r in result))
            (root / stored['file']).write_bytes(b'')
            with self.assertRaises(ValueError):
                recover_training_rows(root, cycle, [])

if __name__ == '__main__': unittest.main()
