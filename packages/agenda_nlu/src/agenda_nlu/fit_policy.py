"""Separate historical artifacts from fits with refusal-only supervision."""
import re
from hashlib import sha256

POLICY = "rejections-intent-only-v1"
_SUFFIX = r"(?:-r1(?:-[0-9a-f]{16})?)?"


def recurrent_name(fingerprint, baseline=None):
    suffix = "" if baseline is None else "-"+sha256(baseline.name.encode()).hexdigest()[:16]
    return "curated-"+fingerprint[:16]+"-r1"+suffix


def valid_recurrent(name, fingerprint=None):
    stem = "[0-9a-f]{16}" if fingerprint is None else re.escape(fingerprint[:16])
    return isinstance(name,str) and bool(re.fullmatch("curated-"+stem+_SUFFIX,name))


def entity_name(fingerprint):
    return "entities-"+fingerprint[:16]+"-r1"


def valid_entities(name, fingerprint):
    return name in ("entities-"+fingerprint[:16],entity_name(fingerprint))
