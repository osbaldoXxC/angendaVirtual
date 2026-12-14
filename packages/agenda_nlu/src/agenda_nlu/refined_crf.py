"""Train the established BIO CRF on explicitly supplied train records only."""
from .baselines import BioCrfBaseline, BioTrainingExample, CrfBaselineConfig
from .bio_alignment import spans_to_bio_ids
from .semantic_catalog import load_catalog
from .tokenizers import TokenSpan, _tokens
from .weak_training import Record


def train_crf(training):
    """Fit a local CRFsuite model and return its native bytes, without pickle."""
    if not isinstance(training, list) or not training:
        raise ValueError('Expected a nonempty list of training records')
    catalog = load_catalog()
    tags = {'O': 0}
    for label in sorted(catalog['entities']):
        for prefix in ('B-', 'I-'):
            tags[prefix + label] = len(tags)
    names = {value: name for name, value in tags.items()}
    ids, examples = set(), []
    for row in training:
        if (not isinstance(row, Record) or row.split != 'train' or
                any(not isinstance(value, str) or not value.strip() or value != value.strip()
                    for value in (row.id, row.text, row.group, row.intent, row.source)) or
                len(row.text) > 512 or row.intent not in catalog['intents'] or row.id in ids or
                not isinstance(row.spans, tuple) or (row.intent == 'OUT_OF_SCOPE' and row.spans)):
            raise ValueError('Invalid or duplicate training record')
        ids.add(row.id)
        if row.intent == 'OUT_OF_SCOPE':
            continue
        tokens = tuple(TokenSpan(word, start, end, 1) for word, start, end in _tokens(row.text, 'word'))
        if not tokens:
            raise ValueError('Training text must contain tokens')
        bio = spans_to_bio_ids(row.text, tokens, row.spans, tags)
        examples.append(BioTrainingExample('train', row.text, tokens, tuple(names[index] for index in bio)))
    if not examples:
        raise ValueError('No usable entity training records')
    model = BioCrfBaseline(CrfBaselineConfig(1, 2, 3, .1, .1, 40, True), frozenset(tags))
    model.fit_train(examples)
    return model.native_bytes()
