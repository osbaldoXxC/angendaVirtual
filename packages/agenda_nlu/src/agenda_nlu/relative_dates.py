"""Shared literal Spanish relative days, without a clock or timezone."""
import re

_SINGULAR = r'(?:1\s+(?:d[ií]a|semana)|un\s+d[ií]a|una\s+semana)'
_PLURAL = r'(?:[2-9]|[1-9][0-9]{1,3}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+(?:d[ií]as|semanas)'
_QUANTITY = rf'(?:{_SINGULAR}|{_PLURAL})'
_FUTURE_AMOUNT = rf'(?:dentro\s+de|en)\s+{_QUANTITY}'
_PAST_AMOUNT = rf'hace\s+{_QUANTITY}'
FUTURE_RELATIVE_PATTERN = rf'(?:pasado\s+ma[ñn]ana|ma[ñn]ana|hoy|{_FUTURE_AMOUNT})'
QUERY_RELATIVE_PATTERN = rf'(?:{FUTURE_RELATIVE_PATTERN}|anteayer|ayer|{_PAST_AMOUNT})'
_WORDS = dict(zip(('dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce'),range(2,13),strict=True))


def relative_offset(expression):
    """Return signed whole days for a valid literal; None means unrecognized."""
    if not isinstance(expression,str):
        return None
    value = ' '.join(expression.casefold().split())
    if not re.fullmatch(QUERY_RELATIVE_PATTERN,value,re.I):
        return None
    fixed = {'hoy':0,'ayer':-1,'anteayer':-2,'mañana':1,'manana':1,
             'pasado mañana':2,'pasado manana':2}
    if value in fixed:
        return fixed[value]
    words = value.split()
    quantity, unit = words[-2:]
    amount = 1 if quantity in ('un','una') else _WORDS.get(quantity)
    if amount is None:
        amount = int(quantity)
    return amount * (7 if unit.startswith('semana') else 1) * (-1 if words[0]=='hace' else 1)
