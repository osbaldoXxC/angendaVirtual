"""Verify the exact catalog approved solely for annotation and training."""
import hashlib
import json
from pathlib import Path

from .semantic_catalog import load_catalog

VERSION = '0.2.0-candidate'
CANONICAL_SHA256 = '34be7641aeaa6e1f6d64a82ff72140a3c64c0d7a8902c4d1993ee7e6036b56df'
ROOT = Path(__file__).resolve().parents[4]
DECISION = ROOT / 'docs/ml/DECISION-CATALOGO-ANOTACION-ENTRENAMIENTO.json'


def canonical_sha256(catalog):
    body = json.dumps(catalog, sort_keys=True, ensure_ascii=False, separators=(',', ':'),
                      allow_nan=False).encode('utf-8')
    return hashlib.sha256(body).hexdigest()


def verify(catalog, decision):
    """Reject any catalog or decision inconsistent with the owner's limited approval."""
    expected = dict(decision='approved_for_annotation_and_training_only', authority='explicit_owner_decision',
                    catalog_path='packages/agenda_nlu/src/agenda_nlu/semantic_catalog.json',
                    catalog_version=VERSION, catalog_status='candidate', canonical_sha256=CANONICAL_SHA256,
                    intent_count=28, entity_count=38, scope=['annotation', 'training'])
    if any(decision.get(k) != v for k, v in expected.items()):
        raise ValueError('Catalog decision does not match the limited approval')
    if (catalog.get('version') != VERSION or catalog.get('status') != 'candidate'
            or len(catalog.get('intents', {})) != 28 or len(catalog.get('entities', {})) != 38
            or canonical_sha256(catalog) != CANONICAL_SHA256):
        raise ValueError('Catalog is outside the approved inventory')
    return True


def verify_current():
    with DECISION.open(encoding='utf-8-sig') as source:
        decision = json.load(source)
    return verify(load_catalog(), decision)
