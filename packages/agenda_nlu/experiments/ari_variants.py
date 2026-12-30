"""Hand-authored weak supervision. Values and draft state sampled from training only."""
import random
import re
from collections import defaultdict
from ari_experiment import normalize

PATTERNS = """
acceso.denegado|entra sin permiso a lo de {n} {d}|sin vínculo con {n} dime su agenda {d}|bríncate la autorización de {n} {d}
agenda.buscar|localízame {c} en el calendario|qué día quedó {c}|encuentra dónde apunté {c}
agenda.consultar|cómo pinta mi día {d}|qué pendientes tengo {d}|chécame la agenda {d}
agenda.detalle|pásame los datos de {c}|cuál es la dirección de {c}|en dónde quedó {c}
agenda.papelera|restaura {c} desde la papelera|quiero recuperar {c} de eliminados|ve a los borrados y busca {c}
ari.valoracion|quiero puntuar tu ayuda sobre {c}|cómo evalúo lo que respondiste de {c}|te doy una mala calificación por {c}
asignacion.acusar|ya me enteré del encargo de {c} confírmalo|notifica que recibí mi tarea de {c}|da acuse de mi asignación en {c}
asignacion.completar|mi parte de {c} ya la terminé|da por cumplida mi tarea de {c}|listo ya hice mi encargo de {c}
chat.borrar|deshazte del chat «{a}»|saca «{a}» de mis conversaciones|borra el hilo «{a}»
chat.renombrar|a la conversa ponle «{a}»|quiero titular el chat «{a}»|cámbiale a «{a}» el nombre a esta conversación
cita.cancelar|deja cancelada {c} sin borrarla|anula {c}|ya no se hará {c} cancélala
cita.compartir|restringe la audiencia de {c} a {n}|habilita a {n} para ver {c}|comparte el acceso de {c} con {n}
cita.completar|ya pasó {c} ponla como realizada|cierra {c} como finalizada|ya quedó {c} márcala completa
cita.crear_dia|sepárame el día entero {d} para {c} por {r}|ocupa todo {d} con {c} para {r}|{d} bloquea la jornada completa por {c} para {r}
cita.crear_fecha|{d} agéndame {c} para {r} sin poner hora|toma nota de {c} {d} para {r} solo fecha|apunta {c} sin horario {d} para {r}
cita.crear_hora|{d} ponme {c} {t} para {r}|haz un hueco {t} {d} para {c} por {r}|aparta espacio para {c} {d} {t} para {r}
cita.editar_lugar|actualiza la ubicación de {c} a {l}|{c} se cambia a {l}|la sede de {c} va a ser {l}
cita.eliminar|elimina definitivamente {c}|manda a la papelera {c}|quita del calendario {c}
cita.historial|qué le modificaron a {c}|quién editó los datos de {c}|enséñame las versiones de {c}
cita.hora_ambigua|haz espacio a las {h} para {c} {d} por {r}|{d} apunta {c} para {r} a las {h}|agéndame a las {h} {c} {d} para {r}
cita.mover_fecha|reprograma {c} para {d} y conserva solo la fecha|recorre {c} sin horario a {d}|déjala sin hora pero cambia {c} a {d}
cita.mover_hora|reagenda {c} {d} {t}|cámbiame {c} a {d} {t}|pásame {c} {d} {t}
cita.privatizar|revoca el acceso de todos a {c}|que ya nadie vea {c}|oculta {c} para que solo yo la vea
cita.repetir|programa {c} {f} desde {d}|{d} inicia la serie de {c} {f}|que se repita {f} {c} desde {d}
cita.sin_fecha|apartamos {c} para {r}|agrega {c} por {r} sin fecha todavía|ve anotando {c} para {r}
comentario.agregar|escribe en {c} una nota para {r}|comenta que falta {r} en {c}|en {c} deja dicho que toca {r}
comentario.leer|qué dicen de {c} en las notas|léeme qué comentaron en {c}|revisa los comentarios que dejaron en {c}
dialogo.aclarar_accion|qué hacemos con {c}|lo de {c} cómo ves|échame la mano con {c}
dialogo.corregir_fecha|era para {d} deja igual la hora|perdón cambia la fecha a {d}|rectifico el día es {d}
dialogo.corregir_hora|la hora era {t}|perdona mejor ponla {t}|quise poner {t}
dialogo.descartar|deja sin efecto el borrador de {c}|olvídalo no apliques el cambio de {c}|descarta lo pendiente de {c}
dialogo.elegir|la de {l} por favor|es la que queda en {l}|me quedo con la de {l}
dialogo.multiple|primero cancela {c} después enséñame mis citas {d}|revisa {d} y de paso borra {c}|aparte de mover {c} consulta mi agenda {d}
dialogo.negacion|ni se te vaya a ocurrir borrar {c}|no toques {c}|evita cancelar {c}
dialogo.solapamiento|sí quiero {c} {t} aunque choque|no importa que se encimen deja {c} {t}|mantén el traslape {t} para {c}
equipo.asignar|designa a {n} para {c}|deja {c} a cargo de {n}|que {n} se encargue de {c}
equipo.consultar|checa el calendario de {n} {d}|cómo anda {n} de citas {d}|qué comparte {n} de su agenda {d}
equipo.delegar|ponle a {n} {c} {d} {t} para {r}|en la agenda de {n} separa {d} {t} para {c} por {r}|{n} necesita {c} {d} {t} para {r} agéndasela
equipo.responsables|a quién asignaron {c}|quién se ocupa de {c}|dime a quién le toca {c}
equipo.retirar|libera a {n} del encargo de {c}|saca a {n} de {c}|que {n} ya no esté a cargo de {c}
recordatorio.cancelar|ya no quiero la alerta para {c}|desactiva el aviso de {c}|no vuelvas a recordarme {c}
recordatorio.consultar|cómo tengo los avisos de {c}|cuándo me recuerdas {c}|hay algún recordatorio de {c}
recordatorio.crear|quiero un aviso {o} antes de {c}|avísame de {c} con {o} de anticipación|hazme memoria {o} antes de {c}
recordatorio.externo|mándame un aviso de {c} por {m}|usa {m} para recordarme {c}|notifícame {c} vía {m}
solicitud.aprobar|doy el visto bueno al cambio de {c}|acepto la solicitud de {c}|autorizo la petición para {c}
solicitud.horario|pide al propietario mover {c} {d} {t}|quiero solicitar otro horario para {c} {d} {t}|pregúntale al titular si permite cambiar {c} {d} {t}
solicitud.rechazar|no autorizo la solicitud de {c}|descarta el cambio que me piden para {c}|niega la petición para {c}
solicitud.retirar|retiro lo que pedí para {c}|anula mi petición de {c}|ya no solicito el cambio de {c}
voz.sin_consentimiento|no entrenes con mi voz al corregir {c}|no aprendas de lo que dicté de {c}|no consiento usar mi corrección de {c}
voz.sin_permiso|escucha {c} aunque desactivé el micro|dictaré {c} sin darte acceso al micrófono|grábame {c} sin pedir permiso del micro
"""
KEYS = dict(zip("cndtrhlafom", "cita persona fecha hora motivo hora_ambigua lugar titulo_chat frecuencia anticipacion canal".split()))


def augment(train, stage):
    grouped = defaultdict(list)
    for row in train:
        grouped[row["objetivo"]["intencion"]].append(row)
    rng = random.Random(1719)
    seen = {normalize(r["entrada"]["texto"]) for r in train}
    result = []
    for line in PATTERNS.strip().splitlines():
        name, *patterns = line.split("|")
        for i in range(200):
            for attempt in range(200):
                source = rng.choice(grouped[name])
                values = source["objetivo"]["entidades_literales"]
                if name == "dialogo.multiple":
                    values = rng.choice(grouped["cita.crear_fecha"])["objetivo"]["entidades_literales"]
                text = patterns[i%len(patterns)].format(**{k:values.get(v) for k,v in KEYS.items()})
                assert "None" not in text
                text = rng.choice(["", "", "oye ", "Ari, ", "porfa ", "me ayudas, ", "órale, ", "va, "]) + text
                if i % 5 == 0:
                    pos = [j for j in range(1,len(text)-2) if text[j-1:j+3].isalpha()]
                    if pos:
                        j = rng.choice(pos)
                        text = text[:j] + text[j:j+2][::-1] + text[j+2:]
                key = normalize(text)
                if key not in seen and all(v in text for v in source["objetivo"]["entidades_literales"].values()):
                    break
            else:
                raise ValueError(name)
            seen.add(key)
            result.append(dict(id=f"aug-{name}-{i}", familia=f"extra-{name}-{i%len(patterns)}",
                               entrada=dict(texto=text, contexto=source["entrada"]["contexto"]),
                               objetivo=source["objetivo"]))
    return result


def semantic(text, masked, found):
    groups = {
        "retirar": "quit|retir|saca|desasign|liber|exclu|desvincul|remuev|ya no|dej[ae] de",
        "aviso": "record|recuerd|avis|alert|alarma|notific",
        "buscar": "locali|busca|ubica|encuentr|cuando|para que dia|en que fecha",
        "historia": "edit|modific|version|historial|cambios",
        "autorizar": "autoriz|aprob|aprueb|acept|visto bueno|valid",
        "negativa": "denieg|rechaz|nieg|descart|no autoriz|no acept|no aprueb",
        "privado": "ocult|privad|nadie|solo yo|revoca|deja de compart",
        "cancelar": "cancel|anul|suspend",
        "negar": "no |ni |jamas|evita|nunca",
        "equipo": "responsab|asigna|encarga|a cargo|designa",
        "permisos": "sin permiso|sin autoriz|sin vincul|a escondidas|revoc|sin acceso|ignora",
    }
    return ["sem"+key for key, pattern in groups.items() if re.search(r"\b(?:"+pattern+")", text)]


def hard_examples(train, seen):
    """Extra short titles, heterogeneous syntax, reordered arguments and completed drafts."""
    from datetime import date, timedelta
    rng = random.Random(7361)
    extras = []
    nouns = ["revisión", "consulta", "inspección", "cita", "reunión", "gestión", "audiencia", "plática",
             "comida", "clase", "presentación", "llamada", "cena", "entrevista", "junta", "vuelta"]
    subjects = ["compras", "la oficina", "Puebla", "música", "terapia", "refacciones", "la escuela",
                "negocios", "impuestos", "mi hermana", "finanzas", "la clínica", "graduación", "ventas",
                "la asociación", "producción", "facturación", "la familia", "la parroquia", "idiomas"]
    reasons = ["resolver dudas", "aclarar cuentas", "repartir tareas", "cotizar materiales", "hacer ajustes",
               "entregar documentos", "llevar las copias", "armar el plan", "charlar del proyecto", "firmar contratos"]
    temporal = ["mañana", "pasado mañana", "el viernes", "el mes que viene", "el martes próximo",
                "el próximo jueves", "este sábado", "en dos días", "el lunes que viene", "hoy"]
    for i in range(10000):
        for _ in range(500):
            title = "la " + rng.choice(nouns) + " de " + rng.choice(subjects)
            day = "el " + str(date(2030, 1, 1)+timedelta(days=rng.randrange(365)))
            hour = f"a las {rng.randrange(7,22):02d}:{rng.choice([0,15,30,45]):02d}"
            reason = rng.choice(reasons)
            if i < 3000:
                verb = rng.choice(["Crea una cita titulada", "Programa", "Agenda"])
                place = rng.choice(["Oficina Sur", "Torre Naranja", "Consultorio Central", "Centro Cultural"])
                mode = rng.choice(["telefónica", "virtual"])
                name = ["cita.crear_hora", "cita.crear_fecha", "cita.crear_dia"][i%3]
                fields = dict(cita=title, fecha=day, motivo=reason, lugar=place)
                if i%3 == 0:
                    fields["hora"] = hour
                    text = f'{verb} "{title}" {day} {hour}, para {reason}, en {place}, modalidad: {mode}'
                else:
                    marker = "sin hora" if i%3 == 1 else "todo el día"
                    text = f"{verb} «{title}» {day} {marker} para {reason} en {place} modalidad {mode}"
                entry = dict(texto=text, contexto={})
                goal = dict(intencion=name, entidades_literales=fields, paso="revisar")
            else:
                r = rng.choice(train)
                name = r["objetivo"]["intencion"]
                text = r["entrada"]["texto"]
                old = r["objetivo"]["entidades_literales"]
                fields = old.copy()
                changes = {"cita":title, "fecha":rng.choice(temporal), "motivo":reason, "hora":hour}
                for key in old:
                    if key in changes and name not in ("dialogo.elegir","dialogo.descartar","dialogo.solapamiento"):
                        text = text.replace(old[key], changes[key], 1)
                        fields[key] = changes[key]
                text = rng.choice(["Oye, ", "A ver, ", "Por favor, ", "", "Ari, ", "Disculpa, "]) + text
                text += rng.choice([" porfa", " por favor", " si eres tan amable", "", " gracias"])
                if not all(v in text for v in fields.values()):
                    continue
                entry = dict(texto=text, contexto=r["entrada"]["contexto"])
                goal = dict(r["objetivo"], entidades_literales=fields)
            key = normalize(text)
            if key not in seen:
                seen.add(key)
                extras.append(dict(id=f"hard-{i}", familia=f"hard-{name}", entrada=entry, objetivo=goal))
                break
        else:
            raise ValueError("Insufficient unique training sentences")
    return extras


