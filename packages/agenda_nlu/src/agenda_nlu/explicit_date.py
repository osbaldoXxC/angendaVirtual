"""Explicit civil dates only, with a year and no inferred context."""
from datetime import date
import re

MONTHS = ('enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre')
EXPLICIT_DATE_PATTERN = (r'(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\s+de\s+(?:'
                         + '|'.join(MONTHS) + r')\s+de\s+[0-9]{4})')


def explicit_date(value):
    if not isinstance(value, str) or not re.fullmatch(EXPLICIT_DATE_PATTERN, value, re.I):
        return None
    try:
        if '-' in value:
            return date.fromisoformat(value)
        day, _, month, _, year = value.lower().split()
        return date(int(year), MONTHS.index(month) + 1, int(day))
    except (ValueError, IndexError):
        return None
