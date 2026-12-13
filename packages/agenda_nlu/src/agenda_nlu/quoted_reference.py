"""Explicit appointment titles. Never emit authority, confirmation, or an identifier."""
from pathlib import Path
import re
from .experimental_cli import preview_text, _preview_rules
from .scope_policy import rejects_request

CANCEL = re.compile(r'(?:por favor,?\s+)?cancel(?:a|ar)\s+(?:(?:la|mi)\s+(?:cita|reunión)\s+)?'
                    r'(?:«([^«»"\r\n;]+)»|"([^«»"\r\n;]+)")\s*[.!]?', re.I)


def cancellation_candidate(text: str, model: Path, *, preview=preview_text):
    """Pass a literal span to the backend only after agreement on a single command."""
    if not isinstance(text,str) or len(text)>512 or rejects_request(text):
        return None
    match = CANCEL.fullmatch(text.strip())
    if match is None:
        return None
    title = match[1] or match[2]
    if not title.strip() or title!=title.strip():
        return None
    def outside_title(value):
        # The title is a literal, including when it begins with an agenda verb.
        return _preview_rules(value[:match.start(1 if match[1] else 2)])
    result = preview(text.strip(),model,rules=outside_title)
    if result.steps or result.intents!=("CANCEL_EVENT",) or result.status not in ("missing_information","preview_only"):
        return None
    return dict(intent="CANCEL_EVENT",title=title)