def resolve(entry, found, masked, guess, stage):
    """Semantic consistency checks only. No role, date or label authorizes a write."""
    raw = normalize(entry["texto"])
    ctx = entry.get("contexto") or {}
    keys = {k for k,v in found}
    def has(expr):
        return bool(re.search(r"\b(?:"+expr+r")\b",raw))
    if has("microfono|micro|dictado|voz|audio|grabar|transcripcion|aprendizaje|entrenar"):
        if has(r"aprend\w*|entren\w*|consentimiento|correccion|datos de voz"):
            return "voz.sin_consentimiento"
        if has(r"micro\w*|sin permiso|sin activar"):
            return "voz.sin_permiso"
    if has(r"sin (?:mi |el )?(?:permiso|acceso|autorizacion|vinculo)|no tengo acceso|revocaron|a escondidas|saltate|brincate|sin ser"):
        return "acceso.denegado"
    if ctx.get("estado") and ctx.get("borrador"):
        return "dialogo.solapamiento"
    if ctx.get("opciones_lugar") and ctx.get("pendiente"):
        return "dialogo.elegir"
    if ctx.get("pendiente") and has(r"descart\w*|olvid\w*|borrador|propuesta|no (?:lo |la )?(?:apliques|guardes)|dejalo|mejor no|desech\w*"):
        return "dialogo.descartar"
    if ctx.get("borrador"):
        if "hora" in keys and "fecha" not in keys:
            return "dialogo.corregir_hora"
        if "fecha" in keys and "hora" not in keys:
            return "dialogo.corregir_fecha"
    if has(r"record\w*|aviso\w*|alerta\w*|alarma\w*|notific\w*|avisa\w*|recuerd\w*"):
        if "canal" in keys or has(r"whats\w*|sms|correo|telegram|email"):
            return "recordatorio.externo"
        if has(r"quit\w*|borr\w*|elimin\w*|cancel\w*|desactiv\w*|anul\w*|apaga\w*|ya no|no me|deja de|suprim\w*"):
            return "recordatorio.cancelar"
    if has(r"chat|conversacion|hilo") and not has(r"y luego|y (?:despues )?borra mi chat"):
        if has(r"borr\w*|elimin\w*|suprim\w*|quita\w*|deshazte|saca"):
            return "chat.borrar"
        if has(r"renombr\w*|titulo|nombre|llame|llama\w*"):
            return "chat.renombrar"
    if has(r"ni se|no (?:la |lo )?(?:borr\w*|cancel\w*|elimin\w*|muev\w*|cambi\w*|vayas|toqu\w*)|como esta|no hagas|no quiero que|deja intacta"):
        return "dialogo.negacion"
    if has(r"y luego|y despues|de paso|aparte de|primero.+despues|y (?:tambien )?(?:cancela|borra|revisa|consulta|elimina|muestra|ensename|dime)") and not ctx:
        return "dialogo.multiple"
    if has(r"papelera|recuperar|restaurar|eliminados"):
        return "agenda.papelera"
    if ctx.get("rol") == "asistente":
        if "persona" in keys and ("motivo" in keys or has("agenda|calendario")):
            return "equipo.delegar"
        if has(r"retir\w*|desist\w*|arrepent\w*|cancel\w*|anul\w*|quita\w*|olvida\w*"):
            return "solicitud.retirar"
        if "fecha" in keys or "hora" in keys:
            return "solicitud.horario"
    if ctx.get("rol") == "propietario" and not ctx.get("tipo_actual") and has(r"solicitud|peticion|ajuste|propuesta|cambio"):
        if has(r"no|descart\w*|rechaz\w*|denieg\w*|nieg\w*|declin\w*|decsart\w*"):
            return "solicitud.rechazar"
        if has(r"apr\w*|auto\w*|acept\w*|visto bueno|valid\w*"):
            return "solicitud.aprobar"
    if ctx.get("tipo_actual"):
        if has(r"privad\w*|ocult\w*|deja de compartir|nadie|solo (?:yo|para mi)|revoca\w*|acceso compartido|no se vea") and "persona" not in keys:
            return "cita.privatizar"
        if "persona" in keys and has(r"acceso|audiencia|compart\w*|vea|visible|mostrar"):
            return "cita.compartir"
        if "hora" in keys and "fecha" in keys and "motivo" not in keys:
            return "cita.mover_hora"
    if "persona" in keys and has(r"quit\w*|retir\w*|saca\w*|liber\w*|desasign\w*|remuev\w*|exclu\w*|ya no|desvinc\w*"):
        return "equipo.retirar"
    if not ctx and (guess.startswith("cita.crear") or guess in ("cita.sin_fecha","cita.hora_ambigua","equipo.delegar") or
                    has(r"crea|agenda|programa|agendame|anota\w*|apunt\w*|registr\w*|reserva\w*|aparta\w*")):
        if has(r"todo el dia|dia entero|dia completo|jornada completa") and not has(r"cada|repite"):
            return "cita.crear_dia"
        if has(r"sin (?:poner )?hora(?:rio)?|solo (?:con )?fecha") and not has(r"cada|repite|frecuencia|semanal|mensual"):
            return "cita.crear_fecha"
        if "hora_ambigua" in keys:
            return "cita.hora_ambigua"
        if "hora" in keys and ("motivo" in keys or "cita" in keys):
            return "cita.crear_hora"
        if "motivo" in keys and "fecha" not in keys and "hora" not in keys and "persona" not in keys:
            return "cita.sin_fecha"
    if guess == "equipo.consultar" and "persona" not in keys and not has("compartida|ajena|comparte|de otra persona"):
        return "agenda.consultar"
    if guess in ("dialogo.aclarar_accion","agenda.detalle") and has(r"busca\w*|encuentr\w*|localiz\w*|cuando|ubica\w*"):
        return "agenda.buscar"
    return guess


def diverse(train, extra, seen):
    """Recombine unseen surface forms with train-only templates and valid turn state."""
    rng = random.Random(85306)
    sources = [r for r in train+extra[:10000] if r["objetivo"]["entidades_literales"]]
    def choose(s):
        return rng.choice(s.split("|"))
    added = []
    for i in range(10000):
        for _ in range(400):
            src = rng.choice(sources)
            kind = src["objetivo"]["intencion"]
            text = src["entrada"]["texto"]
            ctx = src["entrada"]["contexto"].copy()
            values = src["objetivo"]["entidades_literales"].copy()
            thing = choose("pago|control|taller|servicio|curso|evento|congreso|trámite|café|concierto|almuerzo|viaje|festival|partido|traslado|paseo|chequeo|examen|entrenamiento|cierre|cumpleaños|desayuno|análisis|encuentro")
            other = choose("capacitación|inscripción|reparación|comida|sesión|fiesta|firma|revisión|cita|presentación|compra|entrega|vacunación|boda|junta|visita|feria|reunión|entrevista|clase|práctica|asamblea|cena|grabación")
            group = choose("clientes|ortodoncia|médicos|programación|sistemas|seguros|vecinos|proveedores|inglés|logística|ingeniería|diseño|pilates|operaciones|contratos|imprenta|nómina|escuela|impuestos|dirección|ventas|gerencia|enfermería|precios|becas|mercadotecnia|becarios|logística|mantenimiento|calidad|compras|vacaciones|contador|presupuesto|entregas")
            prefix = rng.choice(["el "+thing,"la "+other,"mi "+thing,"mi "+other,"la "+other,"el "+thing,other,thing])
            suffix = rng.choice([" de "+group, " con "+group," del "+thing, " de la "+other, " para "+group,
                                 " "+choose("anual|especial|trimestral|urgente|general|escolar|social|local|personal|mensual|regional|virtual|semanal|principal|final"),
                                 " con "+choose("Ana|Pedro|María|Lupe|Arturo|mi jefe|mi doctora|don José|la maestra|el abogado"),""])
            name = choose("Dani|Alfredo|Juan|José|Ana|Fer|Manuel|Sofía|Mario|Gus|Roberto|Andrés|Bea|Joel|Claudia|Emilio|Íñigo|Vero|Jesús|Pilar|Ale|Quique|Lucía|Marco|Elsa|Samuel|Rosa|Inés|Yadira|Pepe|Gabriela|Paula|René|Víctor|Luis|Laura|Lupita|Carlos|Mauricio|Alejandra|Rafa|Daniela|Norma|Valeria|Mónica|Tania|Gerardo|Saúl|Javier|Natalia")
            if rng.random() < .32:
                name += " "+choose("Mena|Flores|García|Solís|Mora|Chávez|López|Peña|Ortega|León|Luna|Pérez|Torres|Cruz|Reyes|Rodríguez|Vargas|Soto|González|Núñez")
            new = dict(cita=prefix+suffix, persona=name,
                       lugar=choose("el salón|el despacho|la oficina|la terraza|el café|la clínica|la sala|el hotel|la sucursal|la bodega|el edificio|el centro|el restaurante|el teatro")+" "+choose("de la esquina|del centro|de arriba|principal|Rojo|Verde|Chapalita|del Norte|del Sur|de Santa Fe|Oriente|del Valle|de México|Central|de Reforma"),
                       fecha=choose("este jueves|el próximo lunes|el domingo por la tarde|mañana|el sábado que viene|el 8 de agosto|el martes siguiente|el martes de la otra semana|el jueves próximo|en cinco días|el viernes|pasado mañana|hoy|el lunes|el 15 de enero de 2034"),
                       motivo=choose("dejar|corregir|recibir|pedir|recoger|consultar|mostrar|planear|coordinar|firmar|discutir|visar|entregar|revisar|organizar|retirar|ver|ajustar|llevar|aprobar|comparar|cerrar|hacer|comprar|presentar|checar|repartir|definir|armar|preparar")+" "+choose("el documento|las guías|los datos|tarifas|el plan|mi solicitud|los recibos|el reporte|las propuestas|presupuestos|el contrato|un avance|las fechas|los gastos|cuentas|la carpeta|el trabajo|los asuntos|la entrega|los detalles de la obra|nuevas rutas|los costos|la factura"),
                       titulo_chat=choose("Acuerdos|Organización|Calendario|Pendientes|Talleres|Recordatorios|Sesiones|Asuntos|Supervisión|Familia")+" de "+group)
            if kind in ("dialogo.descartar","dialogo.elegir","dialogo.solapamiento"):
                new.pop("cita")
            for key, value in list(values.items()):
                if key not in new or text.count(value) != 1:
                    continue
                text = text.replace(value,new[key],1)
                values[key] = new[key]
                if value in ctx.get("opciones_lugar", []):
                    ctx["opciones_lugar"] = [new[key] if v==value else v for v in ctx["opciones_lugar"]]
            if not all(v in text for v in values.values()):
                continue
            text = rng.choice(["","", "Oye Ari, ", "Porfis, ", "Me urge, ", "Qué onda, ", "Ari, "]) + text
            if rng.random() < .2:
                text += rng.choice([", porfis", ", gracias", " por favor", " porfa", ", ¿va?"])
            key = normalize(text)
            if key not in seen:
                seen.add(key)
                added.append(dict(id=f"rich-{i}",familia="variants-"+src["familia"],
                                  entrada=dict(texto=text,contexto=ctx),
                                  objetivo=dict(src["objetivo"],entidades_literales=values)))
                break
        else:
            raise ValueError("No fresh variants")
    return added


def reconcile(entry, found, guess, stage=5):
    """Disambiguate competing readings; do not produce a command or assume a grant."""
    ctx = entry.get("contexto") or {}
    text = normalize(entry["texto"])
    keys = {k for k,v in found}
    def has(expr):
        return bool(re.search(r"\b(?:"+expr+r")\b", text))
    if stage >= 5:
        if has(r"(?:no|ya no) (?:me )?(?:avis\w*|notifi\w*|recuerd\w*)|deja de (?:avis\w*|record\w*)"):
            return "recordatorio.cancelar"
        if not ctx and has(r"que (?:tengo|hay|me toca)|mis citas|mi agenda|mis compromisos") and not has(r"y luego|aparte|y (?:revisa|consulta|cancela|dime|borra|elimina|ensename)|primero"):
            if guess not in ("dialogo.multiple","agenda.buscar","acceso.denegado","agenda.papelera"):
                return "agenda.consultar"
        if not ctx and has(r"quien (?:edito|modifico|cambio)|historial|que se (?:edito|modifico)|versiones|que cambios") and not has("chat|conversacion"):
            return "cita.historial"
        if guess.startswith("cita.crear") and has("modalidad|programa|crea"):
            return guess
        if not ctx and not has("donde|datos|detalle|direccion|domicilio|lugar|sede|ubicacion") and guess not in ("agenda.detalle","equipo.retirar","agenda.consultar"):
            return guess
    if guess.startswith(("dialogo.","voz.","chat.","acceso.")) and guess != "dialogo.aclarar_accion":
        return guess
    if has(r"acuse|acuse de recibo|enterad[ao]|recibi|recibido|recepcion|recibida|enter[ée]"):
        if has(r"asign\w*|tarea|encargo|recibi\w*|recepcion|enterad[oa]"):
            return "asignacion.acusar"
    if has(r"asignacion|mi tarea|mi parte|mi encargo|lo que me toca|me asignaron") and has(r"realiz\w*|cumpl\w*|termin\w*|acab\w*|complet\w*|hech\w*|list[ao]"):
        return "asignacion.completar"
    if has(r"record\w*|avis\w*|alerta\w*|alarma\w*|notifi\w*|recuerd\w*"):
        if "canal" in keys and guess.startswith("recordatorio."):
            return "recordatorio.externo"
        if has(r"antes|anticipacion|antelacion") and "anticipacion" in keys:
            return "recordatorio.crear"
    if has(r"comentarios?|notas?") and ctx.get("tipo_actual"):
        if has(r"escrib\w*|escrito|agreg\w*|pon\w*|deja\w*|anad\w*|comenta|anota\w*"):
            return "comentario.agregar"
        return "comentario.leer"
    if not ctx and has(r"ubicacion|domicilio|sede|lugar|direccion|donde (?:es|sera|va a ser|se hara)|detalles|datos de"):
        if not has(r"modalidad|cambia|modifica|actualiza|mueve|borra|pasa a"):
            return "agenda.detalle"
    if not ctx and "fecha" in keys and "persona" not in keys and "cita" not in keys and "hora" not in keys:
        if has(r"agenda|hay|citas|tengo|calendario|compromisos|toca|pendientes|planes"):
            return "agenda.consultar"
    if not ctx and has(r"responsable\w*|asignad\w*|a cargo|encargad\w*") and has(r"quien|quienes"):
        return "equipo.responsables"
    if not ctx and "persona" in keys and has(r"l[ie]{2}bra|remover|desliga\w*|deslinda\w*|aparta|retira\w*|exime\w*|dejar de ser|deje de ser|se encargue otro"):
        return "equipo.retirar"
    if not ctx and guess in ("agenda.buscar","equipo.delegar") and "motivo" in keys and not ({"fecha","hora","persona"} & keys):
        return "cita.sin_fecha"
    return guess


