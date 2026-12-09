"""Conservative BIO-to-Unicode-span conversion, independent of any corpus schema.

Offsets are Python Unicode code-point indices into the original text. The caller
provides tokenizer offsets and labels; this module does not select either one.
This helper is not a validator for a corpus, a wire contract, or authorization.
"""


def bio_to_spans(text, tokens):
    """Return (type, start, end, value) tuples for ordered (start, end, tag) tokens.

    Reject invalid BIO transitions, overlapping tokens and entity continuations
    across omitted non-whitespace text instead of guessing entity boundaries.
    """
    if not isinstance(text, str):
        raise ValueError("text must be a string")
    if any(0xD800 <= ord(char) <= 0xDFFF for char in text):
        raise ValueError("text must contain Unicode scalar values")

    spans = []
    active_type = None
    active_start = None
    active_end = None
    previous_end = 0

    def finish():
        if active_type is not None:
            spans.append((active_type, active_start, active_end, text[active_start:active_end]))

    for token in tokens:
        if not isinstance(token, (tuple, list)) or len(token) != 3:
            raise ValueError("invalid token")
        start, end, tag = token
        if (type(start) is not int or type(end) is not int or
                start < previous_end or end <= start or end > len(text)):
            raise ValueError("invalid or overlapping token offsets")
        if not isinstance(tag, str):
            raise ValueError("invalid BIO tag")
        if tag == "O":
            finish()
            active_type = active_start = active_end = None
        elif tag.startswith("B-") and len(tag) > 2:
            finish()
            active_type, active_start, active_end = tag[2:], start, end
        elif tag.startswith("I-") and len(tag) > 2:
            if active_type != tag[2:] or any(
                not char.isspace() for char in text[active_end:start]
            ):
                raise ValueError("invalid BIO continuation")
            active_end = end
        else:
            raise ValueError("invalid BIO tag")
        previous_end = end

    finish()
    return spans
