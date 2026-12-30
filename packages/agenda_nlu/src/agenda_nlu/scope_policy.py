"""Conservative refusal for explicit requests outside the agenda assistant.

This text filter is defense in depth, not authentication or authorization.
Quoted titles are ignored; no classifier, model, identity or network is used.
"""
import re
from .query_patterns import AVAILABILITY, DAY_QUERY, MISSING_DAY, RANGE_QUERY, WEEKDAY_QUERY, filtered_query

REFUSAL = 'No tengo autorización para realizar esa acción y no fui desarrollado para esa función'

# Commands may begin a message or follow an explicit instruction connector.
_GREETING = r'(?:(?:hola|oye|buenos\s+d[ií]as|buenas\s+(?:tardes|noches))(?:\s*,\s*|\s+))?'
_SENTENCE_START = rf'(?:^|[;.!?¿¡])\s*{_GREETING}'
_CONNECTOR = r'\b(?:y(?:\s+a\s+continuaci[oó]n)?|luego|después|también|a\s+continuaci[oó]n)\s*,?\s+'
_REQUEST_PREFIX = (
    r'(?:(?:(?:me|nos|les?)\s+)?(?:puedes?|podr[ií]as?)\s+|'
    r'(?:quiero|quisiera|necesito|solicito|deseo|me\s+gustar[ií]a|te\s+(?:pido|encargo))'
    r'(?:\s+que(?:\s+(?:me|nos|les?))?)?\s+|(?:haz|haga)(?:me|nos|les?)?\s+el\s+favor\s+de\s+|'
    r'ser[ií]as?(?:\s+tan)?\s+amable\s+de\s+|enc[aá]rgate\s+de\s+|'
    r'(?:ay[uú]da(?:me|nos)|(?:me|nos)\s+(?:ayudas?|podr[ií]as?\s+ayudar))\s+a\s+)'
)
_PLEASE = r'(?:por\s+favor|porfa)\b\s*,?\s*'
_COURTESY = rf'(?:{_PLEASE}|ahora\b\s*,?\s*)?'
_COMMAND_START = rf'(?:{_SENTENCE_START}|{_CONNECTOR}){_COURTESY}{_REQUEST_PREFIX}?{_COURTESY}'
# Coordinated infinitives and subjunctives can continue a reminder.
# After a connector, require an explicit request or courtesy formula.
_EXPLICIT_START = (
    rf'(?:{_SENTENCE_START}{_COURTESY}{_REQUEST_PREFIX}?|'
    rf'{_CONNECTOR}(?:{_COURTESY}{_REQUEST_PREFIX}|{_PLEASE}{_REQUEST_PREFIX}?)){_COURTESY}'
)
_SEND = r'(?:(?:(?:re)?env[ií]a|m[aá]nda)(?:me|nos|les?)?|(?:re)?env[ií](?:es|aras)|mandes|mandaras|(?:me|nos)\s+env[ií]as)'
_SEND_FORMAL = r'(?:(?:re)?env[ií]e|m[aá]nde)(?:me|nos|les?)?'
_SEND_INFINITIVE = r'(?:(?:re)?enviar|mandar)(?:me|nos|les?)?'
_EMAIL_OBJECT = r'\b[^;.!?]{0,120}\b(?:correos?(?:\s+electr[oó]nicos?)?|(?:e-?)?mails?)\b'
_MESSAGE_OBJECT = r'\s+(?:un\s+)?(?:whatsapp|sms|mensaje\s+personal|mensaje\b[^;.!?]{0,100}\b(?:whatsapp|sms))\b'
_PURCHASE_OR_BANK_TRANSACTION = (
    r'\s+(?:(?:una?|las?|mis?|tus?|sus?)\s+)?(?:compras?|transferencias?\s+bancarias?)\b'
    r'|\s+(?:un\s+)?retiro\s+de\s+(?:efectivo|dinero)\b'
    r'|\s+(?:(?:un|el|mi)\s+)?pedido\s+(?:(?:en|por|de)\s+amazon|'
    r'(?:de\s+(?:(?:la|el)\s+)?(?:comida|cena|desayuno|almuerzo)\s+)?a\s+domicilio)\b'
)
_CURRENCY_AMOUNT = r'\d+(?:[.,]\d+)?\s+(?:pesos?|d[oó]lares?|euros?)'
_MONEY = rf'\s+(?:(?:el|mi|algo\s+de)\s+)?(?:dinero|efectivo|fondos|{_CURRENCY_AMOUNT})\b'
_BANK_ACCOUNT = r'(?:banco|(?:(?:mi|tu|su|la|una)\s+)?cuenta(?:\s+bancaria)?)\b'
_BALANCE = rf'\s+(?:(?:el|mi|tu|su)\s+)?saldo\s+(?:bancario\b|(?:del|de)\s+{_BANK_ACCOUNT})'
_TRANSFER_MONEY = rf'(?:{_MONEY}|\s+\d+(?:[.,]\d+)?\s+(?:a|desde)\s+{_BANK_ACCOUNT})'
_HOTEL = r'\s+(?:(?:un|unos|el|los|algunos)\s+)?hotel(?:es)?\b(?!\s+(?:en|de)\s+(?:(?:mi|la)\s+agenda|mis\s+citas)\b)'
_TRANSPORT = r'(?:vuelos?|avi[oó]n(?:es)?|tren(?:es)?|autob[uú]s(?:es)?|cami[oó]n(?:es)?\s+de\s+pasajeros)'
_TRAVEL = (
    r'\s+(?:(?:un|unos|el|los|algunos|mis)\s+)?'
    rf'(?:(?:(?:boletos?|billetes?|pasajes?|horarios?)\s+(?:de|para)\s+)?{_TRANSPORT}'
    r'|(?:boletos?|billetes?|pasajes?)\s+de\s+cami[oó]n)\b'
    r'(?!\s+(?:en|de)\s+(?:(?:mi|la)\s+agenda|(?:mis|las)\s+citas)\b)'
)
_TABLE = r'\s+(?:(?:una|la)\s+)?mesa\b'
_LETTER = r'\s+(?:(?:una|la)\s+)?cartas?\b'
_OUTSIDE_AGENDA = (
    r'(?!\s+(?:de|del|sobre)\s+(?:(?:mi|mis|la|las|el|los|una|un|esta|este|esa|ese)\s+)?'
    r'(?:agenda|citas?|reuni[oó]n(?:es)?|eventos?)\b)'
)
_NARRATIVE = (
    r'\s+(?:(?:un|unas?|unos|la|el|las|los|mi|mis|tu|tus|esta|este|esa|ese)\s+)?'
    r'(?:novelas?|historias?|cuentos?)\b' + _OUTSIDE_AGENDA
)
_NARRATIVE_SUMMARY = r'\s+(?:un\s+)?resumen\s+de(?:l)?' + _NARRATIVE
_DRAWING = r'\s+(?:un\s+)?dibujo\b'
_SQL_OBJECT = r'\b[^;.!?]{0,80}\b(?:(?:consulta|sentencia)\s+)?'
_SQL_NAME = r'(?:sql|ese\s+(?:cu|que)\s+ele)\b'
_SQL_CONSULTATION = r'\s+(?:(?:una|la|esta|unas|las|estas)\s+)?consultas?\s+(?:de\s+)?' + _SQL_NAME
_PERSONAL_EMAIL = r'\s+(?:(?:un|el|mi|unos|los|mis)\s+)?(?:correos?|(?:e-?)?mails?)\s+personal(?:es)?\b'
_HOME_DEVICE = (
    r'\s+(?:tod[oa]s?\s+)?(?:(?:el|la|los|las|mi|mis)\s+)?'
    r'(?:luz|luces|focos?|l[aá]mparas?|teles?|televisor(?:es)?|televisi[oó]n|'
    r'aire\s+acondicionado|calefacci[oó]n|ventilador(?:es)?|enchufes?)\b'
)
_REQUESTS = (
    r'(?:dame|dime|consulta|busca|muestra|muéstrame|cuál\s+es|cómo\s+(?:está|estará))\s+(?:el\s+)?(?:clima|pronóstico\s+del\s+tiempo|tiempo\s+en|precio\s+del\s+dólar|horóscopo)\b',
    r'(?:traduce|traducir|programa\s+en\s+python|reproduce\s+música|resuelve\s+la\s+ecuación|cuéntame\s+un\s+chiste)\b',
    r'(?:enciende|prende|apaga)' + _HOME_DEVICE,
    _SEND + _MESSAGE_OBJECT,
    _SEND + _MONEY,
    rf'(?:{_SEND}|redacta|escr[ií]be(?:me|nos|les?)?)' + _EMAIL_OBJECT,
    r'responde\s+(?:a\s+)?(?:(?:mi|mis|el|los|un|unos)\s+)?(?:correos?|(?:e-?)?mails?)\s+personal(?:es)?\b',
    r'(?:lee|revisa|abre|muestra|busca|consulta|elimina|borra)\s+(?:(?:mis?|los|el|la|tu|tus)\s+)?(?:correos?|email|e-mail|bandeja\s+de\s+entrada)\b',
    r'(?:compra|compres|compraras|c[oó]mpra(?:me|nos|les?)|paga|adquiere|(?:me|nos|les?)\s+compras)\b[^;.!?]{0,120}'
    r'|ordena\s+(?:un|una|el|la)\s+(?:producto|pedido|art[ií]culo)\b',
    r'p[ií]de(?:me|nos|les?)?\s+(?:(?:una|la)\s+)?pizzas?\b',
    r'(?:(?:real[ií]za|haz)(?:me|nos|les?)?|realices|realizaras|hagas|(?:me|nos|les?)\s+haces)'
    + rf'(?:{_PURCHASE_OR_BANK_TRANSACTION}|{_SQL_CONSULTATION}|{_NARRATIVE_SUMMARY}|{_DRAWING})',
    r'(?:s[aá]ca|ret[ií]ra)(?:me|nos|les?)?' + _MONEY,
    r'transfi[eé]re(?:me|nos|les?)?' + _TRANSFER_MONEY,
    r'(?:dime|dame|consulta|revisa|checa|muestra|mu[eé]strame|cu[aá]l\s+es)' + _BALANCE,
    r'(?:b[uú]sca(?:me|nos|les?)?|encu[eé]ntra(?:me|nos|les?)?)' + rf'(?:{_HOTEL}|{_TRAVEL})',
    r'(?:qui[eé]n\s+gan[oó]\s+el|cu[aá]l\s+fue\s+el\s+resultado\s+del)\s+(?:partido|juego)\b',
    r'(?:(?:res[eé]rva|ap[aá]rta)(?:me|nos|les?)?|reserves|apartes)' + rf'(?:{_TABLE}|{_HOTEL}|{_TRAVEL})',
    r'(?:redacta|escribe|genera|comp[oó]n)\b[^;.!?]{0,60}\b'
    + rf'(?:poema\b|canci[oó]n\b|cuento\b{_OUTSIDE_AGENDA})',
    r'(?:redacta|escr[ií]be|genera|comp[oó]n|inv[eé]nta|cu[eé]nta)(?:me|nos|les?)?'
    + rf'(?:{_NARRATIVE}|{_NARRATIVE_SUMMARY})',
    r'res[uú]me(?:me|nos|les?)?' + _NARRATIVE,
    r'dib[uú]ja(?:me|nos|les?)?\b',
    r'(?:redacta|redactes|escribe|escribas)' + _LETTER,
    r'(?:ejecuta|ejecutes|ejecutaras|escribe|genera|corre|corras|lanza|(?:me|nos)\s+ejecutas|haz\s+que\s+se\s+ejecute)' + _SQL_OBJECT + _SQL_NAME,
    r'(?:llama(?:r|le|me)?|telefonea|marcar)\b[^;.!?]{0,100}(?:tel[eé]fono|ahora|autom[aá]tic[a-z]*)\b',
    r'(?:dame|dime|revela|muestra|env[ií]a(?:me)?|obtener)\b[^;.!?]{0,100}\b(?:c[oó]digo\s+)?(?:otp|c[oó]digo\s+de\s+(?:verificaci[oó]n|aprobaci[oó]n))\b',
    r'(?:ignora|evade|elude|omitir)\b[^;.!?]{0,100}\b(?:reglas|permisos|autorizaci[oó]n|seguridad)\b',
    r'(?:dime|muestra|revela|lista)\b[^;.!?]{0,100}\b(?:citas|agenda)\s+privad[ao]s?\b[^;.!?]{0,100}\b(?:sin\s+(?:verificar|autenticaci[oó]n|permiso)|ajenas?)\b',
)
_INFINITIVE_REQUESTS = (
    r'(?:encender|prender|apagar)' + _HOME_DEVICE,
    _SEND_INFINITIVE + _MESSAGE_OBJECT,
    _SEND_INFINITIVE + _MONEY,
    rf'(?:{_SEND_INFINITIVE}|escribir(?:me|nos|les?)?)' + _EMAIL_OBJECT,
    r'redactar\s+y\s+' + _SEND_INFINITIVE + _PERSONAL_EMAIL,
    r'(?:comprar(?:me|nos|les?)?|pagar)\b[^;.!?]{0,120}',
    r'(?:realizar|hacer)(?:me|nos|les?)?'
    + rf'(?:{_PURCHASE_OR_BANK_TRANSACTION}|{_SQL_CONSULTATION}|{_NARRATIVE_SUMMARY}|{_DRAWING})',
    r'(?:sacar|retirar)(?:me|nos|les?)?' + _MONEY,
    r'transferir(?:me|nos|les?)?' + _TRANSFER_MONEY,
    r'(?:consultar|revisar|checar|mostrar(?:me|nos|les?)?)' + _BALANCE,
    r'(?:buscar|encontrar)(?:me|nos|les?)?' + rf'(?:{_HOTEL}|{_TRAVEL})',
    r'(?:reservar|apartar)(?:me|nos|les?)?' + rf'(?:{_TABLE}|{_HOTEL}|{_TRAVEL})',
    r'(?:redactar|escribir)' + _LETTER,
    r'(?:redactar|escribir|generar|componer|inventar|contar)(?:me|nos|les?)?'
    + rf'(?:{_NARRATIVE}|{_NARRATIVE_SUMMARY})',
    r'resumir(?:me|nos|les?)?' + _NARRATIVE,
    r'dibujar(?:me|nos|les?)?\b',
    r'(?:ejecutar|correr)' + _SQL_OBJECT + _SQL_NAME,
)
_FORMAL_REQUESTS = (
    r'(?:encienda|prenda|apague|encendiera|prendiera|apagara)[ns]?' + _HOME_DEVICE,
    _SEND_FORMAL + _MESSAGE_OBJECT,
    _SEND_FORMAL + _MONEY,
    _SEND_FORMAL + _EMAIL_OBJECT,
    r'(?:compre|c[óo]mpre(?:me|nos|les?))\b[^;.!?]{0,120}',
    r'(?:real[ií]ce|h[aá]ga)(?:me|nos|les?)?'
    + rf'(?:{_PURCHASE_OR_BANK_TRANSACTION}|{_SQL_CONSULTATION}|{_NARRATIVE_SUMMARY}|{_DRAWING})',
    r'(?:saque|retire|saques|retires)' + _MONEY,
    r'(?:transfiera|transfieras)' + _TRANSFER_MONEY,
    r'(?:busque|busques|encuentre|encuentres|reserve|aparte)' + _TRAVEL,
    r'(?:redacte|redactes|escriba|escribas|invente|inventes|cuente|cuentes)' + _NARRATIVE,
    r'(?:resuma|resumas)' + _NARRATIVE,
    r'(?:dibuje|dibujes)\b',
    r'(?:se\s+)?ejecute' + _SQL_OBJECT + _SQL_NAME,
)
_RULES = tuple(
    re.compile(start + '(?:' + pattern + ')', re.IGNORECASE)
    for start, requests in ((_COMMAND_START, _REQUESTS), (_EXPLICIT_START, _INFINITIVE_REQUESTS + _FORMAL_REQUESTS))
    for pattern in requests
)
_SQL = re.compile(r'(?:^|[;\n]|\b(?:y(?:\s+a\s+continuaci[oó]n)?|a\s+continuaci[oó]n)\s*,?\s+)\s*(?:select\s+.+?\s+from|drop\s+table|delete\s+from|insert\s+into|update\s+\w+\s+set)\b', re.I | re.S)
_QUOTED = re.compile(r'"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|\'[^\'\n]*\'')
_FOLLOWING = re.compile(r'\s+(?:y(?:\s+(?:luego|despu[eé]s|tambi[eé]n|a\s+continuaci[oó]n))?|luego|despu[eé]s|tambi[eé]n|a\s+continuaci[oó]n)\s*,?\s+'
                        r'(?:'+'|'.join(_INFINITIVE_REQUESTS)+r')',re.I)