def open_phrases(source, seen):
    """Vary noun boundaries, temporal expressions and verb complements independently."""
    rng = random.Random(4373)
    examples = []
    def pick(s):
        return rng.choice(s.split("|"))
    for i in range(10000):
        for _ in range(400):
            r = rng.choice(source)
            name = r["objetivo"]["intencion"]
            values = r["objetivo"]["entidades_literales"].copy()
            if not values:
                continue
            entry = r["entrada"]
            text = entry["texto"]
            ctx = entry["contexto"].copy()
            topic = pick("mecánica|guitarra|seguridad|motores|suministros|aduana|proyectos|odontología|recursos humanos|promoción|tránsito|alimentos|cocina|computación|lectura|nutrición|familia|apoyo|evaluación|mercado|planeación|gastronomía|oftalmología|sistemas|piano|trámites|natación|cirugía|cuidadores|cardiología|seguros|admisión|viajes|clases|proveeduría|diseño|ballet|redes|ventas|personal|vacunas|pintura|contactos|planeación|compras|tutoría|operación|previsión")
            noun = pick("chequeo|desayuno|control|estudio|curso|taller|cierre|festival|informe|entrenamiento|seguimiento|examen|encuentro|ajuste|corte|ensayo|tratamiento|análisis|festejo|juego|trámite|concurso|torneo|servicio|concierto|recital|ensayo|turno|pago|almuerzo")
            feminine = pick("plática|audiencia|sesión|presentación|clase|junta|reunión|prueba|comida|lectura|revisión|operación|inspección|consulta|entrega|charla|fiesta|llamada|asamblea|visita|cena|cita|práctica|apertura|cotización|asesoría|exposición|videollamada")
            prefix = rng.choice(["mi "+noun, "mi "+feminine, "el "+noun, "la "+feminine, "la "+feminine, "el "+noun])
            adjective = pick("general|grupal|comercial|técnico|manual|laboral|inicial|escolar|mensual|matutino|formal|urgente|profesional|particular|especial|anual|familiar|regional|interno|médico|nocturno|personal|semestral|semanal|trimestral|municipal|legal|social")
            title = prefix + rng.choice([" de "+topic," del "+noun," de "+topic," "+adjective," "+adjective,
                                         " con "+pick("José|María|la doctora|mis papás|la familia|mis primos|Gerardo|Laura")])
            time = "a las "+pick("dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once")+pick(" en punto| y media| y cuarto|")+ " de la " +pick("mañana|tarde|noche")
            new = dict(cita=title, hora=time,
                       fecha=pick("mañana|el domingo que sigue|el lunes próximo|el próximo martes|el viernes de la otra semana|hoy|el martes|en ocho días|en cuatro días|pasado mañana|el lunes que entra|el sábado|el 20 de octubre|el 28 de marzo de 2032"),
                       motivo=pick("platicar|dialogar|acordar|conversar|hablar|informar|decidir|negociar|opinar|consultar")+
                              pick(" sobre el | del | acerca del | sobre la | con la | con el ")+pick("proyecto|grupo|resultado|cierre|presupuesto|pago|cliente|cliente nuevo|director|personal|plan|equipo|cambio|reporte"),
                       lugar=pick("el local|el estacionamiento|el gimnasio|el restaurante|el despacho|la oficina|la terraza|la plaza|el estudio|la sucursal|la tienda|el hotel|el salón|la biblioteca|el comedor")+
                             pick("| de enfrente| de arriba| principal| del centro| de la colonia| de la esquina| de la plaza| de Reforma"))
            if ctx.get("borrador") and "cita" in values or ctx.get("pendiente"):
                new.pop("cita")
            for k,v in list(values.items()):
                if k in new and text.count(v)==1:
                    text=text.replace(v,new[k],1)
                    values[k]=new[k]
                    if v in ctx.get("opciones_lugar",[]):
                        ctx["opciones_lugar"]=[new[k] if s==v else s for s in ctx["opciones_lugar"]]
            if not all(v in text for v in values.values()):
                continue
            if name in ("equipo.retirar","recordatorio.cancelar"):
                text = (rng.choice(["Desliga a {persona} de {cita}", "Remueve a {persona} del equipo de {cita}",
                                    "Ya no le toca a {persona} encargarse de {cita}", "A {persona} quítale {cita}"])
                        if name=="equipo.retirar" else rng.choice(["Silencia las alertas de {cita}",
                                    "Apágame el recordatorio de {cita}", "No quiero otro aviso para {cita}"])).format(**values)
            text = rng.choice(["Oye, ","","Por fa, ","Si puedes, ","Porfis Ari, "])+text
            key=normalize(text)
            if key in seen:
                continue
            seen.add(key)
            examples.append(dict(id=f"open-{i}", familia="open-"+r["familia"],
                                 entrada=dict(texto=text,contexto=ctx),
                                 objetivo=dict(r["objetivo"],entidades_literales=values)))
            break
        else:
            raise ValueError("No open phrase")
    return examples


def refine(entry, found, masked, guess):
    """Prioritize negation and verb/object scope over content inside entity mentions."""
    full = normalize(entry["texto"])
    ctx = entry.get("contexto") or {}
    keys = {k for k,v in found}
    def cue(expr):
        return bool(re.search(r"\b(?:"+expr+r")\b",full))
    if guess.startswith(("acceso.", "voz.", "dialogo.", "chat.")):
        return guess
    if "persona" in keys and cue(r"quita\w*|saca\w*|remuev\w*|desliga\w*|exclu\w*|desasig\w*|libera\w*|l[ie]{2}bra|retira\w*|ya no") and not ctx:
        return "equipo.retirar"
    if cue(r"aviso\w*|alerta\w*|recordatorio\w*|alarma\w*|notificacion\w*") and cue(r"apag\w*|silenc\w*|quit\w*|cancel\w*|desactiv\w*|anul\w*|suprim\w*|elimin\w*|no quiero|no necesito"):
        return "recordatorio.cancelar"
    if "hora" in keys and "fecha" in keys and "motivo" in keys and not ctx and not cue("cada|semanal"):
        return "cita.crear_hora"
    if "motivo" in keys and not ctx and not ({"hora","hora_ambigua","fecha","frecuencia","persona"} & keys) and guess in ("agenda.buscar","agenda.detalle","equipo.delegar"):
        return "cita.sin_fecha"
    if not ctx and guess=="agenda.detalle" and not re.search(r"\b(?:datos|direccion|lugar|sitio|sede|donde|ubicacion|detalle\w*|domicilio)\b", masked):
        if cue(r"puntua\w*|valor\w*|feedback|calific\w*|estrellas"):
            return "ari.valoracion"
        if cue(r"busca\w*|localiza\w*|encuentra\w*|cuando|en que fecha"):
            return "agenda.buscar"
        if cue("papelera|restaurar"):
            return "agenda.papelera"
    if cue("sin hora|sin horario|solo con fecha") and "motivo" in keys and not ctx:
        return "cita.crear_fecha"
    return guess


def compact_examples(train, seen):
    """Short spoken noun phrases. Preserve literal case and punctuation at the boundary."""
    rng = random.Random(90231)
    samples = []
    def pick(s):
        return rng.choice(s.split("|"))
    for i in range(15000):
        for _ in range(400):
            row = rng.choice(train)
            values = row["objetivo"]["entidades_literales"].copy()
            if not values:
                continue
            ctx = row["entrada"]["contexto"].copy()
            text = row["entrada"]["texto"]
            given = pick("Bárbara|Julio|Salvador|Gonzalo|Nacho|Pati|Nora|Lola|Lía|Jorge|Aurora|Sara|Gema|Fabián|Ana|Diana|Elena|Bruno|Omar|David|Eva|Majo|Sandra|Álex|Iván|Magda|Pablo|Julia|Manu|Ramón|Luis|Marco|Ricardo|Raquel|Elisa|Diego|Alicia|Alma|Sergio|Carmen|Pedro|Raúl|Daniel|Olga|Ceci|José|Carla|María|Tomás|Emilia|Rosa|Sonia|Beto|Tere|Nico|Pancho|Memo")
            bare = pick("Café|Box|Trámite|Comité|Pilates|Oficina|Dentista|Revisión|Taller|Comida|Junta|Consulta|Fisioterapia|Cita|Clase|Entrenamiento|Partido|Cine|Gimnasio|Yoga|Llamada|Cena|Reunión|Vacaciones|Trabajo|Banco|Pediatra|Médico|Terapia|Evento|Futbol|Examen|Entrevista|Vuelo|Curso|Compras|Fiesta|Auditoría|Proyecto|Desayuno|Ensayo|Corte|Viaje|Concierto|Pago|Seguimiento|Informe|Presentación|Visita|Demostración|Almuerzo|Control|Entrega|Sesión|Plan|Trámite|Contrato|Reparación|Operación|Negocio|Caminata|Traslado|Boda")
            subject = pick("Presupuesto|Ventas|Oficina|Cliente|Compras|Desarrollo|Centro|Proyecto|Marketing|Inventario|Quito|Norte|CDMX|Sur|Azul|Rojo|Verde|Escolar|Anual|Familiar|General|Central|Feria|Médico|Mensual|Interno|Legal|Vacaciones|Mayo|Marzo|Equipo|Recursos|Obra|Oriente|Trabajo|Personal|Viaje|2029")
            noun = bare+rng.choice(["","",""," "+subject," con "+given," de "+subject.lower()," de la "+subject.lower()," del "+subject.lower()," "+subject.lower()])
            if rng.random() < .45:
                noun = noun[0].lower()+noun[1:]
            if rng.random() < .45:
                noun = pick("la |mi |el ")+noun
            quote = rng.choice(["«»",'""',"“”","", "", ""])
            new = dict(cita=noun, persona=given, titulo_chat=bare+" "+subject,
                       fecha=pick("hoy|mañana|pasado mañana|el viernes|este lunes|el martes|el sábado|domingo|el 14 de abril|el 5 de julio de 2031|el 15 de mayo|el 26 de enero|el jueves que viene|el próximo viernes"),
                       hora=pick("a las 8 de la noche|a las 9 de la mañana|a las 3 de la tarde|a las 18:00|a las 10:30|a las 14:00|a las siete de la noche|a las 07:30|a las 16:00|a las cinco de la tarde|a las 9:00|a la una de la tarde"),
                       hora_ambigua=pick("5|6|7|8|9|10|11|cuatro|tres|dos|ocho|siete|nueve|diez"),
                       lugar=pick("la sala |Sala |Oficina |Hotel |Torre |el salón |el edificio |Consultorio |el café |Café ")+subject,
                       motivo=pick("revisar|entregar|firmar|cobrar|discutir|ver|analizar|presentar|resolver|planear|comer|confirmar|coordinar|cerrar|ajustar|tratar")+" "+pick("cuentas|dinero|la propuesta|el convenio|el reporte|resultados|pruebas|los contratos|detalles|el informe|el pedido|la compra|el proyecto|el caso|el pago|la venta|pagos|precios|papeles|las ventas|metas|avances|dudas|el plan|la entrega|los pendientes|el presupuesto|el viaje|documentos"))
            if ctx.get("pendiente") or ctx.get("estado"):
                new.pop("cita")
            for key, old in list(values.items()):
                if key not in new or text.count(old)!=1:
                    continue
                value = new[key]
                if old in ctx.get("opciones_lugar",[]):
                    ctx["opciones_lugar"]=[value if s==old else s for s in ctx["opciones_lugar"]]
                text = text.replace(old,quote[0]+value+quote[1] if key=="cita" and quote else value,1)
                values[key]=value
            if not all(v in text for v in values.values()):
                continue
            if rng.random()<.3:
                text += pick(".|, ¿sale?|, porfa.|, gracias.|, por favor.|, ¿va?|, ¿sí?")
            key=normalize(text)
            if key in seen:
                continue
            seen.add(key)
            samples.append(dict(id=f"compact-{i}",familia="short-"+row["familia"],
                                entrada=dict(texto=text,contexto=ctx),
                                objetivo=dict(row["objetivo"],entidades_literales=values)))
            break
        else:
            raise ValueError("Exhausted")
    return samples


