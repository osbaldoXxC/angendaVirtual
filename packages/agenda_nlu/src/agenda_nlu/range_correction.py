"""Recover duplicated DATE votes only for a complete, ordered query interval."""
from datetime import date

from .source_corrections import _LITERAL, _MONTHS


def eligible_range(text, vote):
    family = "consulta_busqueda:02"
    if (vote.get("split")!="train" or vote.get("reviewed_by_human") is not False or
            vote.get("provenance",{}).get("template_family")!=family or
            vote.get("flags") or vote.get("intents")!=["QUERY_EVENTS"] or
            vote.get("votes",{}).get("rules")!=["QUERY_EVENTS"] or
            vote.get("votes",{}).get("template")!="QUERY_EVENTS"):
        return False
    match = _LITERAL[family][1].fullmatch(text)
    if not match:
        return False
    expected = []
    dates = []
    for role,value in match.groupdict().items():
        if role in ("DATE","END_DATE"):
            day,_,month,_,year = value.split()
            try:
                dates.append(date(int(year),_MONTHS[month],int(day)))
            except ValueError:
                return False
        expected.append(dict(action=0,label="DATE" if role=="END_DATE" else role,
                             value=value,start=match.start(role),end=match.end(role)))
    return len(dates)==2 and dates[0]<=dates[1] and vote.get("entities")==expected
