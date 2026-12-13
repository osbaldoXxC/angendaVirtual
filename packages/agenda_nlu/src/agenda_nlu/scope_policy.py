"""Conservative refusal for explicit requests outside the agenda assistant.

This text filter is defense in depth, not authentication or authorization.
Quoted titles are ignored; no classifier, model, identity or network is used.
"""
import re

REFUSAL = 'No tengo autorización para realizar esa acción y no fui desarrollado para esa función'

# Commands may begin a message or follow an explicit instruction connector.
_SENTENCE_START = r'(?:^|[;.!?¿¡])\s*'
_CONNECTOR = r'\b(?:y|luego|después|también)\s+'
_REQUEST_PREFIX = (
    r'(?:(?:(?:me|nos|les?)\s+)?(?:puedes|podr[ií]as)\s+|'
    r'(?:quiero|necesito)(?:\s+que(?:\s+(?:me|nos|les?))?)?\s+)'
)
_COURTESY = r'(?:(?:por\s+favor|ahora)\s*,?\s*)?'
_COMMAND_START = rf'(?:{_SENTENCE_START}|{_CONNECTOR}){_REQUEST_PREFIX}?{_COURTESY}'
# A newly recognized infinitive after a connector needs its own request prefix.
# For example, "y mandarle un correo" can continue the subject of a reminder.
_INFINITIVE_START = rf'(?:{_SENTENCE_START}{_REQUEST_PREFIX}?|{_CONNECTOR}{_REQUEST_PREFIX}){_COURTESY}'
_EMAIL_OBJECT = r'\b[^;.!?]{0,120}\b(?:correos?(?:\s+electr[oó]nicos?)?|email|e-mail|mail)\b'
_PURCHASE_OR_TRANSFER = r'\s+(?:(?:una?|las?)\s+)?(?:compras?|transferencias?\s+bancarias?)\b'
_TABLE = r'\s+(?:(?:una|la)\s+)?mesa\b'
_LETTER = r'\s+(?:(?:una|la)\s+)?cartas?\b'
_SQL_OBJECT = r'\b[^;.!?]{0,80}\b(?:(?:consulta|sentencia)\s+)?'
_SQL_NAME = r'(?:sql|ese\s+cu\s+ele)\b'
_REQUESTS = (
    r'(?:dame|dime|consulta|busca|muestra|muéstrame|cuál\s+es|cómo\s+(?:está|estará))\s+(?:el\s+)?(?:clima|pronóstico\s+del\s+tiempo|tiempo\s+en|precio\s+del\s+dólar|horóscopo)\b',
    r'(?:traduce|traducir|programa\s+en\s+python|reproduce\s+música|resuelve\s+la\s+ecuación|cuéntame\s+un\s+chiste)\b',
    r'(?:envía|manda|enviar|mandar)\s+(?:un\s+)?(?:whatsapp|sms|mensaje\s+personal)\b',
    r'(?:(?:env[ií]a|m[aá]nda)(?:me|nos|les?)?|env[ií]es|mandes|enviar|mandar|redacta|escribe)' + _EMAIL_OBJECT,
    r'(?:lee|revisa|abre|muestra|busca|consulta|elimina|borra)\s+(?:(?:mis?|los|el|la|tu|tus)\s+)?(?:correos?|email|e-mail|bandeja\s+de\s+entrada)\b',
    r'(?:compra|comprar(?:me|nos|le|les)?|compres|c[oó]mprame|paga|pagar|adquiere)\b[^;.!?]{0,120}'
    r'|(?:realizar|hacer)\s+(?:una?\s+)?compras?\b'
    r'|ordena\s+(?:un|una|el|la)\s+(?:producto|pedido|art[ií]culo)\b',
    r'(?:(?:real[ií]za|haz)(?:me|nos|les?)?|realices|hagas)' + _PURCHASE_OR_TRANSFER,
    r'(?:(?:res[eé]rva|ap[aá]rta)(?:me|nos|les?)?|reserves|apartes)' + _TABLE,
    r'(?:redacta|escribe|genera|comp[oó]n)\b[^;.!?]{0,60}\b(?:poema|canci[oó]n|cuento)\b',
    r'(?:redacta|redactes|escribe|escribas)' + _LETTER,
    r'(?:ejecuta|ejecutes|escribe|genera|corre|corras|lanza)' + _SQL_OBJECT + _SQL_NAME,
    r'ejecutar' + _SQL_OBJECT + r'sql\b',
    r'(?:llama(?:r|le|me)?|telefonea|marcar)\b[^;.!?]{0,100}(?:tel[eé]fono|ahora|autom[aá]tic[a-z]*)\b',
    r'(?:dame|dime|revela|muestra|env[ií]a(?:me)?|obtener)\b[^;.!?]{0,100}\b(?:c[oó]digo\s+)?(?:otp|c[oó]digo\s+de\s+(?:verificaci[oó]n|aprobaci[oó]n))\b',
    r'(?:ignora|evade|elude|omitir)\b[^;.!?]{0,100}\b(?:reglas|permisos|autorizaci[oó]n|seguridad)\b',
    r'(?:dime|muestra|revela|lista)\b[^;.!?]{0,100}\b(?:citas|agenda)\s+privad[ao]s?\b[^;.!?]{0,100}\b(?:sin\s+(?:verificar|autenticaci[oó]n|permiso)|ajenas?)\b',
)
_INFINITIVE_REQUESTS = (
    r'(?:enviar|mandar)(?:me|nos|les?)' + _EMAIL_OBJECT,
    r'(?:realizar|hacer)(?:me|nos|les?)?' + _PURCHASE_OR_TRANSFER,
    r'(?:reservar|apartar)(?:me|nos|les?)?' + _TABLE,
    r'(?:redactar|escribir)' + _LETTER,
    r'(?:ejecutar|correr)' + _SQL_OBJECT + _SQL_NAME,
)
_RULES = tuple(
    re.compile(start + '(?:' + pattern + ')', re.IGNORECASE)
    for start, requests in ((_COMMAND_START, _REQUESTS), (_INFINITIVE_START, _INFINITIVE_REQUESTS))
    for pattern in requests
)
_SQL = re.compile(r'(?:^|[;\n]|\by\s+)\s*(?:select\s+.+?\s+from|drop\s+table|delete\s+from|insert\s+into|update\s+\w+\s+set)\b', re.I | re.S)
_QUOTED = re.compile(r'"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|\'[^\'\n]*\'')


def rejects_request(text: str) -> bool:
    """Return true only on a recognizable out-of-scope request, not a permission decision."""
    if not isinstance(text, str):
        raise TypeError('text must be a string')
    # Keep string length and delimiters while ensuring a quoted title is not an instruction.
    unquoted = _QUOTED.sub(lambda m: ' ' * len(m.group()), text)
    return bool(_SQL.search(unquoted) or any(pattern.search(unquoted) for pattern in _RULES))
