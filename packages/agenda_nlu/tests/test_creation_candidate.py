import unittest
from agenda_nlu.auto_pipeline import current_model,local_directory
from agenda_nlu.creation_candidate import creation_candidate

TEXT='Crea una cita titulada "Revisión" el 2028-05-20 a las 14:30, motivo: informe, lugar: oficina, modalidad: presencial, dirección: calle Pino 12'
MODEL=local_directory()/'weak'

def infer(intent='CREATE_EVENT'):
    return lambda path,text: {'status':'experimental_candidate','intent':intent}


class CreationCandidateTest(unittest.TestCase):
    def test_unquoted_creation_preserves_roles_in_either_order(self):
        for prefix,title in (
            ("Agenda reunión de ventas mañana","reunión de ventas"),
            ("Programa control mensual para el 20 de mayo de 2028","control mensual"),
            ("Agéndame una cita de seguimiento mañana","una cita de seguimiento"),
            ("Por favor programa reunión de equipo mañana","reunión de equipo"),
            ("Reserva charla de equipo hoy","charla de equipo"),
        ):
            for tail in ("para revisar las cuentas en oficina","en oficina para revisar las cuentas"):
                text = f"{prefix} a las tres de la tarde {tail}"
                with self.subTest(text=text):
                    partial = creation_candidate(text,MODEL,infer=infer())
                    self.assertIsNone(partial.candidate)
                    self.assertEqual(partial.questions,("¿La cita es presencial, virtual o telefónica?",))
                    text += " modalidad virtual"
                    result = creation_candidate(text,MODEL,infer=infer())
                    self.assertEqual(result.status,"candidate")
                    self.assertEqual(set(result.candidate),{"intent","entities"})
                    spans = result.candidate["entities"]
                    self.assertTrue(all(text[e["start"]:e["end"]]==e["value"] for e in spans))
                    values = {e["label"]:e["value"] for e in spans}
                    self.assertEqual((values["EVENT_TITLE"],values["LOCATION"],values["REASON"]),
                                     (title,"oficina","revisar las cuentas"))

    def test_ambiguous_unquoted_title_or_second_instruction_cannot_form_a_draft(self):
        text = "Agenda visita mañana a las 14:30 en oficina para revisar las cuentas modalidad virtual"
        for fragment in ("una cita","un evento","visita con Ana","visita sin permiso","visita cada lunes",
                         "visita privada","visita asigna a Luis","visita a las cuatro","visita o llamada"):
            with self.subTest(fragment=fragment):
                self.assertIsNone(creation_candidate(text.replace("visita",fragment),MODEL,infer=infer()).candidate)
        for fragment in ("las tres","la una","las 15","las cuentas borra otra cita","las cuentas desde la una"):
            with self.subTest(fragment=fragment):
                self.assertIsNone(creation_candidate(text.replace("las cuentas",fragment),MODEL,infer=infer()).candidate)
        invalid = text.replace("mañana","el 31 de abril de 2028").split(" modalidad")[0]
        self.assertIn("fecha",creation_candidate(invalid,MODEL,infer=infer()).questions[0])

    def test_explicit_spanish_date_keeps_unicode_literal_offsets(self):
        text=TEXT.replace('Revisión','📅 Revisión').replace('2028-05-20','29 de febrero de 2028')
        result=creation_candidate(text,MODEL,infer=infer())
        self.assertEqual(result.status,'candidate')
        date=next(e for e in result.candidate['entities'] if e['label']=='DATE')
        self.assertEqual(date['value'],'29 de febrero de 2028')
        self.assertEqual(text[date['start']:date['end']],date['value'])
        for value in ('29 de febrero de 2029','31 de abril de 2028','3 de mayo','mañana'):
            self.assertNotEqual(creation_candidate(text.replace(date['value'],value),MODEL,infer=infer()).status,'candidate')
        self.assertNotEqual(creation_candidate(text,MODEL,infer=infer('QUERY_EVENTS')).status,'candidate')

    def test_relative_days_are_literal_and_unresolved(self):
        for day in ("hoy", "mañana", "pasado mañana", "PASADO  MAÑANA"):
            text=TEXT.replace("Revisión","📅 Revisión").replace("el 2028-05-20", day)
            result=creation_candidate(text,MODEL,infer=infer())
            self.assertEqual(result.status,"candidate")
            entity=next(e for e in result.candidate["entities"] if e["label"]=="DATE")
            self.assertEqual(entity["value"],day)
            self.assertEqual(text[entity["start"]:entity["end"]],day)
        for invalid in ("ayer", "el mañana", "hoy o mañana", "mañana 2028-05-20"):
            result=creation_candidate(TEXT.replace("el 2028-05-20",invalid),MODEL,infer=infer())
            self.assertIsNone(result.candidate)

    def test_literal_spans_and_virtual(self):
        for text,mode in ((TEXT,'presencial'),(TEXT.replace('"Revisión"','«Revisión»').replace('modalidad: presencial, dirección: calle Pino 12','modalidad: virtual'),'virtual')):
            result=creation_candidate(text,MODEL,infer=infer())
            self.assertEqual(result.status,'candidate')
            self.assertEqual(set(result.candidate),{'intent','entities'})
            entities=result.candidate['entities']; values={e['label']:e['value'] for e in entities}
            self.assertEqual((values['DATE'],values['TIME'],values['MODALITY']),('2028-05-20','14:30',mode))
            self.assertTrue(all(text[e['start']:e['end']]==e['value'] for e in entities))
            self.assertEqual('ADDRESS' in values,mode=='presencial')

    def test_missing_conflict_negation_and_ood(self):
        self.assertEqual(creation_candidate(TEXT.replace(', dirección: calle Pino 12',''),MODEL,infer=infer()).status,'missing_information')
        self.assertEqual(creation_candidate(TEXT.replace('2028-05-20','2028-02-30'),MODEL,infer=infer()).status,'clarification_required')
        self.assertEqual(creation_candidate('No '+TEXT,MODEL,infer=infer()).status,'clarification_required')
        self.assertEqual(creation_candidate(TEXT+' y compra boletos',MODEL,infer=infer()).status,'unsupported')
        self.assertEqual(creation_candidate(TEXT,MODEL,infer=infer('QUERY_EVENTS')).status,'clarification_required')
        self.assertEqual(creation_candidate(TEXT+'; crea otra cita',MODEL,infer=infer()).status,'clarification_required')

    def test_optional_end_and_default_mode(self):
        text = "Agenda «Revisión» el 2028-05-20 de 14:30 a 15:30, para revisar facturas, en oficina, modalidad: virtual"
        result = creation_candidate(text,MODEL,infer=infer())
        self.assertEqual(result.status,"candidate")
        fields = {e["label"]:e["value"] for e in result.candidate["entities"]}
        self.assertEqual(fields["END_TIME"],"15:30")
        self.assertEqual(fields["REASON"],"revisar facturas")
        for bad in ("13:30","14:30","25:30"):
            self.assertEqual(creation_candidate(text.replace("15:30",bad),MODEL,infer=infer()).status,"clarification_required")
        implicit = TEXT.replace(", modalidad: presencial","")
        result = creation_candidate(implicit,MODEL,infer=infer())
        self.assertEqual(result.status,"candidate")
        self.assertNotIn("MODALITY",{e["label"] for e in result.candidate["entities"]})
        self.assertEqual(creation_candidate(implicit.split(", dirección")[0],MODEL,infer=infer()).status,"missing_information")
        self.assertIsNone(creation_candidate(TEXT+", otra cosa",MODEL,infer=infer()).candidate)

    def test_ambiguous_clocks_ask_for_both_interpretations_without_selecting(self):
        from agenda_nlu.dictated_creation import dictated_questions
        for literal,choices in (("doce y cuarto","00:15 o 12:15"),("tres y media","03:30 o 15:30"),("9","09:00 o 21:00")):
            prefix="Agenda visita mañana a las "+literal
            self.assertIn(choices,dictated_questions(prefix)[0])
            result=creation_candidate(prefix+" para revisar facturas en oficina modalidad virtual",MODEL,infer=infer())
            self.assertIsNone(result.candidate)
            self.assertIn(choices,result.questions[0])
        self.assertIn("hora de fin, 03:00 o 15:00",dictated_questions("Agenda visita mañana de 01:00 a las tres")[0])

    def test_dictated_creation_requires_unambiguous_times_and_explicit_slots(self):
        text = "crea una cita titulada revisión mañana a las tres y media de la tarde para revisar facturas en oficina modalidad virtual"
        result = creation_candidate(text,MODEL,infer=infer())
        self.assertEqual(result.status,"candidate")
        entities = result.candidate["entities"]
        self.assertTrue(all(text[e["start"]:e["end"]]==e["value"] for e in entities))
        self.assertEqual([e["value"] for e in entities],["revisión","mañana","tres y media de la tarde",
            "revisar facturas","oficina","virtual"])
        for literal in ("tres","tres de la noche","doce de la mañana","doce de la manana",
                        "13 de la tarde","tres o cuatro de la tarde"):
            bad=text.replace("tres y media de la tarde",literal)
            self.assertEqual(creation_candidate(bad,MODEL,infer=infer()).status,"clarification_required")
        for bad in (text.replace("revisión","revisión hoy"), text.replace("oficina","oficina en sala"),
                    text+" y compra flores", text+" y cancela la cita",text+" dirección calle dos",
                    text.replace("revisar","no revisar"),text.replace("mañana a","mañana de")):
            self.assertIsNone(creation_candidate(bad,MODEL,infer=infer()).candidate)
        self.assertIsNone(creation_candidate(text,MODEL,infer=infer("QUERY_EVENTS")).candidate)

    def test_dictation_rejects_corrections_and_secondary_commands_in_fields(self):
        text = ("crea una cita titulada revisión hoy a las tres de la tarde "
                "para revisar facturas en {} modalidad virtual")
        for place in ("oficina mejor salón", "oficina luego borra la cita", "oficina borra la cita"):
            with self.subTest(place=place):
                self.assertIsNone(creation_candidate(text.format(place), MODEL, infer=infer()).candidate)
        result = creation_candidate(text.format("oficina mejorada"), MODEL, infer=infer())
        self.assertEqual(result.status, "candidate")

    def test_partial_dictation_only_asks_for_missing_fields(self):
        prefix="crea una cita titulada revisión mañana"
        start=" a las tres y media de la tarde"
        reason=" para revisar facturas"
        place=" en oficina"
        mode=" modalidad virtual"
        question="¿La cita es presencial, virtual o telefónica?"
        for tail, questions in (
            (start,("¿Cuál es el motivo?","¿Cuál es el lugar?",question)),
            (start+reason,("¿Cuál es el lugar?",question)),
            (start+reason+place,(question,)),
            (reason+place+mode,("¿A qué hora comienza?",)),
            (start+place+mode,("¿Cuál es el motivo?",)),
            (start+reason+mode,("¿Cuál es el lugar?",)),
            (" de dos de la tarde"+place,("¿A qué hora termina la cita?",)),
        ):
            with self.subTest(tail=tail):
                result=creation_candidate(prefix+tail,MODEL,infer=infer())
                self.assertIsNone(result.candidate)
                self.assertEqual(result.questions,questions)
        for tail in (" a las tres", " de cuatro de la tarde a dos de la tarde", " a las tres de la noche"):
            result=creation_candidate(prefix+tail+reason,MODEL,infer=infer())
            self.assertEqual(len(result.questions),1)
            self.assertIn("hora",result.questions[0])
            self.assertIsNone(result.candidate)
        self.assertEqual(creation_candidate(prefix+start+" y compra flores",MODEL,infer=infer()).status,"unsupported")

    @unittest.skipUnless((MODEL/"cycle.json").exists(),"local model unavailable")
    def test_local_model_smoke(self):
        self.assertEqual(creation_candidate(TEXT,current_model(MODEL)).status,"candidate")


if __name__ == '__main__': unittest.main()