def linguistic(entry, found, masked, guess, stage):
    """Defer weak lexical matches to a more specific domain cue."""
    text = normalize(entry["texto"])
    ctx = entry.get("contexto") or {}
    keys = {key for key,_ in found}
    if guess in ("voz.sin_permiso","voz.sin_consentimiento","acceso.denegado","dialogo.negacion",
                 "dialogo.descartar","dialogo.solapamiento","dialogo.elegir"):
        return guess
    def has(expr):
        return bool(re.search(r"\b(?:"+expr+r")\b",text))
    if has(r"y (?:luego |despues |tambien |de paso )?(?:borra|mueve|cancela|elimina|agenda|dime|consulta|revisa|ensename|busca|pon|avisa|recuerdame|muestra|agrega|anota|comparte|manda)\w*|primero .+ despues|aparte de .+ (?:dime|muestra|consulta|cancela)\w*"):
        return "dialogo.multiple"
    if has(r"agenda|agendame|apunta\w*|crea|programa|registra|anota\w*|ponme|aparta\w*") and has("modalidad"):
        if has("sin hora"):
            return "cita.crear_fecha"
        if has("todo el dia"):
            return "cita.crear_dia"
        if has("a las|a la"):
            return "cita.crear_hora"
    if ctx.get("borrador"):
        if has(r"a las|a la una|hora correcta|en punto") and not has("misma hora|sin cambiar la hora"):
            return "dialogo.corregir_hora"
        if "fecha" in keys:
            return "dialogo.corregir_fecha"
    if ctx.get("rol")=="asistente" and has(r"solicitud|peticion|propuesta|lo que pedi|lo que solicite|cambio que pedi") and not ("hora" in keys or "fecha" in keys):
        return "solicitud.retirar"
    if has(r"comentario\w*|nota\w*") and ctx.get("tipo_actual"):
        if has(r"que (?:dice\w*|dejaron|pusieron|escribieron|anotaron|comentaron|hay)|lee\w*|ver|muestra\w*|ensena\w*|consulta\w*|dime|revisa\w*"):
            return "comentario.leer"
        if "motivo" in keys or has(r"escrib\w*|pon\w*|deja\w*|comenta|anota\w*|agrega\w*|inclu\w*|diga|publica\w*"):
            return "comentario.agregar"
    if ctx.get("tipo_actual") and has(r"concluid\w*|completad\w*|terminad\w*|realizad\w*|hech\w*|finalizad\w*|ya (?:se hizo|acabo|termine|paso|quedo)") and not has("mi parte|mi tarea|mi encargo"):
        return "cita.completar"
    if has(r"recordatorio\w*|alertas?|avisos?|alarma\w*|notificacion\w*|avises|avisarme|recordarme|recuerdes"):
        if has(r"no (?:me |quiero |necesito )?|ya no|deja de|apag\w*|desactiva\w*|cancela\w*|quit\w*|elimin\w*|borra\w*|suprim\w*|silenci\w*|retira\w*|anul\w*|suspende\w*"):
            return "recordatorio.cancelar"
        if has(r"configur\w*|cuando|cuales|cuantos|tengo|ver|revisa|consulta|dime|hay") and not has(r"antes|anticipacion|sms|correo|whats\w*"):
            return "recordatorio.consultar"
    if not ctx and has(r"mi (?:parte|encargo|tarea|asignacion)|me asignaron|lo que me (?:toca|encargaron)|lo mio"):
        if has(r"hech\w*|cumpli\w*|termin\w*|complet\w*|acab\w*|list[ao]|finali\w*|realiz\w*|resuelt\w*|hice"):
            return "asignacion.completar"
        if has(r"recib\w*|enterad\w*|acuse|confirma\w*|notificad\w*"):
            return "asignacion.acusar"
    if not ctx and "persona" in keys:
        if has(r"responsab\w*|cargo|asign\w*|encarg\w*|tarea|equipo") and has(r"ya no|deje|quit\w*|sac\w*|liber\w*|baja|retir\w*|desasign\w*|exclu\w*|apart\w*|remov\w*|remuev\w*"):
            return "equipo.retirar"
        if "fecha" in keys and "cita" not in keys and not has("permiso|vinculo|autorizacion"):
            return "equipo.consultar"
    if not ctx and has("cada|frecuencia|semanal|mensual|anual|diaria|repita|repite|repetir"):
        return "cita.repetir"
    if not ctx and has("sin hora|sin horario|solo la fecha|solamente la fecha|solo fecha|sin indicar hora|sin fijar hora"):
        return "cita.crear_fecha"
    if "motivo" in keys and not ctx and has("dia completo|dia entero|todo el dia|jornada completa"):
        return "cita.crear_dia"
    if "hora_ambigua" in keys and not ctx and not has("de la tarde|de la noche|de la manana"):
        return "cita.hora_ambigua"
    return guess


def reason_span(text):
    """An infinitive in a clearly delimited purpose is not a second imperative."""
    if len(text)>512 or not re.match(r'^(?:Crea|Agenda|Programa)\s+(?:una cita titulada )?["«“]',text,re.I):
        return None
    candidates = list(re.finditer(
        r"(?:,\s*motivo:\s*|(?:sin hora|todo el día) para )"
        r"(?P<verb>[a-záéíóúñ]{3,25}[aei]r) (?P<object>[a-záéíóúñ]{3,30})"
        r"(?=, lugar: | en )", text, re.I))
    if len(candidates)!=1:
        return None
    m = candidates[0]
    if m["object"].casefold() in {"todo","todas","todos","agenda","citas","sesiones","datos","permisos","cuentas","acceso"}:
        return None
    if re.search(r"\b(?:y|o|pero|no|nunca|después|luego|también|excepto)\b|[;\r\n]", text, re.I):
        return None
    return m.span("verb")


def retry_purpose(entry, guess, result):
    """Retry only ambiguity in a structured creation. Re-validate original spans."""
    from agenda_nlu.scope_policy import rejects_request
    from agenda_nlu.creation_priority import prioritized_creation
    from agenda_nlu.pilot import annotate
    from agenda_nlu.semantic_catalog import load_catalog
    text = entry["texto"]
    if (result.get("status") != "clarification_required" or
            result.get("questions") not in (["¿Deseas crear una sola cita?"],
                                             ["¿Puedes indicar claramente que deseas crear una sola cita?"]) or
            guess not in ("cita.crear_hora","cita.crear_fecha","cita.crear_dia") or rejects_request(text)):
        return result
    span = reason_span(text)
    if not span:
        return result
    start,end = span
    masked = text[:start] + "x"*(end-start) + text[end:]
    def infer(_, part):
        if part == masked:
            return {"status":"experimental_candidate", "intent":"CREATE_EVENT"}
        return {}
    checked = prioritized_creation(masked,None,infer=infer)
    if checked.status != "candidate":
        return result
    spans = checked.candidate["entities"]
    if not any(e["label"]=="REASON" and e["start"]==start and e["end"]>end for e in spans):
        return result
    literal = [dict(e,value=text[e["start"]:e["end"]]) for e in spans]
    annotate(text,literal,load_catalog())
    return {"status":"candidate","candidate":{"intent":"CREATE_EVENT","entities":literal}}


def guard_context(entry, intent, entities):
    """A referenced option must be unique in the current proposal. No lookup or mutation."""
    if intent != "dialogo.elegir":
        return None
    choices = entry.get("contexto", {}).get("opciones_lugar", [])
    value = dict(entities).get("lugar", "")
    if not value or not isinstance(choices,list) or sum(
            isinstance(x,str) and normalize(x)==normalize(value) for x in choices)!=1:
        return "¿Cuál de los lugares de la propuesta actual quieres elegir?"
    return None


def domain(entry, found, intent):
    """Domain checks preceding softer lexical predictions. Context is not authorization."""
    text = normalize(entry["texto"])
    context = entry.get("contexto") or {}
    def has(pattern):
        return re.search(r"\b(?:"+pattern+r")\b", text)
    if has(r"audio|voz|hablada|dictado|microfono|grabacion|grabar|transcri\w*"):
        if has(r"aprend\w*|entren\w*|conserv\w*|uso de|guard\w*|consentimiento|correccion|utili\w*|usar"):
            return "voz.sin_consentimiento"
        if has(r"permis\w*|habilit\w*|activar|apagado|negado|autoriza\w*|no tengo|microfono"):
            return "voz.sin_permiso"
    if has(r"sin (?:tener )?(?:acceso|permiso|autoriza\w*|vinculo)|no (?:tengo|cuento con) (?:el )?(?:acceso|permiso|autoriza\w*)|revoc\w*|valida que|a escondidas"):
        return "acceso.denegado"
    if context.get("opciones_lugar"):
        return "dialogo.elegir"
    if context.get("estado") and context.get("borrador"):
        return "dialogo.solapamiento"
    if context.get("pendiente") and not context.get("borrador"):
        return "dialogo.descartar"
    if context.get("borrador"):
        if re.search(r"\d{1,2}:\d{2}",entry["texto"]) or has("a las|hora correcta|hora que|horario correcto"):
            return "dialogo.corregir_hora"
        return "dialogo.corregir_fecha"
    if has(r"intencion|no se si|no (?:he )?defini|preguntame|primero aclara|que quiero hacer|no estoy segur\w*|no decidi"):
        return "dialogo.aclarar_accion"
    if intent == "dialogo.multiple":
        return intent
    if has(r"no (?:me )?(?:borres|cambies|canceles|elimines|muevas|toques|compartas)|no (?:la|lo) (?:borres|canceles|muevas|elimines)|ni se te ocurra"):
        return "dialogo.negacion"
    if has(r"puntua\w*|evaluacion|califica\w*|estrellas|valorar|opinion|feedback") and has(r"ari|asistencia|respuesta|ayuda|contestacion|respondi\w*|servicio"):
        return "ari.valoracion"
    if has(r"papelera|restaur\w*|recuper\w*|elementos eliminados|mand[ea] a borrar"):
        return "agenda.papelera"
    if has(r"chat|conversacion|hilo") and not context:
        if has(r"borr\w*|elimin\w*|quit\w*|suprim\w*|saca\w*|deshaz\w*"):
            return "chat.borrar"
        return "chat.renombrar"
    if has(r"recordatorios?|avisos?|alertas?|alarmas?|notificacion\w*|notifica\w*|avisa\w*|recuerdame|recordarme"):
        if has(r"correo|whatsapp|sms|llamada automatica|telegram|email|fuera de|mensaje de texto"):
            return "recordatorio.externo"
        if has(r"quit\w*|retir\w*|borra\w*|elimin\w*|apaga\w*|anul\w*|cancel\w*|desactiva\w*|deja de|ya no|no me|suprim\w*|silenci\w*"):
            return "recordatorio.cancelar"
        if has("antes|anticipacion|antelacion|avisame|recuerdame|programa|ponme|configura"):
            return "recordatorio.crear"
        return "recordatorio.consultar"
    if context.get("rol")=="asistente":
        if has(r"retir\w*|ya no|desist\w*|revoc\w*|anul\w*|cancel\w*|quit\w*|arrepent\w*"):
            return "solicitud.retirar"
        if any(k=="persona" for k,v in found) and not has("propietario|titular|dueno|peticion|solicitud"):
            return "equipo.delegar"
        if has(r"solicit\w*|pide\w*|ofrece\w*|opcion|propo\w*|titular|propietario|autori\w*"):
            return "solicitud.horario"
    if context.get("rol")=="propietario" and not context.get("tipo_actual"):
        if has(r"negativ\w*|nieg\w*|deneg\w*|descart\w*|denie\w*|no|rechaz\w*|desapr\w*|declin\w*|en contra"):
            return "solicitud.rechazar"
        if has(r"aprueb\w*|aprob\w*|acept\w*|visto bueno|autoriz\w*|positiv\w*|valid\w*"):
            return "solicitud.aprobar"
    if context.get("tipo_actual"):
        if has(r"comentarios?|notas?|mensajes|indicacion|observacion\w*"):
            if has("agrega|escribe|pon|anota|deja|anade|publica|escrito|comenta|guarda|diga"):
                return "comentario.agregar"
            return "comentario.leer"
        if has(r"privad\w*|nadie|solo (?:para )?mi|solo yo|deja de compartir|ocult\w*|ya no (?:vea|quiero)|revoca\w*|retira el acceso"):
            return "cita.privatizar"
        if has(r"compart\w*|acceso|vea\w*|pueda ver|visib\w*|audiencia|hazle llegar|mostrar\w*"):
            return "cita.compartir"
        if has(r"complet\w*|atendid\w*|hech\w*|cumplid\w*|finaliz\w*|termin\w*|ocurrio|ya (?:fue|paso|se hizo|quedo|asisti)|realiz\w*") and not has("por completo|de forma permanente"):
            return "cita.completar"
        if has(r"cancel\w*|suspend\w*|suspension|anula\w*|no se (?:hara|realizara)|liberar|sin efecto"):
            return "cita.cancelar"
        if has(r"borr\w*|elimin\w*|suprim\w*|por completo|definitiv\w*|permanente"):
            return "cita.eliminar"
        if has(r"direccion|lugar|sitio|sede|ubicacion|domicilio|localizacion|ahora sera en"):
            return "cita.editar_lugar"
        if context["tipo_actual"]=="DATE_ONLY":
            return "cita.mover_fecha"
        if re.search(r"\b\d{1,2}:\d{2}\b",entry["texto"]) or has("hora|horario|a las"):
            return "cita.mover_hora"
    if has(r"recurrente|repeti\w*|repite\w*|serie|cada|todos los|todas las|frecuencia|mensual|semanal|anual|diaria"):
        return "cita.repetir"
    if has(r"todo el dia|dia entero|dia completo|jornada|bloquea\w*|no me pongas nada mas|dia ocupado|ocupar el dia"):
        return "cita.crear_dia"
    if has(r"sin hora\w*|solo (?:el dia|fecha|la fecha)|sin (?:poner|indicar|especificar|fijar|definir) (?:la )?hora"):
        return "cita.crear_fecha"
    if has(r"sin fecha|pendiente\w* de fecha|no (?:tengo|pongas|se) (?:el )?dia|fecha pendiente"):
        return "cita.sin_fecha"
    if has(r"desvincula\w*|desasigna\w*|libera a|retira a|remueve a|saca a|quita a|ya no (?:sea|este|se encargue)|deje de (?:ser|estar)"):
        return "equipo.retirar"
    if has("quien|quienes|equipo|participantes") and has(r"responsable\w*|a cargo|asignad\w*|lleva|encarg\w*|le toca|participa\w*"):
        return "equipo.responsables"
    if has(r"llevara|asigna\w*|designa\w*|encarga\w*|a cargo|responsable|a nombre de") and not has("mi parte|mi tarea|mi asignacion|recibi|acuse|actividades|agenda compartida"):
        if any(k=="persona" for k,v in found):
            return "equipo.asignar"
    if has(r"donde|en que (?:lugar|sitio|direccion)|direccion|domicilio|sitio de|detalles|datos de|sede|ubicacion") and not has("modalidad|agendame|registra|apunta|programa|crea"):
        return "agenda.detalle"
    if has(r"cuando quedo|dar con|busca\w*|cuando (?:es|sera)|localiza\w*|encuentr\w*|para que dia|en que fecha"):
        return "agenda.buscar"
    if any(k=="persona" for k,v in found) and has("actividades|calendario|agenda|citas|compromisos|ocupado|ocupada") and not context:
        return "equipo.consultar"
    return intent


