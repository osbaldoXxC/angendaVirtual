"""Token cues shared across numeric and written dates and explicit field delimiters."""
import re

from .phrase_features import phrase_features


def interval_features(text,tokens,intent,times):
    result = phrase_features(text,tokens,intent,times)
    words = [t.text.casefold() for t in tokens]
    previous, cue = None, None
    for i,timing in enumerate(times):
        edge = timing.get("temporal_absolute") or timing.get("temporal_relative")
        if not edge:
            continue
        if edge in ("start","single"):
            bridge = words[previous+1:i] if previous is not None else []
            if bridge and bridge[-1]=="el":
                bridge = bridge[:-1]
            linked = len(bridge)==1 and bridge[0] in ("al","hasta","a","y")
            cue = "linked" if linked else "other"
        result[i].update(day_sequence=cue,sequence_edge=cue+"/"+edge,
                         day_context=intent+"/"+cue+"/"+edge)
        if edge in ("end","single"):
            previous=i

    # Use lexical separators only. Neither the catalogue nor example spans
    # are available when generating these features for new utterances.
    stops = {"para","en","modalidad","dirección","direccion","motivo","lugar","con",
             "desde","hasta","y",",",";",".","?","!"}
    start = 0
    while start<len(tokens):
        if words[start] not in stops or times[start]["temporal_quoted"]=="yes":
            start+=1
            continue
        end=start+1
        while end<len(words) and words[end] not in stops and times[end]["temporal_quoted"]=="no":
            end+=1
        right=words[end] if end<len(words) and words[end] in stops else "$"
        pair=words[start]+"/"+right
        for j in range(start+1,end):
            border="first" if j==start+1 else "inside"
            result[j].update(delimiters=pair,delimited_edge=pair+"/"+border,
                             clause_start=words[start]+"/"+border,clause_last=j==end-1)
        start=end
    return result


_QUOTED = re.compile(r'"[^"\r\n]+"|«[^»\r\n]+»|“[^”\r\n]+”')


def bounded_features(text,tokens,intent,times):
    """Make variations in quote style and content words share lexical boundaries."""
    result=interval_features(text,tokens,intent,times)
    masked=_QUOTED.sub(lambda m:" "*len(m.group()),text)
    quotes=list(_QUOTED.finditer(text))
    paired=bool(re.search(r"\bpara\s+.+\s+en\s+.+\s+modalidad\b",masked,re.I))
    for i,token in enumerate(tokens):
        part=result[i]
        for quote in quotes:
            if quote.start()<=token.start and token.end<=quote.end():
                punctuation=token.start==quote.start() or token.end==quote.end()
                edge="delimiter" if punctuation else "first" if token.start==quote.start()+1 else "inside"
                result[i]=dict(quote_edge=edge,conditioned_quote=intent+"/"+edge,
                               is_quote_delimiter=punctuation,is_quote_content=not punctuation)
                break
        if part is not result[i]:
            continue
        if paired and part.get("delimiters") in ("para/en","en/modalidad"):
            result[i]=dict(frame_edge=part["delimited_edge"],frame_last=part["clause_last"],
                           bounded_phrase=part["delimiters"],bounded_action=intent+"/"+part["delimited_edge"])
        elif paired and token.text.casefold() in ("para","en","modalidad"):
            result[i]=dict(frame_marker=token.text.casefold(),separator=True)
        elif quotes and token.end<=quotes[0].start() and not text[token.end:quotes[0].start()].strip():
            part["before_quote"]=True
    return result
