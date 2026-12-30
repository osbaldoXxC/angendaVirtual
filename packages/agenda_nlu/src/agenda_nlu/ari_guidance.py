"""Clarification only. Never return an action, user data or a permission."""
from functools import lru_cache
import hashlib
import io
import re
import unicodedata

from .owner_approval import local_directory

MODEL_SHA = "c7e850f1c408c8b54bb5171fd6b23898f2db866eac192dad8b51207f792f611f"
PROMPTS = {
    "cita.hora_ambigua": "¿A qué hora exacta? Puedes usar el formato de 24 horas.",
    "cita.sin_fecha": "¿Qué fecha quieres para la cita?",
    "dialogo.aclarar_accion": "¿Qué quieres cambiar y en qué cita?",
    "dialogo.multiple": "¿Qué instrucción prefieres revisar primero?",
    "dialogo.corregir_hora": "¿Qué cita quieres corregir y cuál es la nueva hora?",
    "dialogo.corregir_fecha": "¿Qué cita quieres corregir y cuál es la nueva fecha?",
    "agenda.buscar": "¿Cuál es el título de la cita y en qué fechas la buscamos?",
    "agenda.consultar": "¿Para qué fecha quieres consultar tu agenda?",
}


def normalize(text):
    plain = unicodedata.normalize("NFD", text.casefold()).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9]+", " ", plain).strip()


@lru_cache(maxsize=1)
def _load(path, modified_ns, size):
    """Optional lab artifact. Verify bytes before decoding non-pickle arrays."""
    with path.open("rb") as stream:
        raw = stream.read(3_000_001)
    if hashlib.sha256(raw).hexdigest() != MODEL_SHA:
        return None
    import numpy as np
    from sklearn.feature_extraction.text import TfidfVectorizer

    with np.load(io.BytesIO(raw), allow_pickle=False) as artifact:
        parts = []
        weights = artifact["weights"]
        offset = 0
        for i, (kind, ng) in enumerate((("word", (1, 2)), ("char_wb", (3, 5)))):
            terms = artifact[f"terms{i}"].tolist()
            vec = TfidfVectorizer(vocabulary=terms, analyzer=kind, ngram_range=ng,
                                  sublinear_tf=True, dtype=np.float32)
            vec.idf_ = artifact[f"idf{i}"]
            end = offset + len(terms)
            parts.append((vec, weights[:, offset:end].T))
            offset = end
        return artifact["names"], artifact["bias"], parts


def predict(path, normalized):
    # Only model parameters are reused. Never cache user text or predictions.
    stat = path.stat()
    model = _load(path, stat.st_mtime_ns, stat.st_size)
    if model is None:
        return None
    import numpy as np
    names, bias, parts = model
    scores = bias.copy()
    for vec, weights in parts:
        scores += (vec.transform([normalized]) @ weights)[0]
    # Fixed abstention heuristic. This margin is not a calibrated probability.
    if scores.max() - np.partition(scores, -2)[-2] < 2:
        return None
    return str(names[scores.argmax()])


def guidance(text):
    plain = normalize(text)
    phrase = re.sub(r"^(?:oye |hola )?(?:ari )?(?:porfa |por favor )?", "", plain)
    if re.fullmatch(r"no (?:la )?(?:borres|elimines) (?:solo |mejor |nada mas )?cancelala", phrase):
        return "¿Qué cita quieres revisar para cancelar sin eliminarla?"
    if re.fullmatch(r"no (?:la )?canceles (?:solo |mejor |nada mas )?(?:borrala|eliminala)", phrase):
        return "¿Qué cita quieres revisar para eliminar y qué impacto tendría?"
    if re.match(r"^(?:no (?:la |lo )?(?:borres|canceles|muevas|guardes|cambies)|mejor no)\b", phrase):
        return "¿Quieres dejar la cita como está o descartar un borrador pendiente?"
    if re.fullmatch(r"(?:quita|borra|cambia|mueve) (?:eso|esa|la otra|la de la tarde)", phrase):
        return "¿A qué cita te refieres y qué quieres hacer con ella?"
    if re.search(r"\b(?:tempranito|al ratito|al rato|en un ratito|ahorita|despues de comer)\b", phrase):
        return "¿A qué hora exactamente? Si prefieres, indica solo la fecha."
    if re.fullmatch(r"(?:checame|checa|revisa|pasame|ensename) (?:mi agenda|mis citas|mi calendario)(?: porfa)?", phrase):
        return "¿Qué día quieres consultar?"
    if re.match(r"^(?:quise decir|mejor para el|solo cambia el dia|perdon era)\b", phrase):
        return "¿Qué cita quieres corregir? Indica el título y el dato que cambia."
    if re.search(r"\b(?:y luego|y despues|y tambien) (?:borra|cancela|mueve|consulta|agenda|elimina)\b", phrase):
        return PROMPTS["dialogo.multiple"]
    if not phrase or "no" in phrase.split():
        return None
    try:
        return PROMPTS.get(predict(local_directory() / "ari-20000.npz", plain))
    except (ImportError, OSError, ValueError, KeyError):
        return None
