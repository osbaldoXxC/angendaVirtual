"""Compare literal spans from separately fitted decoders. Never assign human review."""
from collections import Counter

from .semantic_catalog import load_catalog


def combine(text, outputs, policy):
    """Use the base decoder only where a contextual fit agrees, or pool all three."""
    if policy not in {"base_supported","majority","unanimous"} or len(outputs)!=3:
        raise ValueError("Expected three decoders and a known policy")
    if not isinstance(text,str) or not 0<len(text)<=512:
        raise ValueError("Invalid text")
    catalog = load_catalog()
    intent = outputs[0]["intent"]
    if intent not in catalog["intents"] or any(
            r["intent"]!=intent or r["status"]!="experimental_candidate" for r in outputs):
        raise ValueError("Classifier mismatch")
    result = dict(status="experimental_candidate",intent=intent,entities=[])
    votes = Counter()
    primary = set()
    usable = 0
    for index, output in enumerate(outputs):
        entities = output["entities"]
        if intent=="OUT_OF_SCOPE" or output.get("entity_source")!="crf":
            if entities:
                raise ValueError("Unexpected entities in abstention or refusal")
            continue
        usable+=1
        cursor = 0
        for entity in entities:
            start,end,label = entity["start"],entity["end"],entity["label"]
            if (type(start) is not int or type(end) is not int or label not in catalog["entities"] or
                    not cursor<=start<end<=len(text) or text[start:end]!=entity["text"]):
                raise ValueError("Invalid literal span")
            votes[(start,end,label)] += 1
            cursor = end
        if index==0:
            primary = set(votes)
    if intent=="OUT_OF_SCOPE":
        return result
    quorum = 3 if policy=="unanimous" else 2
    if usable<quorum or (policy=="base_supported" and outputs[0].get("entity_source")!="crf"):
        return result
    agreed = sorted(span for span,n in votes.items()
                    if n>=quorum and (policy!="base_supported" or span in primary))
    # Never count a complete disagreement as a successful empty extraction.
    if votes and not agreed:
        return result
    return dict(result,entity_source="crf",entities=[
        dict(start=start,end=end,label=label,text=text[start:end]) for start,end,label in agreed])