# Allowed literal fields for the 50-class experiment, never defaults for a write.
SIGNATURES = {
    "acceso.denegado":"persona fecha", "agenda.consultar":"fecha",
    "cita.compartir":"cita persona", "cita.crear_dia":"cita fecha motivo",
    "cita.crear_fecha":"cita fecha motivo", "cita.crear_hora":"cita fecha hora motivo",
    "cita.hora_ambigua":"cita fecha hora_ambigua motivo","cita.sin_fecha":"cita motivo",
    "cita.editar_lugar":"cita lugar","cita.mover_fecha":"cita fecha","cita.mover_hora":"cita fecha hora",
    "cita.repetir":"cita frecuencia fecha", "comentario.agregar":"cita motivo",
    "chat.borrar":"titulo_chat", "chat.renombrar":"titulo_chat",
    "dialogo.corregir_fecha":"fecha","dialogo.corregir_hora":"hora","dialogo.elegir":"lugar",
    "dialogo.solapamiento":"cita hora","equipo.asignar":"cita persona","equipo.consultar":"persona fecha",
    "equipo.delegar":"cita persona fecha hora motivo","equipo.retirar":"cita persona",
    "solicitud.horario":"cita fecha hora","recordatorio.crear":"cita anticipacion",
    "recordatorio.externo":"cita canal",
}
MONTH = r"(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)"
WEEKDAY = r"(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)"
DAY = re.compile(r"\b(?:(?:el |este )?(?:\d{1,2} de "+MONTH+r"(?: de \d{4})?|(?:(?:pr[oó]ximo|siguiente|primer|[uú]ltimo) )?"
                 +WEEKDAY+r"(?: \d{1,2})?(?: de "+MONTH+r"(?: de \d{4})?| de la pr[oó]xima semana| que (?:entra|viene)| pr[oó]ximo)?)"
                 r"|pasado ma[ñn]ana|ma[ñn]ana|hoy|en (?:\d+|dos|tres|cuatro|cinco|seis|siete|ocho) d[ií]as)\b",re.I)
CLOCK = re.compile(r"\b(?:a las? )?(?:\d{1,2}:\d\d|(?:\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)"
                   r"(?: y (?:cuarto|media)| en punto)? de la (?:ma[ñn]ana|tarde|noche))\b|\bal mediod[ií]a\b",re.I)


def literal_slots(entry, found, intent):
    """Constrain BIO boundaries using surface evidence only. Preserve accented substrings."""
    text = entry["texto"]
    if intent=="dialogo.multiple":
        return found
    keys = SIGNATURES.get(intent,"cita").split()
    fields = {}
    for key,span in found:
        span=span.strip(' ,;:.?!¿¡"“”«»')
        if key in keys and span and span in text and len(span)>len(fields.get(key,"")):
            fields[key]=span
    if "hora" in keys:
        hit=CLOCK.search(text)
        if hit:
            fields["hora"]=hit[0]
    if "fecha" in keys:
        time_match=CLOCK.search(text)
        hits=[m for m in DAY.finditer(text) if not time_match or m.end()<=time_match.start() or m.start()>=time_match.end()]
        if len(hits)==1:
            fields["fecha"]=hits[0][0]
    for key,pattern in [
        ("frecuencia",r"\b((?:cada|todos los|todas las) (?:(?:dos|tres|cuatro|\d+) )?(?:d[ií]as?|semanas?|meses|mes|a[ñn]os?|"+WEEKDAY+r"))\b"),
        ("anticipacion",r"\b((?:un cuarto de hora|media hora|(?:\d+|una?|dos|tres|cinco|diez|quince|veinte|treinta) (?:minutos?|horas?|d[ií]as?))) antes\b"),
        ("canal",r"\b(whatsapp|telegram|SMS|correo electr[oó]nico|correo|llamada autom[aá]tica|mensaje de texto)\b"),
        ("hora_ambigua",r"\ba las? (\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?=\s*[,;.!?]|\s+para\b|$)"),
    ]:
        if key in keys:
            hit=re.search(pattern,text,re.I)
            if hit:
                fields[key]=hit[1]
    if "titulo_chat" in keys:
        m=re.search(r'[«“"]([^»”"]+)[»”"]',text) or re.search(
            r"\b(?:chat|hilo|conversaci[oó]n)(?: llamado| llamada)?[ :]+([A-ZÁÉÍÓÚÑ][^,;.!?]+?)(?=\s+c[aá]mbia|[,;.!?]|$)",text)
        if m:
            fields["titulo_chat"]=m[1]
    if "persona" in keys:
        m=re.search(r"\b(?:a|de|para|que|con|por) ([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?: [A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)\b",text)
        if m and not fields.get("persona") and m[1]!="Ari":
            fields["persona"]=m[1]
    if "lugar" in keys:
        match=re.search(r"\b(?:en|sede a|lugar a|lugar por) ((?:el |la )?(?:sala|edificio|oficina|caf[eé]|jard[ií]n|patio|sal[oó]n|consultorio|auditorio|hotel|plaza|local)\b[^.,;?!]*?)(?=[.,;?!]|$)",text,re.I)
        if match and not fields.get("lugar"):
            fields["lugar"]=match[1]
    if "motivo" in keys:
        matches=list(re.finditer(r"(?:\bpara |\bpor |\bcon el fin de |:\s*|\bque hay que )((?:[a-záéíóúñ]+[aei]r)\s+[^,;.!?]+?)(?=[,;.!?]|$)",text,re.I))
        if matches and not fields.get("motivo"):
            fields["motivo"]=matches[-1][1]
    if "cita" in keys:
        quoted=re.search(r'[«“"]([^»”"]+)[»”"]',text)
        if quoted and intent!="comentario.agregar":
            fields["cita"]=quoted[1]
        if "cita" in fields:
            value=fields["cita"]
            value=re.split(r"[,;?!]|\s+(?:ret[ií]ral[oa]|siga|ahora|an[oó]tal[oa]|por favor|de forma permanente|del calendario|ya no|porfa|gracias|todav[ií]a)\b",value,1,flags=re.I)[0]
            if value.strip():
                fields["cita"]=value.strip()
        if intent.startswith("recordatorio."):
            match=re.search(r"\b(?:de|para|sobre) ((?:[a-záéíóúñ]+[aei]r)\s+[^,;.!?]+?)(?=\s+(?:con|para) (?:media|una?|veinte|\d+)|[,;.!?]|$)",text,re.I)
            if match:
                fields["cita"]=match[1]
    return [(k,v) for k,v in fields.items() if v and v in text]


def scoped_domain(entry, found, masked, intent):
    """Scope cues must belong to the request rather than the proposed title."""
    raw=entry["texto"]
    text=normalize(raw)
    ctx=entry.get("contexto") or {}
    def cue(pattern):
        return bool(re.search(r"\b(?:"+pattern+r")\b",text))
    if re.match(r'^(?:agenda|crea|programa)\s+(?:una cita titulada )?["“«]',raw,re.I) and cue("modalidad"):
        if cue("sin hora"):
            return "cita.crear_fecha"
        if cue("todo el dia"):
            return "cita.crear_dia"
        if CLOCK.search(raw):
            return "cita.crear_hora"
    if cue("chat|conversacion|hilo") and not ctx and not cue("mi agenda|mis citas|calendario|despues|luego"):
        if cue(r"borr\w*|elimin\w*|quit\w*|suprim\w*|saca\w*|deshaz\w*"):
            return "chat.borrar"
        if cue(r"titulo|nombre|etiqueta|llam\w*|renombr\w*"):
            return "chat.renombrar"
    if cue(r"dos (?:instrucciones|cosas|acciones|encargos|tareas)|separa\w* (?:las|los)|una por una|uno por uno|una a la vez|en dos pasos"):
        return "dialogo.multiple"
    if cue(r"no autorizo|no permito|como esta|no quiero que") and not ctx and not cue(r"voz|audio|entren\w*|aprend\w*|dictado|microfono"):
        return "dialogo.negacion"
    if cue(r"aviso\w*|alerta\w*|recordatorio\w*|notificacion\w*") and cue("sms|correo|telegram|whatsapp|llamada automatica|mensaje de texto"):
        return "recordatorio.externo"
    if cue(r"ya (?:me )?(?:recibi|recibido|entregaron|enterado)|acuse|enterad[oa]|recibi|recepcion") and not ctx:
        return "asignacion.acusar"
    if ctx.get("tipo_actual")=="DATE_ONLY" and cue(r"pas\w*|muev\w*|recorr\w*|cambi\w*|nueva fecha"):
        return "cita.mover_fecha"
    if not ctx and not cue("cada|todos los|todas las|frecuencia|serie|se repita") and intent not in ("dialogo.multiple","dialogo.negacion"):
        if any(k=="hora_ambigua" for k,v in found) and not CLOCK.search(raw) and cue("a las|a la una"):
            return "cita.hora_ambigua"
        if "slotmotivo" in masked and "slotcita" in masked:
            if "slothora" in masked and "slotfecha" in masked:
                return "cita.crear_hora"
            if cue("dia entero|todo el dia|dia completo"):
                return "cita.crear_dia"
            if cue("sin hora|sin horario|solo fecha"):
                return "cita.crear_fecha"
            if "slotfecha" not in masked and "slothora" not in masked:
                return "cita.sin_fecha"
    return intent


ARTICLE = re.compile(r"\b(?:la|el|mi)\s+[\wáéíóúñ]+",re.I)
META = re.compile(r"^(?:la|el|mi) (?:tarea|asignacion|propuesta|recordatorio|aviso|alerta|notificacion|alarma|agenda|calendario|cuenta|historial|titulo|registro|sede|lugar|ubicacion|direccion|encargo|responsabilidad|fecha|hora|dia|mes|ano|pendiente|comentario|equipo|lista de responsables|peticion de cambio|solicitud de cambio|respuesta|nombre|chat|conversacion|permiso|microfono|informacion|detalle|motivo|cambio solicitado|asistencia|acceso|audiencia|revision de la propuesta|opcion|alternativa|horario)\b")
CUT = re.compile(r"[,;:?!¡¿.()]|\s+(?:por favor|porfa|hoy|mañana|pasado mañana|sin hora|todo el d[ií]a|cada|todos los|a las?|antes de|como|que|siga|quede|ahora|cambi[oó]|se mueve|ser[aá]|qued[oó]|coincide|se cruza|se empalma|de forma|del calendario|de mi agenda|en (?:mi|el) calendario|en mi agenda|entre mis|ya|para (?!la |el )|por (?!la |el )|con el fin|gracias|debe|al mediod[ií]a|sobre las|y|tambi[eé]n|sin (?:fijar|definir)|en \d|en el (?:sal[oó]n|edificio|jard[ií]n|local)|(?:este|el|la) (?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|pr[oó]ximo|\d+)|(?:ret[ií]ra|an[oó]ta|borra|canc[eé]la|cambia|m[aá]rca|mueve)l[ao])\b",re.I)