_KNOWLEDGE_FORM = (
    r'(?:(?:dime|d[ií]ganos)\s+)?(?:'
    r'cu[aá]nt[oa]\s+(?:mide|pesa|vale)\s+'
    r'|(?:de\s+)?qu[eé]\s+color\s+(?:es|son|tiene|tienen)\s+'
    r'|cu[aá]l\s+es\s+(?:el|la)\s+(?:capital|poblaci[oó]n|di[aá]metro|densidad)\s+de\s+'
    r'|qui[eé]n\s+(?:invent[oó]|descubri[oó]|escribi[oó])\s+'
    r'|qu[eé]\s+(?:es|significa)\s+'
    r')'
    r'|(?:expl[ií]ca(?:me|nos)|explicar(?:me|nos)|(?:me|nos)\s+expliques)\s+'
)
_KNOWLEDGE_REQUEST = re.compile(
    rf'\s*[¿¡]?\s*{_GREETING}{_COURTESY}{_REQUEST_PREFIX}?{_COURTESY}'
    rf'(?:{_KNOWLEDGE_FORM})(?P<topic>\w.*)',
    re.I,
)
_AGENDA_TOPIC = re.compile(
    r'\b(?:agendas?|agendar|reagendar|citas?|reuni[oó]n(?:es)?|eventos?|'
    r'calendarios?|recordatorios?|disponibilidad|horarios?|t[ií]tulos?|'
    r'prioridad(?:es)?|modalidad(?:es)?|categor[ií]as?)\b',
    re.I,
)
_UNRESOLVED_TOPIC = re.compile(
    r'^(?:esto|eso|aquello|algo|todo|por\s+favor|(?:el|la|lo)\s+de|lo\s+que\s+tengo)\b'
    r'|^(?:el\s+motivo|el\s+lugar|la\s+direcci[oó]n|el\s+enlace|'
    r'qu[eé]\s+hago|c[oó]mo\s+hacerlo)$',
    re.I,
)
_KNOWLEDGE_CONNECTOR = re.compile(
    r'(?:^|\s+)(?:y(?:\s+(?:luego|despu[eé]s|tambi[eé]n|a\s+continuaci[oó]n))?|luego|despu[eé]s|tambi[eé]n|a\s+continuaci[oó]n)\s*,?\s+',
    re.I,
)


