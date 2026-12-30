"""Use the fitted CRF without importing training dependencies."""
from .baselines import CrfBaselineConfig
from .bio_alignment import bio_ids_to_spans


def with_crf_entities(text, candidate, raw, tags, *, profile=None):
    """Apply a verified CRF artifact to the supplied literal utterance."""
    import pycrfsuite
    from .baselines import _features, _validate_bio
    from .tokenizers import TokenSpan, _tokens
    if profile is not None:
        from .context_entities import PROFILES, extract
        if profile not in PROFILES:
            raise ValueError("Unknown entity extractor")
    if candidate.get("intent")=="OUT_OF_SCOPE":
        return dict(candidate,entities=[])
    model = pycrfsuite.Tagger()
    model.open_inmemory(raw)
    try:
        if profile:
            entities = extract(model,text,candidate["intent"],tags,profile=profile)
        else:
            tokens = tuple(TokenSpan(word,start,end,1) for word,start,end in _tokens(text,"word"))
            config = CrfBaselineConfig(1,2,3,.1,.1,40,True)
            labels = model.tag([_features(tokens,i,config) for i in range(len(tokens))])
            _validate_bio(labels,frozenset(tags))
            entities = bio_ids_to_spans(text,tokens,[tags[t] for t in labels],tags)
    except ValueError:
        return candidate
    finally:
        model.close()
    return dict(candidate,entities=[dict(label=e.entity_type,start=e.start,end=e.end,text=text[e.start:e.end])
                                    for e in entities],entity_source="crf")