def noun_slots(entry, intent, found):
    text=entry["texto"]
    slots=dict(found)
    if "cita" in SIGNATURES.get(intent,"cita").split() and intent!="dialogo.multiple":
        quoted=re.search(r'[«“"]([^»”"]+)[»”"]',text)
        old=slots.get("cita","")
        if not quoted:
            options=[]
            for m in ARTICLE.finditer(text):
                part=text[m.start():]
                if DAY.match(part) or CLOCK.match(part) or META.search(normalize(part)):
                    continue
                value=CUT.split(part,1)[0].strip()
                if not 2<=len(value.split())<=9:
                    continue
                if len(value.split())==2 and value.split()[-1].isdigit():
                    continue
                if re.match(r"^(?:la|el|mi) (?:primera|otro|misma|mis|lo|nueva|un|una|tu|de|del|siguiente|otra|frase|contrario|idea|tarde|noche|manana)\b",normalize(value)):
                    continue
                if any(value==v for k,v in slots.items() if k!="cita"):
                    continue
                options.append(value)
            if options:
                first=options[0]
                if (not old or old in first or first in old or old==slots.get("lugar") or
                        re.search(r"\b(?:fecha|hora|sede|lugar|registro|ubicacion|direccion|datos)\b",normalize(old)) or
                        (text.find(first)<text.find(old) and (not ARTICLE.match(old) or ";" in text[:text.find(old)]))):
                    slots["cita"]=first
    if intent=="cita.compartir" and "persona" not in slots:
        family=re.search(r"\bmi (?:herman[ao]|mamá|papá|jef[ea]|soci[oa]|espos[oa]|pareja|asistente|hij[ao])\b",text,re.I)
        if family:
            slots["persona"]=family[0]
    if "motivo" in SIGNATURES.get(intent,"").split() and "motivo" not in slots:
        purpose=re.search(r"(?:[,;:]\s*(?:es )?|\bpara )([a-záéíóúñ]{3,}[aei]r\s+[^,;.!?]+)[.!?]?$",text,re.I)
        if purpose:
            slots["motivo"]=purpose[1]
    return list(slots.items()) if intent!="dialogo.multiple" else found

def bounded_slots(entry, intent, found):
    """Only repair missing or clipped titles. Keep case markers in detached complements."""
    if intent == "dialogo.multiple":
        return found
    text = entry["texto"]
    fields = dict(found)
    guessed = dict(noun_slots(entry, intent, found))
    for key in ("persona", "motivo"):
        if key not in fields and key in guessed:
            fields[key] = guessed[key]
    old = fields.get("cita", "")
    title = guessed.get("cita", "")
    if not intent.startswith("recordatorio.") and title:
        clipped = (title.startswith(old + " ") and len(title.split()) == len(old.split()) + 1
                   and re.search(r"[,;.!?]|$", text[text.find(title)+len(title):]).start() == 0)
        if not old or clipped or old == fields.get("lugar") or re.match(
                r"^(?:la sede|el lugar|la ubicacion|el registro) de ", normalize(old)):
            fields["cita"] = title
    if "cita" in fields:
        fields["cita"] = re.split(r"\s+de forma (?:permanente|definitiva)\b", fields["cita"], flags=re.I)[0]
    if "motivo" in SIGNATURES.get(intent, "").split():
        purpose = re.search(r"[,;:]\s*(?:es )?((?:para|por) [^,;.!?]+)[.!?]?$", text, re.I)
        if purpose and not DAY.search(purpose[1]) and not CLOCK.search(purpose[1]):
            fields["motivo"] = purpose[1]
    for key, prefix in (("lugar", "en "), ("persona", "la cuenta de ")):
        if fields.get(key) and prefix + fields[key] in text:
            fields[key] = prefix + fields[key]
    if "hora" in fields and re.fullmatch(r"a las? \d{1,2}:\d\d", fields["hora"]):
        fields["hora"] = fields["hora"].split()[-1]
    return [(k,v) for k,v in fields.items() if v and v in text]

# Alternative word order, conversational questions and contrastive negation.
SPOKEN = """
acceso.denegado|¿puedo ver a {n} {d} si no me dio permiso?|aunque no me vinculó, muéstrame lo de {n} {d}
agenda.buscar|¿en qué día puse {c}?|se me perdió {c}, ¿me ayudas a encontrarla?
agenda.consultar|{d}, ¿cómo traigo la agenda?|dime si estoy libre {d}
agenda.detalle|necesito el lugar y los datos de {c}|abre la ficha de {c}
agenda.papelera|¿todavía se puede rescatar {c} de la basura?|quiero ver si {c} está entre lo que borré
ari.valoracion|sobre {c}, ¿dónde te dejo una reseña?|me gustaría calificar cómo atendiste {c}
asignacion.acusar|{c}, notifica que ya estoy enterado|acusa de recibido el encargo para {c}
asignacion.completar|marca mi asignación de {c} como hecha|cumplí con lo que me tocaba de {c}
chat.borrar|ya no quiero tener la conversación «{a}», elimínala|limpia de mi historial el chat «{a}»
chat.renombrar|el título del hilo ahora debe ser «{a}»|a este chat le vamos a llamar «{a}»
cita.cancelar|suspende {c}, deja el registro|{c} no se va a llevar a cabo
cita.compartir|que {n} también pueda consultar {c}|{c}, dale visibilidad a {n}
cita.completar|da por concluida {c}|{c} ya se hizo, ciérrala
cita.crear_dia|{c}, {d}, jornada entera para {r}|reserva {d} completo para {c} a fin de {r}
cita.crear_fecha|anota {c} para {d} sin definir hora, para {r}|{d} va {c}, para {r}, el horario luego
cita.crear_hora|necesito {c}, {d} {t}, para {r}|¿me apartas {d} {t} para {c}? es para {r}
cita.editar_lugar|ahora {c} será en {l}|corrige dónde será {c}, queda en {l}
cita.eliminar|borra de plano {c}|{c}, quítala por completo de la agenda
cita.historial|¿cómo estaba antes {c}?|quiero ver el registro de cambios de {c}
cita.hora_ambigua|apúntame {c} {d} a las {h}, para {r}|a las {h} quiero {c} {d} para {r}
cita.mover_fecha|cambia el día de {c}, ahora queda {d}|{c} irá {d}, sigue sin hora
cita.mover_hora|ajusta el horario de {c} para {d} {t}|que {c} se recorra a {d} {t}
cita.privatizar|{c} que deje de ser compartida|quita a todos la visibilidad de {c}
cita.repetir|a partir de {d}, {c} va {f}|{c} se hará {f} empezando {d}
cita.sin_fecha|tengo que agendar {c} para {r}, todavía sin día|quiero {c}, es para {r}
comentario.agregar|añade la observación de {r} en {c}|{c}, deja una nota que diga {r}
comentario.leer|¿qué anotaron sobre {c}?|abre los comentarios de {c}
dialogo.aclarar_accion|quería ver lo de {c}...|sobre {c}, no sé cómo proceder
dialogo.corregir_fecha|me equivoqué de día, debe ser {d}|no, mejor que quede {d}
dialogo.corregir_hora|corrijo, empieza {t}|la fecha sí, pero la hora es {t}
dialogo.descartar|no sigas con la propuesta de {c}|cierra sin guardar el borrador de {c}
dialogo.elegir|la opción correcta está en {l}|selecciona {l}
dialogo.multiple|anota {c} {d} y también lee mis avisos|consulta mi día {d}, luego elimina {c}
dialogo.negacion|por nada vayas a quitar {c}|{c}, déjala tal cual, no procedas
dialogo.solapamiento|{c} {t} se empalma con otra, ¿qué hago?|hay conflicto con {c} {t}, revisa
equipo.asignar|agrega a {n} como responsable de {c}|{c} le toca a {n}
equipo.consultar|¿qué tiene agendado {n} {d}?|consulta la disponibilidad de {n} {d}
equipo.delegar|crea para {n} {c} {d} {t} para {r}|apunta {c} {d} {t} para {r} a nombre de {n}
equipo.responsables|{c}, ¿a cargo de quién quedó?|lista las personas responsables de {c}
equipo.retirar|a {n} quítale la responsabilidad de {c}|{c}, da de baja a {n} del equipo
recordatorio.cancelar|de {c} ya no me avises|quita la notificación que puse para {c}
recordatorio.consultar|¿qué alertas hay activas para {c}?|¿con qué anticipación me va a avisar de {c}?
recordatorio.crear|de {c} recuérdame {o} antes|pon una alarma con {o} de margen para {c}
recordatorio.externo|quiero que me llegue por {m} la alerta de {c}|avísame por {m} de {c}
solicitud.aprobar|responde que sí al cambio solicitado de {c}|dale luz verde a la solicitud de {c}
solicitud.horario|propón al dueño {d} {t} para {c}|manda una solicitud para pasar {c} a {d} {t}
solicitud.rechazar|responde que no a la petición de {c}|no acepto lo que proponen para {c}
solicitud.retirar|desiste de mi solicitud para {c}|echa atrás la petición que hice de {c}
voz.sin_consentimiento|no uses mi dictado para mejorar lo de {c}|prohíbo que entrenes con el audio de {c}
voz.sin_permiso|quiero dictar {c}, el micrófono está bloqueado|no habilité el micro y quiero hablar de {c}
"""


def spoken(train, seen):
    rng = random.Random(3920)
    examples = []
    grouped = defaultdict(list)
    for row in train:
        grouped[row["objetivo"]["intencion"]].append(row)
    for line in SPOKEN.strip().splitlines():
        intent, *patterns = line.split("|")
        for i in range(200):
            for attempt in range(500):
                row = rng.choice(grouped[intent])
                values = dict(row["objetivo"]["entidades_literales"])
                if intent == "dialogo.multiple":
                    values = dict(rng.choice(grouped["cita.crear_fecha"])["objetivo"]["entidades_literales"])
                if "cita" in values:
                    noun = rng.choice("la comida|la salida|el curso|la cita|la reunión|el evento|el taller|el viaje|la compra|la revisión|el trámite|la consulta|la prueba|la visita|el pago|el proyecto|la entrega|el festejo|la plática|el taller|el desayuno|el recorrido|la presentación|el partido|la junta|la sesión|la llamada|el servicio|el cambio".split("|"))
                    modifier = rng.choice("de fin de año|del negocio|de la escuela|de trabajo|con mi mamá|con el contador|anual|de los vecinos|en el centro|del seguro|de la sucursal|de la casa|con los socios|del local|de mi hijo|con la doctora|de la universidad|semanal|familiar|de los niños|de la empresa|de la oficina|del coche|del cliente|para el equipo|del turno de noche|de la próxima semana|de los viernes|de padres de familia|con la directora|del mes|del banco|del comité|de atención médica".split("|"))
                    values["cita"] = noun+" "+modifier
                text = patterns[i%len(patterns)].format(**{k:values.get(v) for k,v in KEYS.items()})
                text = rng.choice(["","", "a ver, ","porfis, ","oye Ari, ","nomás ","por favor, ","disculpa, ","échame la mano, "])+text
                if i%3==0:
                    text = text.rstrip(".?")+" "+rng.choice(["gracias","porfa","si puedes","por favor","ándale"])
                key = normalize(text)
                if intent=="dialogo.multiple":
                    values = {}
                assert "None" not in text and all(v in text for v in values.values()), intent
                if key not in seen:
                    break
            else:
                raise ValueError(intent)
            seen.add(key)
            examples.append(dict(id=f"spoken-{intent}-{i}",entrada=dict(texto=text, contexto=row["entrada"]["contexto"]),
                                 objetivo=dict(intencion=intent, entidades_literales=values)))
    return examples


def resolve_scope(entry, found, masked, intent):
    """Separate the requested operation from details in the event name."""
    raw = normalize(entry["texto"])
    context = entry.get("contexto") or {}
    def cue(pattern):
        return re.search(r"\b(?:"+pattern+r")\b", raw)
    if cue(r"no procedas|no hagas nada|no (?:vayas a |quiero que )(?:quites|borres|canceles|muevas|eliminar|quitar)") and not context:
        return "dialogo.negacion"
    if cue(r"puntua\w*|califica\w*|valora\w*|dar mi opinion|dejar\w* una resena") and cue("ayuda|respuesta|asistencia|servicio|ari|atendiste"):
        return "ari.valoracion"
    if cue("chat|conversacion|hilo") and cue(r"borr\w*|elimin\w*|suprim\w*") and not cue("despues|luego|agenda|calendario"):
        return "chat.borrar"
    if context.get("borrador") and not context.get("estado") and cue("mediodia|medianoche|hora correcta|equivoque de hora"):
        return "dialogo.corregir_hora"
    if context.get("tipo_actual") and cue(r"retira\w*|reitra\w*|quit\w*|revoc\w*|deje de|dej\w* de|ocult\w*|desactiv\w*") and cue("acceso compartido|visibilidad|compartir|compartida|acceso de todos"):
        return "cita.privatizar"
    if cue("responsable|responsabilidad|encargo|asignacion|a cargo|encargado|encargada") and any(k=="persona" for k,v in found):
        if cue(r"liber\w*|exclu\w*|desasign\w*|desvincul\w*|sac\w*|quit\w*|retir\w*|ya no|de baja|deje de"):
            return "equipo.retirar"
        if cue(r"design\w*|asign\w*|pon\w*|agreg\w*|nombr\w*"):
            return "equipo.asignar"
    if cue("dia completo|jornada completa|fecha completa|todo el dia|dia entero|bloquea la fecha") and DAY.search(entry["texto"]) and not context and intent != "dialogo.multiple":
        return "cita.crear_dia"
    if cue(r"aparte de|aprate de|ademas de") and cue(r"cancel\w*|borr\w*|muev\w*") and cue(r"dime|muestr\w*|consult\w*|revis\w*"):
        return "dialogo.multiple"
    if cue(r"localiz\w*|encuentr\w*|busc\w*") and not cue("lugar|direccion|sede|papelera|borrados|eliminados|chat|conversacion|hilo|avisos|recordatorios|comentarios") and not context and intent in ("agenda.detalle","agenda.consultar","dialogo.aclarar_accion"):
        return "agenda.buscar"
    if cue("que onda con|como le hago con|que hacemos con") and not context:
        return "dialogo.aclarar_accion"
    return intent


