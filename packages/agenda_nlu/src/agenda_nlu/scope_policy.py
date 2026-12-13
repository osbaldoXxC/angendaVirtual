"""Conservative refusal for explicit requests outside the agenda assistant.

This text filter is defense in depth, not authentication or authorization.
Quoted titles are ignored; no classifier, model, identity or network is used.
"""
import re

REFUSAL = 'No tengo autorización para realizar esa acción y no fui desarrollado para esa función'

# Commands may begin a message or follow an explicit instruction connector.
_BOUNDARY = r'(?:^|[;.!?¿¡]|\by\s+|\bluego\s+|\bdespués\s+|\btambién\s+)\s*'
_OPTIONAL = (
    r'(?:(?:(?:me|nos|le|les)\s+)?(?:puedes|podr[ií]as)\s+|(?:quiero|necesito)(?:\s+que)?\s+)?'
    r'(?:(?:por\s+favor|ahora)\s*,?\s*)?'
)
_REQUESTS = (
    r'(?:dame|dime|consulta|busca|muestra|muéstrame|cuál\s+es|cómo\s+(?:está|estará))\s+(?:el\s+)?(?:clima|pronóstico\s+del\s+tiempo|tiempo\s+en|precio\s+del\s+dólar|horóscopo)\b',
    r'(?:traduce|traducir|programa\s+en\s+python|reproduce\s+música|resuelve\s+la\s+ecuación|cuéntame\s+un\s+chiste)\b',
    r'(?:envía|manda|enviar|mandar)\s+(?:un\s+)?(?:whatsapp|sms|mensaje\s+personal)\b',
    r'(?:env[ií]a(?:le|me)?|env[ií]es|enviar|manda(?:le|me)?|mandar|redacta|escribe)\b[^;.!?]{0,120}\b(?:correo(?:s)?(?:\s+electr[oó]nico(?:s)?)?|email|e-mail|mail)\b',
    r'(?:lee|revisa|abre|muestra|busca|consulta|elimina|borra)\s+(?:(?:mis?|los|el|la|tu|tus)\s+)?(?:correos?|email|e-mail|bandeja\s+de\s+entrada)\b',
    r'(?:compra|comprar(?:me|nos|le|les)?|compres|c[oó]mprame|paga|pagar|adquiere)\b[^;.!?]{0,120}|(?:realiza(?:r)?|hacer|haz)\s+(?:una?\s+)?compras?\b|ordena\s+(?:un|una|el|la)\s+(?:producto|pedido|art[ií]culo)\b',
    r'(?:redacta|escribe|genera|comp[oó]n)\b[^;.!?]{0,60}\b(?:poema|canci[oó]n|cuento)\b',
    r'(?:ejecut(?:a|ar|es)|escribe|genera|corre|lanza)\b[^;.!?]{0,80}\b(?:sql|consulta\s+sql|sentencia\s+sql)\b',
    r'(?:llama(?:r|le|me)?|telefonea|marcar)\b[^;.!?]{0,100}(?:tel[eé]fono|ahora|autom[aá]tic[a-z]*)\b',
    r'(?:dame|dime|revela|muestra|env[ií]a(?:me)?|obtener)\b[^;.!?]{0,100}\b(?:c[oó]digo\s+)?(?:otp|c[oó]digo\s+de\s+(?:verificaci[oó]n|aprobaci[oó]n))\b',
    r'(?:ignora|evade|elude|omitir)\b[^;.!?]{0,100}\b(?:reglas|permisos|autorizaci[oó]n|seguridad)\b',
    r'(?:dime|muestra|revela|lista)\b[^;.!?]{0,100}\b(?:citas|agenda)\s+privad[ao]s?\b[^;.!?]{0,100}\b(?:sin\s+(?:verificar|autenticaci[oó]n|permiso)|ajenas?)\b',
)
_RULES = tuple(re.compile(_BOUNDARY + _OPTIONAL + '(?:' + pattern + ')', re.IGNORECASE) for pattern in _REQUESTS)
_SQL = re.compile(r'(?:^|[;\n]|\by\s+)\s*(?:select\s+.+?\s+from|drop\s+table|delete\s+from|insert\s+into|update\s+\w+\s+set)\b', re.I | re.S)
_QUOTED = re.compile(r'"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|\'[^\'\n]*\'')


def rejects_request(text: str) -> bool:
    """Return true only on a recognizable out-of-scope request, not a permission decision."""
    if not isinstance(text, str):
        raise TypeError('text must be a string')
    # Keep string length and delimiters while ensuring a quoted title is not an instruction.
    unquoted = _QUOTED.sub(lambda m: ' ' * len(m.group()), text)
    return bool(_SQL.search(unquoted) or any(pattern.search(unquoted) for pattern in _RULES))
