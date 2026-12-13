"""Use the fitted CRF without importing training dependencies."""
from .baselines import CrfBaselineConfig
from .bio_alignment import bio_ids_to_spans


def with_crf_entities(text, candidate, raw, tags):
    """Apply a verified CRF artifact to the supplied literal utterance."""
    import pycrfsuite
    from .baselines import _features, _validate_bio
    from .tokenizers import TokenSpan, _tokens
    tokens = tuple(TokenSpan(word,start,end,1) for word,start,end in _tokens(text,"word"))
    config = CrfBaselineConfig(1,2,3,.1,.1,40,True)
    model = pycrfsuite.Tagger()
    model.open_inmemory(raw)
    try:
        labels = model.tag([_features(tokens,i,config) for i in range(len(tokens))])
        _validate_bio(labels,frozenset(tags))
        entities = bio_ids_to_spans(text,tokens,[tags[t] for t in labels],tags)
    except ValueError:
        return candidate
    finally:
        model.close()
    return dict(candidate,entities=[dict(label=e.entity_type,start=e.start,end=e.end,text=text[e.start:e.end])
                                    for e in entities],entity_source="crf")