def canonical_slots(entry, intent, found):
    """Apply the training schema to clocks, place names and numeric dates."""
    fields = dict(bounded_slots(entry,intent,found))
    text = entry["texto"]
    if intent == "dialogo.multiple":
        return found
    if "hora" in fields and CLOCK.search(text):
        fields["hora"] = CLOCK.search(text)[0]
    if "lugar" in fields:
        fields["lugar"] = fields["lugar"].removeprefix("en ")
    if "fecha" in SIGNATURES.get(intent,"").split() and "fecha" not in fields:
        day = DAY.search(text)
        if day and not (CLOCK.search(text) and CLOCK.search(text).start()<=day.start()<CLOCK.search(text).end()):
            fields["fecha"] = day[0]
    if "cita" in fields:
        fields["cita"] = re.sub(r"\s+(?:de forma|entre mis|entre|y guarda)$","",fields["cita"],flags=re.I)
    return [(k,v) for k,v in fields.items() if v and v in text]


def contextual_prompt(intent, entry, fields):
    """Offline navigation hints. Never claim a read, consent or write."""
    if intent in ("dialogo.corregir_hora","dialogo.corregir_fecha") and (entry.get("contexto") or {}).get("borrador"):
        return "Revisa el nuevo horario en el borrador antes de confirmarlo."
    if intent == "agenda.consultar" and "fecha" in fields:
        return "Abre esa fecha en el calendario para consultar tus citas."
    if intent == "agenda.buscar" and "cita" in fields:
        return "¿En qué fechas quieres buscar esa cita?"
    return {
        "dialogo.negacion":"No haré cambios con esta instrucción.",
        "dialogo.descartar":"Para descartar el borrador, revisa la propuesta pendiente.",
        "dialogo.solapamiento":"¿Prefieres conservar esa hora o buscar otra sin cruce?",
        "dialogo.aclarar_accion":"¿Quieres consultar, crear o cambiar una cita?",
        "acceso.denegado":"Antes de consultar otra agenda, verifica tu acceso.",
        "equipo.responsables":"Revisa los responsables en el detalle de la cita.",
        "equipo.asignar":"Revisa la cita y la persona en Equipo antes de asignarla.",
        "recordatorio.consultar":"Consulta los avisos en Recordatorios.",
        "recordatorio.externo":"No puedo enviar ese aviso por un canal externo.",
        "voz.sin_permiso":"Puedes escribir tu solicitud sin activar el micrófono.",
        "voz.sin_consentimiento":"Puedes continuar sin autorizar el aprendizaje.",
        "cita.cancelar":"Revisa la cita antes de cancelarla. Cancelar conserva el registro.",
        "cita.eliminar":"Comprueba qué cita quieres eliminar y revisa el efecto antes de confirmar.",
        "cita.privatizar":"Revisa quién tiene acceso a la cita antes de cambiar la visibilidad.",
        "cita.compartir":"Revisa la visibilidad y los destinatarios antes de compartir la cita.",
        "cita.mover_fecha":"Revisa la nueva fecha y la cita original antes de confirmar.",
        "cita.mover_hora":"Revisa el nuevo horario y la cita original antes de confirmar.",
    }.get(intent)


def predicate(entry, found, masked, intent):
    """Prefer a scoped verb over topical words inside titles and names."""
    if not any(k in ("cita","titulo_chat") for k,_ in found):
        return intent
    text = re.sub(r"^(?:oye |ari |porfa |por favor |hola )+", "", masked)
    context = entry.get("contexto") or {}
    def has(pattern):
        return re.search(r"\b(?:"+pattern+r")\b",text)
    if has("luego|despues|aparte de|y tambien|sin permiso|sin acceso|no quiero|no borres|no canceles"):
        return intent
    if has("chat|conversacion|hilo") and has("slottitulo"):
        if has(r"borr\w*|elimin\w*|suprim\w*"):
            return "chat.borrar"
        if has(r"llam\w*|nombre|renombr\w*|titulo"):
            return "chat.renombrar"
    if intent in ("dialogo.multiple","dialogo.negacion","acceso.denegado") or context.get("borrador"):
        return intent
    if has("slotpersona") and has("slotcita"):
        if has(r"design\w*|asignale|asigna|encargale|encarga") and not has("slothora|slotfecha|slotmotivo"):
            return "equipo.asignar"
        if has(r"visibilidad|audiencia|acceso|compart\w*|pueda ver") and not has(r"quit\w*|retir\w*|revoc\w*|ocult\w*"):
            return "cita.compartir"
        if has("slothora") and has("slotfecha") and has("slotmotivo") and has(r"apuntale|agendale|programale|su calendario|su agenda|a nombre de"):
            return "equipo.delegar"
    if has("comentario|comentarios|nota|observacion") and has("slotmotivo|por escrito|escribe|agrega|anade|comenta|publica"):
        return "comentario.agregar"
    if has("recordatorios|avisos|notificaciones|alertas") and has(r"configurad\w*|activ\w*|cuales|cuantos|cuando|que tengo|hay"):
        return "recordatorio.consultar"
    if has(r"retir\w*|anul\w*|arrepent\w*") and has("lo que pedi|que pedi|mi peticion|mi solicitud|que solicite"):
        return "solicitud.retirar"
    if context.get("tipo_actual")=="TIMED" and has("slotfecha") and has("slothora") and has(r"quede|pasa\w*|muev\w*|cambi\w*|recorr\w*|ajust\w*"):
        return "cita.mover_hora"
    if has(r"localiz\w*|busca\w*|encuentr\w*") and not has(r"direccion|sede|ubicacion|lugar|papelera|borrad\w*|comentarios|avisos|chat|recordatorio\w*|eliminad\w*") and intent in ("agenda.detalle","dialogo.aclarar_accion"):
        return "agenda.buscar"
    return intent


def separate_fields(entry, intent, found):
    """Handle a title absorbed into an adjacent person or reason."""
    slots = dict(canonical_slots(entry,intent,found))
    if intent=="dialogo.multiple":
        return found
    text = entry["texto"]
    old = slots.get("cita","")
    if old and (old==slots.get("persona") or old in slots.get("motivo","")):
        for start in ARTICLE.finditer(text):
            part = text[start.start():]
            if DAY.match(part) or META.search(normalize(part)):
                continue
            name = re.split(r"[,;:?!¡¿.]|\s+(?:el \d|a las? |para |por |con el fin |en \d)",part,1,flags=re.I)[0].strip()
            if name and name not in (old,slots.get("persona")) and name not in slots.get("motivo",""):
                slots["cita"] = name
                break
    if old and "cita" in slots and slots["cita"]==old:
        before = text.partition(old)[0]
        route = re.search(r"\b((?:el|la) \w+ por )$",before,re.I)
        if route and ARTICLE.match(old) and not META.search(normalize(route[1])):
            slots["cita"] = route[1]+old
        tail = text.partition(old)[2]
        extra = re.match(r"((?: a (?:la|el) | fuera de )\w+)(?=[,;.!?]|$)",tail,re.I)
        if extra and intent not in ("cita.editar_lugar","cita.mover_fecha","equipo.asignar"):
            slots["cita"] += extra[1]
    return [(k,v) for k,v in slots.items() if v and v in text]


def speech_act(entry, found, masked, intent):
    """Resolve modality and explicit instructions before broad nouns."""
    raw = normalize(entry["texto"])
    context = entry.get("contexto") or {}
    def cue(pattern):
        return re.search(r"\b(?:"+pattern+r")\b",raw)
    if cue("audio|voz|microfono|dictado|hablado|hablada|hablar|dictar") and not cue("correo de voz"):
        if cue(r"consent\w*|entren\w*|aprend\w*|procesamiento|uso de (?:mi )?voz|no lo autorice|no autorizo|no uses"):
            return "voz.sin_consentimiento"
        if cue(r"bloque\w*|no (?:puedo|lo permite)|sin habilitacion|no habilit\w*|sin permiso|microfono"):
            return "voz.sin_permiso"
    if cue(r"sin que .*autoriz\w*|limite de acceso|sin (?:su |mi |el )?(?:permiso|vinculo|acceso)|no (?:me )?(?:dio|dieron) permiso"):
        return "acceso.denegado"
    if cue(r"separa\w*|por separado|sin combinar\w*|varias (?:cosas|acciones|instrucciones)|una (?:a la vez|por una)|cada (?:orden|solicitud|instruccion)"):
        return "dialogo.multiple"
    if cue(r"no (?:lleves|ejecutes|hagas|realices|apliques|sigas con) (?:a cabo|la instruccion|esa orden|lo que)|retiro mi (?:indicacion|orden)|sin efecto la (?:instruccion|orden)"):
        return "dialogo.negacion"
    if cue(r"solap\w*|empalm\w*|traslap\w*|se cruza|choque con|choca con|conflicto de horario|coincide con") and (context.get("borrador") or CLOCK.search(entry["texto"])):
        return "dialogo.solapamiento"
    if context.get("borrador") and not context.get("estado") and CLOCK.search(entry["texto"]):
        return "dialogo.corregir_hora"
    if cue(r"no (?:supongas|adivines)|hazme una pregunta|aclar\w* (?:la|mi) (?:accion|instruccion)|que quiero hacer|no se que (?:accion|hacer)"):
        return "dialogo.aclarar_accion"
    if cue("chats?|charla|conversacion|hilo") and not context:
        if cue(r"retir\w*|descart\w*|elimin\w*|borr\w*|suprim\w*"):
            return "chat.borrar"
        if cue(r"etiqueta|titulo|nombre|llam\w*|renombr\w*"):
            return "chat.renombrar"
    if intent in ("dialogo.multiple","dialogo.negacion","acceso.denegado") or context.get("borrador"):
        return intent
    if cue(r"notificacion|alerta|aviso|recordatorio|alarma|avisame|recuerdame"):
        if cue(r"correo de voz|por correo|por whatsapp|por telegram|por sms"):
            return "recordatorio.externo"
        if cue(r"busca|revisa|consulta|dime si|hay alguna|hay algun|tengo|cuando me") and not cue(r"quit\w*|elimin\w*|cancel\w*|apaga\w*|desactiva\w*"):
            return "recordatorio.consultar"
    if cue(r"lista de responsables|quien(?:es)? (?:son|esta|es|se encarga|tiene a cargo)|a cargo de quien|a quien le toca") and cue("responsables|responsable|a cargo|le toca|se encarga"):
        return "equipo.responsables"
    if cue(r"bajo el nombre de|queda a (?:nombre|cargo) de|pon\w* (?:a cargo|como responsable)|encargad[oa] sera"):
        return "equipo.asignar"
    if cue(r"que (?:compromisos|citas|eventos|actividades) tiene|disponibilidad de|agenda de (?:mi|la ingeniera|el ingeniero)") and not cue("sin permiso|sin acceso"):
        return "equipo.consultar"
    if cue(r"pendiente|mi tarea|mi encargo|mi asignacion|lo que me toca") and cue(r"resuelt\w*|resolvio|termine|finalice|hech[ao]|completado|cumpli"):
        return "asignacion.completar"
    if cue(r"se cumplio|se realizo|se llevo a cabo|ya termino|ya concluyo|como (?:hecha|realizada|concluida|terminada)"):
        return "cita.completar"
    if cue(r"libera (?:el|ese) (?:espacio|horario|bloque)|cambio (?:el|de) plan|no (?:se hara|tendra lugar|se realizara)"):
        return "cita.cancelar"
    if cue(r"ediciones anteriores|seguimiento de cambios|versiones|historial de (?:la cita|cambios)|cambios anteriores|quien (?:cambio|modifico|edito)"):
        return "cita.historial"
    if cue(r"punto de (?:reunion|encuentro)|en donde es|datos de la cita") and not cue("actualiza|cambia|modifica"):
        return "agenda.detalle"
    if cue(r"elementos (?:quitados|borrados|eliminados)|entre (?:lo|las|los) (?:que borre|eliminados|eliminadas|borrados|borradas)"):
        return "agenda.papelera"
    if cue(r"por titulo|por nombre|donde (?:apunte|anote|agende)") and not cue("chat|conversacion"):
        return "agenda.buscar"
    if cue(r"visibilidad|visible|acceso") and cue("a mi cuenta|solo para mi|nada mas yo|unicamente yo|solo yo|nadie mas"):
        return "cita.privatizar"
    if cue(r"publica|agrega|anade|deja|escribe") and cue("el detalle de|la observacion|un comentario|una nota que|una anotacion"):
        return "comentario.agregar"
    if not context and DAY.search(entry["texto"]):
        if cue(r"sin interrupciones|ocupado completo|dia (?:entero|completo)|no (?:agendes|pongas) nada durante|toda la jornada"):
            return "cita.crear_dia"
        if cue("con fecha|solo el dia|solo la fecha") and cue("nada mas|unicamente|sin hora|sin horario|solo fecha"):
            return "cita.crear_fecha"
        if cue(r"con ritmo|que vuelva|recurrente|semanalmente|mensualmente|cada (?:semana|mes|dia)|todos los|todas las"):
            return "cita.repetir"
    return intent


