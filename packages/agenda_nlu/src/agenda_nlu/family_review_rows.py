"""Build a private review form from out-of-family train predictions only."""
from collections import defaultdict
from hashlib import sha256
import math

from .active_learning import PURPOSE, REASONS, select
from .curation import checked, curate
from .pilot_cli import guide_version
from .scope_policy import rejects_request
from .semantic_refinement import refine
from .semantic_catalog import load_catalog


def family_payload(candidates, index, weak, development, scores, excluded, *, budget=32, evaluation=48):
    """Produce unsigned drafts and the same blind IDs as the established selector.

    Caller supplies the versioned partition digest separately. Scores are used
    only for train ranking and are never placed in the returned payload.
    """
    if (not all(isinstance(x, dict) for x in (candidates, index, weak, scores)) or
            not isinstance(development, list) or not isinstance(excluded, (set, frozenset)) or
            type(budget) is not int or not 0 <= budget <= 32 or
            type(evaluation) is not int or not 0 <= evaluation <= 48):
        raise ValueError('Invalid review inputs')
    development_by_id = {}
    for row in development:
        if not isinstance(row, dict) or row.get('split') != 'train' or not isinstance(row.get('id'), str):
            raise ValueError('Development must contain train records only')
        key = row['id']
        if key in development_by_id:
            raise ValueError('Duplicate development record')
        checked(row)
        development_by_id[key] = row
        if key in index:
            if index[key].get('split') != 'train':
                raise ValueError('Development crosses partitions')
            original = candidates.get(key)
            assignment = index[key]
            if (not isinstance(original, dict) or original.get('id') != key or
                    original.get('text') != row['text'] or assignment.get('group') != row['group'] or
                    assignment.get('text_sha256') != sha256(row['text'].encode('utf8')).hexdigest()):
                raise ValueError('Development original changed')
        if key not in scores:
            raise ValueError('Missing out-of-family score')
    catalog = load_catalog()
    for key, value in scores.items():
        # A score for a non-train original must never affect selection or payload.
        if key in index and index[key].get('split') != 'train':
            continue
        if key not in index and key not in development_by_id:
            raise ValueError('Unknown scored record')
        if (not isinstance(value, dict) or not isinstance(value.get('intent'), str) or
                value['intent'] not in catalog['intents'] or
                any(type(value.get(field)) not in (int, float) or not math.isfinite(value[field]) or
                    not 0 <= value[field] <= 1 for field in ('confidence','margin'))):
            raise ValueError('Invalid out-of-family score')
    buckets = defaultdict(list)
    for key, assignment in index.items():
        if assignment.get('split') != 'train' or key in excluded or key not in scores:
            continue
        row, item, score = candidates.get(key), weak.get(key), scores[key]
        if (not isinstance(row, dict) or row.get('id') != key or not isinstance(row.get('text'), str) or
                not isinstance(item, dict) or item.get('id') != key or item.get('split') != 'train' or
                not isinstance(assignment.get('group'), str) or not assignment['group'] or
                item.get('group') != assignment['group'] or item.get('text_sha256') != assignment.get('text_sha256') or
                sha256(row['text'].encode('utf8')).hexdigest() != assignment.get('text_sha256')):
            raise ValueError('Stale train source or weak annotation')
        corrected = development_by_id.get(key)
        if item.get('reviewed_by_human') is True or (corrected and corrected.get('reviewed_by_human') is True):
            continue
        intent, entities, reason = curate(row['text'], item)
        if corrected:
            # Earlier experiments may predate the current semantic quarantine.
            # Never use a withdrawn label to prefill a family review.
            corrected, _ = refine(corrected)
            if corrected is None:
                continue
            intent, entities = corrected['intent'], corrected['entities']
        elif reason == 'scope_rejection':
            intent, entities = 'OUT_OF_SCOPE', []
        if intent:
            flags = [flag for flag in item['flags'] if flag != 'multiple']
            if intent == 'OUT_OF_SCOPE':
                entities, flags = [], ['out_of_scope']
            draft = dict(intents=[intent], entities=[dict(e,action=0) for e in entities], flags=flags)
            split_required = False
        else:
            draft = {name:item[name] for name in ('intents','entities','flags')}
            split_required = 'split_required' in item['issues']
        target = [intent] if intent else item['intents']
        reasons = set(item['issues']) & REASONS
        if 'ambiguous' in item['flags']:
            reasons.add('ambiguous')
        if score['intent'] not in target:
            reasons.add('model_disagreement')
        if score['margin'] < .2 or score['confidence'] < .55:
            reasons.add('uncertain')
        if not reasons - {'rule_only'}:
            continue
        rejection = intent == 'OUT_OF_SCOPE' or rejects_request(row['text'])
        priority = sum(weight for name,weight in (('critical',4),('model_disagreement',3),
                       ('conflicting_votes',3),('ambiguous',2),('uncertain',1)) if name in reasons)
        tie = sha256(('ML02-blind-v1/'+key).encode()).hexdigest()
        buckets[assignment['group']].append((-int(rejection),-priority,tie,key,sorted(reasons),draft,split_required))
    layers = defaultdict(list)
    for bucket in buckets.values():
        for depth, entry in enumerate(sorted(bucket)):
            layers[depth].append(entry)
    active = [entry for depth in sorted(layers) for entry in sorted(layers[depth])][:budget]
    _, blind = select(candidates,index,weak,{},budget=0,evaluation=evaluation,reviewed=excluded)
    items = []
    for _,_,_,key,reasons,draft,split_required in active:
        row, assignment = candidates[key], index[key]
        items.append(dict(id=key,text=row['text'],sha=assignment['text_sha256'],group=assignment['group'],
                          reasons=reasons,blind=False,scenario=row['scenario_group'],draft=draft,
                          split_required=split_required))
    for key in blind:
        row, assignment = candidates[key], index[key]
        items.append(dict(id=key,text=row['text'],sha=assignment['text_sha256'],group=assignment['group'],
                          reasons=['blind'],blind=True,scenario='',draft=None,split_required=False))
    return dict(rows=items,catalog=catalog,version=guide_version(catalog),purpose=PURPOSE)