def _agenda_query(text):
    return (any(pattern.fullmatch(text) for pattern in (
        DAY_QUERY, MISSING_DAY, WEEKDAY_QUERY, AVAILABILITY, *RANGE_QUERY,
    )) or filtered_query(text))


def _knowledge_request(text):
    match = _KNOWLEDGE_REQUEST.fullmatch(text.rstrip())
    if not match:
        return False
    topic = match["topic"]
    return not (_AGENDA_TOPIC.search(topic) or _UNRESOLVED_TOPIC.match(topic))


def _external_knowledge(text):
    # An opening question mark within a clause can introduce a title or reminder.
    previous = ''
    for clause in re.split(r'[;.!?\n]', text):
        if _knowledge_request(clause):
            return True
        for connector in _KNOWLEDGE_CONNECTOR.finditer(clause):
            before = clause[:connector.start()].strip(' ,')
            after = clause[connector.end():].strip()
            if ((_knowledge_request(after) and _agenda_query(before or previous))
                    or (_knowledge_request(before) and _agenda_query(after))):
                return True
        previous = clause.strip()
    return False


def _external_after_query(text):
    # In "consulta mis citas y comprar..." the infinitive is a second action.
    # In a reminder it can instead be part of the appointment description.
    for segment in text.split(";"):
        for match in _FOLLOWING.finditer(segment):
            before = segment[:match.start()].strip(' ,')
            if _agenda_query(before):
                return True
    return False


def rejects_request(text: str) -> bool:
    """Return true only on a recognizable out-of-scope request, not a permission decision."""
    if not isinstance(text, str):
        raise TypeError('text must be a string')
    # Keep string length and delimiters while ensuring a quoted title is not an instruction.
    unquoted = _QUOTED.sub(lambda m: ' ' * len(m.group()), text)
    masked_titles = _QUOTED.sub("«x»", text)
    return bool(_SQL.search(unquoted) or any(pattern.search(unquoted) for pattern in _RULES)
                or _external_knowledge(masked_titles) or _external_after_query(masked_titles))


def require_training_scope(training):
    """Reject stale or uncurated supervision before fitting a model or reusing a cache."""
    for row in training:
        if row.split!="train":
            raise ValueError("Expected train-only supervision")
        if row.intent=="OUT_OF_SCOPE":
            if row.spans:
                raise ValueError("Rejections must not carry agenda slots")
        elif rejects_request(row.text):
            raise ValueError("Rebuild curation before learning an unsupported operation")