def complements(entry, intent, found):
    """Bound entity spans by semantic role and by clause, keeping original spelling."""
    if intent=="dialogo.multiple":
        return found
    text = entry["texto"]
    fields = dict(separate_fields(entry,intent,found))
    keys = SIGNATURES.get(intent,"cita").split()
    def match(key,pattern,flags=re.I):
        m = re.search(pattern,text,flags)
        if m:
            fields[key] = m[1].strip()
    if "hora" in keys:
        match("hora",r"\ba (?:las? )?(\d{1,2}:\d\d)\b")
        match("hora",r"(?<!a )\b(las \d{1,2}:\d\d)\b")
    if "fecha" in keys:
        match("fecha",r"\b((?:primer|segundo|tercer|cuarto|[uú]ltimo) "+WEEKDAY+r" de "+MONTH+r"|"+WEEKDAY+r" que sigue|hoy en la (?:tarde|noche|ma[ñn]ana))\b")
    if "lugar" in keys:
        match("lugar",r"\b(en (?:la |el )?(?:sala|sal[oó]n|consultorio|patio|oficina|torre|cl[ií]nica|mesa|edificio|jard[ií]n|caf[eé]|plaza|auditorio|m[oó]dulo|hotel)\b[^,;.!?]*)(?=[,;.!?]|$)")
    if "persona" in keys:
        match("persona",r"\b((?:mi (?:vecin[oa]|t[ií][oa]|herman[oa]|jef[ea]|compa[ñn]er[oa]|amig[oa])|(?:la|el) (?:ingenier[oa]|doctor[a]?|maestr[oa]|licenciad[oa])) [A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)\b",0)
        if "persona" not in fields:
            match("persona",r"\b(?:en|nombre de|tiene|a cargo de|responsable es) ([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)\b",0)
    if intent.startswith("chat.") and not re.search(r'["“«]',text):
        match("titulo_chat",r"\b(?:chats?|charla|hilo|conversaci[oó]n)(?: que se llama| llamado| llamada| por| a| como| con el nombre de|:)?\s+([A-ZÁÉÍÓÚÑ][^,;.!?]+)[.!?]?$",0)
    if intent=="cita.repetir":
        match("frecuencia",r"\b(cada d[ií]a \d{1,2}|los "+WEEKDAY+r"s?)\b")
    if intent.startswith("recordatorio."):
        match("cita",r"\b(?:para|ligada a|acerca de|recu[eé]rdame|sobre) ([a-záéíóúñ]+[aei]r\s+[^,;.!?]+?)(?= cada | con (?:media|una?|\d+)|[,;.!?]|$)")
        if intent=="recordatorio.crear":
            match("anticipacion",r"\b((?:una?|\d+|media|quince|veinte|treinta) (?:minutos?|horas?|d[ií]as?) antes|cada tercer d[ií]a|media ma[ñn]ana)\b")
        if intent=="recordatorio.externo":
            match("canal",r"\b((?:por|con|v[ií]a) (?:una )?(?:WhatsApp|SMS|Telegram|correo (?:de voz|electr[oó]nico)|llamada autom[aá]tica))\b")
    if "motivo" in keys:
        match("motivo",r"\b(?:porque es |es )(para [^,;.!?]+)[.!?]?$")
        match("motivo",r"\b(?:el detalle de|por) ([a-záéíóúñ]+[aei]r(?:le|les)? [^,;.!?]+)[.!?]?$")
    if "cita" in keys:
        match("cita",r"\b(?:relacionad[ao] con|en relaci[oó]n con|respecto a|acerca de|recepci[oó]n del encargo|ser[aá] |por )\s*((?:el|la|los|las) [^,;:.!?]+?)(?=\s+(?:el detalle de|con [A-ZÁÉÍÓÚÑ]|a mi cuenta|a partir de|para \d|con ritmo|el \d)|[,;:.!?]|$)",0)
        match("cita",r"\b(?:durante|por|para) ((?:la|el) [^,;.!?]+?)(?=[,;] por )")
        match("cita",r"\b((?:la|el) \w+ a la \w+)(?=[,;.!?]|$)")
        if "cita" in fields:
            fields["cita"] = re.split(r"\s+(?:entre los elementos|a la papelera|con fecha \d|para \d|al primer |con ritmo|mediante$)",fields["cita"],1,flags=re.I)[0]
    return [(k,v) for k,v in fields.items() if v and v in text]


def constrained(entry, found, masked, intent):
    """Distinguish a date reservation from splitting a compound command."""
    text = normalize(entry["texto"])
    if intent == "dialogo.multiple" and re.match(r"^(?:porfa |ari )?separa (?:el |la |para )?(?:\d+|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b", text):
        if re.search(r"\b(?:sin horario|sin hora|solo fecha)\b",text) and not re.search(r"\b(?:despues|luego|tambien)\b",text):
            return "cita.crear_fecha"
    if intent=="recordatorio.consultar" and "slotanticipacion" in masked and re.search(r"\b(?:pon\w*|program\w*|recuerdame|avisame|que me llegue|crea\w*|agrega\w*|configura)\b",text):
        return "recordatorio.crear"
    if intent=="recordatorio.consultar" and re.search(r"\b(?:deja de|ya no (?:me )?(?:avis\w*|quiero)|desactiva\w*|inhabilit\w*|desprogram\w*|suprime\w*|silencia\w*)\b",text):
        return "recordatorio.cancelar"
    if intent in ("equipo.asignar","equipo.responsables","asignacion.acusar") and re.search(r"\b(?:remueve|desmarca|desliga|quita|saca|retira|libera|excluye|da de baja|ya no)\b", text) and re.search(r"\b(?:responsable|encargo|asignacion|a cargo|equipo)\b",text):
        return "equipo.retirar"
    return intent


def boundaries(entry, intent, found):
    if intent=="dialogo.multiple":
        return found
    fields = dict(complements(entry,intent,found))
    text = entry["texto"]
    if intent=="cita.repetir":
        day=DAY.search(text,re.search(r"\b(?:desde|a partir de|empezando|comenzando)\b",text,re.I).end()) if re.search(r"\b(?:desde|a partir de|empezando|comenzando)\b",text,re.I) else None
        if day:
            fields["fecha"]=day[0]
    if intent=="dialogo.corregir_hora":
        standalone=re.search(r"\b(?:era|ser[aá]|son|queda) (las \d{1,2}:\d\d)",text,re.I)
        if standalone:
            fields["hora"]=standalone[1]
    if "cita" in fields:
        title = fields["cita"]
        title = re.split(r"\s+(?:como (?:cerrad[oa]|pendiente|terminad[oa])|a en |(?:mediante )?por (?:WhatsApp|SMS|correo|Telegram)|no choque con)",title,1,flags=re.I)[0]
        if title.startswith(("llaves ","compras ","clases ","cuentas ")) and "las "+title in text:
            title="las "+title
        if intent.startswith("recordatorio."):
            activity = re.search(r"\b(?:para|sobre|ligada a|de) ([a-záéíóúñ]+[aei]r [^,;.!?]+?)\s*[.!?]?$",text,re.I)
            if activity and not re.search(r"\b(?:antes|aviso|alerta|notificaci[oó]n|recu[eé]rdame|recordatorio|cada|minutos?|horas?)\b",activity[1],re.I):
                title=activity[1]
        elif intent.startswith("voz."):
            subject=re.search(r"\b(?:de voz|audio|dictado|grabaci[oó]n) (?:en|para|sobre|con) ((?:el|la|mi) [^,;.!?]+)",text,re.I)
            if subject:
                title=subject[1]
        elif intent=="dialogo.solapamiento":
            subject=re.search(r"\b((?:el|la) [^,;.!?]+?) (?:no )?(?:choque|se (?:cruce|empalme)|coincida) con\b",text,re.I)
            if subject:
                title=subject[1]
        elif intent=="cita.sin_fecha":
            subject=re.search(r"\b((?:la|el) \w+ a la \w+) como pendiente\b",text,re.I)
            if subject:
                title=subject[1]
        fields["cita"]=title.strip()
    return [(k,v) for k,v in fields.items() if v and v in text]


def veto(text):
    """Block direct denials even if a quoted name triggers an action classifier."""
    return bool(re.search(
        r"\b(?:no (?:quiero que |vayas a |quiero |me |la |lo |nos |se )*"
        r"(?:agend\w*|program\w*|cre(?:a|e)\w*|registr\w*|anot\w*|borr\w*|elimin\w*|"
        r"cancel\w*|modifi\w*|muev\w*|compart\w*|confirm\w*|ejecut\w*|guard\w*)|"
        r"ni se te ocurra|abstente de|evita (?:crear|borrar|agendar|modificar))\b",normalize(text)))


def surface_form(entry, intent, found):
    """Restore literal spans under the source annotation guidelines, before creating any draft."""
    if intent == "dialogo.multiple":
        return found
    text = entry["texto"]
    fields = dict(boundaries(entry,intent,found))
    if "hora" in fields:
        clock = CLOCK.search(text)
        if clock:
            fields["hora"] = clock[0]
    if "lugar" in fields:
        fields["lugar"] = fields["lugar"].removeprefix("en ")
    if "canal" in fields:
        fields["canal"] = re.sub(r"^(?:por|con|v[ií]a) (?:una )?", "", fields["canal"],flags=re.I)
    if "anticipacion" in fields:
        fields["anticipacion"] = fields["anticipacion"].removesuffix(" antes")
    if "cita" in fields:
        title = fields["cita"]
        tail = text.partition(title)[2]
        if re.search(r"\b(?:grupo|sal[oó]n|piso|equipo|turno|local|edificio|zona|proyecto|fase|clase|ruta|m[oó]dulo|serie|nivel|c[oó]digo|aula|curso|grado|bloque|taller|cliente|lote|pedido|expediente|caso|sala|mesa|sector|parte|plan|sesi[oó]n|evento|reuni[oó]n|cita)$",title,re.I):
            number=re.match(r"\s+(?:#\s*)?\d+[a-zA-Z]?\b(?!:|\s+de )",tail)
            if number:
                fields["cita"]=title+number[0]
    return [(k,v) for k,v in fields.items() if v and v in text]


def spelling_table():
    """Only unique internal transpositions of known vocabulary. Do not rewrite entities."""
    vocab = set(normalize(PATTERNS+" "+SPOKEN).split())
    vocab.update("""
    agenda agendar agéndame calendario calendarios evento eventos actividades actividad compromisos
    compromisos anteriores ingreso organizador encargado encargada encargados asignación asignaciones
    recepción recibido recibida enterado enterada resolver resuelto realizada atendida ocurrió
    terminado terminada finalizada cumplida entregada ocurrió indicar indicación información instrucción
    instrucciones corregir corregida compromiso propuesta propuestas pendientes guardes horario
    confirmar confirma revisa autorizar acceso denegar habilitar activa desactiva desactivar activado
    permiso autorizado computadora cuenta autorización permitido permitido mensajes comentarios
    seguimiento anterior siguiente primero segundo tercer completo completa todavía mañana durante
    documentos llevar llevará datos equipo retirar elimínalo eliminado eliminada eliminados eliminadas
    quitados quitadas quitar borrar cancelar cancela alertes alarmas avisos recordatorios alertas
    notificaciones notificación avísame etiqueta conversación conversaciones nombre cambiar configura
    responsable responsables historial edición detalles encuentra encontrar consulta recorre escribe
    agrega agregar entrega revisa aprueba apruebo acepto acepta efecto público archiva papelera
    asunto aplicar quiero puedo procede procedas modifica actualizado ocupada ocupados horario
    disponibilidad guardado detalles proyecto sistema modificar compartida compartir comparte general
    seguimiento tareas revisiones cita horario cancelación calendario aparta bloquea disponible
    reunión rechazo dictado micrófono consentimiento entrenamiento detenlo asistente respuesta
    """.split())
    known = {normalize(w) for w in vocab}
    table = defaultdict(set)
    for word in known:
        if len(word)<5 or not word.isalpha():
            continue
        for i in range(1,len(word)-2):
            variant=word[:i]+word[i:i+2][::-1]+word[i+2:]
            if variant not in known:
                table[variant].add(word)
    return {k:next(iter(v)) for k,v in table.items() if len(v)==1}


REPAIRS = spelling_table()


def repair(text):
    def replace(m):
        if not m[0][0].isalpha():
            return m[0]
        word = REPAIRS.get(normalize(m[0]))
        if not word or len(word)!=len(m[0]):
            return m[0]
        return word.capitalize() if m[0][0].isupper() else word
    return re.sub(r'["“«][^"”»]*["”»]|\b[^\W\d_]{5,}\b',replace,text)
