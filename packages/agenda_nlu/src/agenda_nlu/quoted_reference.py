"""Explicit appointment titles. Never emit authority, confirmation, or an identifier."""
from pathlib import Path
import re
from .experimental_cli import preview_text, _preview_rules
from .scope_policy import rejects_request

_PLEASE = r'(?:por favor,?\s+)?'
_CANCEL = r'cancel(?:a|ar)'
_COMPLETE = r'(?:marca\s+como\s+(?:realizada|completada)|da\s+por\s+realizada|completa)'
_OBJECT = r'(?:la|mi)\s+(?:cita|reunión)'
_CONTENT = r'[^«»"“”\r\n;]+'
_LITERAL = rf'\s+(?:{_OBJECT}\s+)?(?:«({_CONTENT})»|"({_CONTENT})"|“({_CONTENT})”)\s*[.!]?'
CANCEL = re.compile(_PLEASE+_CANCEL+_LITERAL, re.I)
COMPLETE = re.compile(_PLEASE+_COMPLETE+_LITERAL, re.I)
_INCOMPLETE = re.compile(
    rf'{_PLEASE}(?:(?P<cancel>{_CANCEL})|{_COMPLETE})\s+{_OBJECT}'
    r'(?:\s+titulada(?:\s+[^«»"“”;\r\n]+)?)?\s*[.!]?', re.I)


def missing_title(text):
    """Unquoted dictation needs a separate literal title supplied or verified by the user."""
    match = _INCOMPLETE.fullmatch(text.strip())
    if match:
        action = 'cancelar' if match['cancel'] else 'marcar como realizada'
        return f'¿Cuál es el título exacto de la cita que quieres {action}?'
    return None


def completion_title(text):
    """Return the exact quoted title only for the bounded completion grammar."""
    if not isinstance(text, str) or len(text)>512 or rejects_request(text):
        return None
    match = COMPLETE.fullmatch(text.strip())
    if match is None:
        return None
    title = match[1] or match[2] or match[3]
    return title if title.strip() and title == title.strip() else None


def cancellation_candidate(text: str, model: Path, *, preview=preview_text):
    """Pass a literal span to the backend only after agreement on a single command."""
    if not isinstance(text,str) or len(text)>512 or rejects_request(text):
        return None
    match = CANCEL.fullmatch(text.strip())
    if match is None:
        return None
    title = match[1] or match[2] or match[3]
    if not title.strip() or title!=title.strip():
        return None
    def outside_title(value):
        # The title is a literal, including when it begins with an agenda verb.
        return _preview_rules(value[:match.start(next(i for i in (1,2,3) if match[i] is not None))])
    result = preview(text.strip(),model,rules=outside_title)
    if result.steps or result.intents!=("CANCEL_EVENT",) or result.status not in ("missing_information","preview_only"):
        return None
    return dict(intent="CANCEL_EVENT",title=title)
