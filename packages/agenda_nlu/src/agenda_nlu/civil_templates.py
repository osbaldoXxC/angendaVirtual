"""Train-only, deterministic civil entity expansion from explicit templates."""
from hashlib import sha256
import re
from unicodedata import normalize

from .civil_candidate import civil_candidate
from .curation import checked
from .weak_training import Record

SOURCE='synthetic_civil_v1'
METHOD='civil-template-es-v1'
MULTI='civil-template-es-v2'
SHORT='civil-short-title-es-v1'
_TITLES=('muestra artesanal de vitrales','carpintería creativa','archivo fotográfico','cerámica decorativa',
         'dibujo botánico','inventario textil','cartografía urbana','ensayo instrumental de marimba',
         'encuadernación manual','mosaicos venecianos','tintes vegetales','modelado escultórico')
_SHORT_TITLES=('Aerografía','Filigrana','Herbario','Litografía','Tapicería','Grabado',
               'Orfebrería','Sastrería','Topografía','Caligrafía','Cestería','Xilografía')
_REASONS=('revisar material','preparar documentos','ordenar muestras','evaluar bocetos',
          'organizar piezas','revisar láminas','preparar herramientas','clasificar objetos')
_PLACES=('oficina','estudio','biblioteca','taller','salón','archivo','recepción','auditorio')
_LONG_PLACES=('sala de exposiciones','estudio norte','biblioteca municipal','taller de la escuela',
              'salón de actos','archivo regional','recepción del edificio','auditorio mayor')
_VERBS=('Agenda','Crea','Programa')


def _digest(value):
    return sha256(value.encode('utf-8')).hexdigest()


def _key(value):
    return ' '.join(normalize('NFKC',value).casefold().split())


def _validated(training):
    if not isinstance(training,list) or any(not isinstance(row,Record) or row.split!='train' for row in training):
        raise ValueError('Expected only training records')
    ids=set()
    for row in training:
        if (not row.id or row.id in ids or not row.group or not row.text or not row.text.strip() or
                not row.source or not row.intent or not isinstance(row.spans,tuple)):
            raise ValueError('Invalid training metadata')
        ids.add(row.id)
        entities=[]
        for span in row.spans:
            if (type(span.start) is not int or type(span.end) is not int or
                    not 0<=span.start<span.end<=len(row.text)):
                raise ValueError('Invalid training span')
            entities.append(dict(label=span.entity_type,start=span.start,end=span.end,
                                 value=row.text[span.start:span.end]))
        checked(dict(id=row.id,group=row.group,text=row.text,split='train',intent=row.intent,
                     entities=entities,source=row.source,reviewed_by_human=False))


def _render(verb,index,kind,*,multi=False,short=False):
    # Pieces are the source of offsets and labels; the model is only a cross-check.
    if multi and short:
        raise ValueError('Short and multiword variants are separate')
    pieces=[]
    def literal(value): pieces.append((None,value))
    def entity(label,value): pieces.append((label,value))
    titles=_SHORT_TITLES if short else _TITLES
    literal(verb+(' ' if short else ' «'))
    entity('EVENT_TITLE',titles[index if kind=='range' else index+8])
    literal(' ' if short else '» ')
    if kind=='range':
        literal('del '); entity('DATE',f'2029-04-{index+1:02d}'); literal(' al ')
        entity('END_DATE',f'2029-04-{index+2:02d}'); literal(' inclusive ')
        entity('EVENT_TYPE','todo el día')
        if index%3:
            literal(' '); entity('AVAILABILITY','ocupado' if index%3==1 else 'libre')
    else:
        literal('el '); entity('DATE',f'2031-06-{index+1:02d}'); literal(' ')
        entity('EVENT_TYPE','sin hora' if kind=='date_only' else 'todo el día')
        if kind=='single' and index%2:
            literal(' '); entity('AVAILABILITY','libre')
    literal(' para '); entity('REASON',_REASONS[index]); literal(' en ')
    entity('LOCATION',(_LONG_PLACES if multi else _PLACES)[index])
    literal(' modalidad '); entity('MODALITY','virtual' if index%2==0 else 'telefónica')
    text=''; entities=[]
    for label,value in pieces:
        start=len(text); text+=value
        if label: entities.append(dict(label=label,start=start,end=len(text),value=value))
    pattern=verb.casefold()+'/'+kind+('/short' if short else '/multi' if multi else '')
    # Equivalent commands with different verbs must stay in one family.
    group='civil-'+_digest(SOURCE+'/'+kind)[:24]
    fingerprint=_digest(text)
    identity='civil-'+_digest(group+'\n'+_key(text))
    provenance=dict(id=identity,source=SOURCE,template_family=group,split_group=group,
                    scenario_group='synthetic_civil',text_sha256=fingerprint)
    row=checked(dict(id=identity,group=group,split='train',text=text,text_sha256=fingerprint,
                     intent='CREATE_EVENT',entities=entities,source=SOURCE,provenance=provenance,
                     pattern_sha256=_digest(pattern),annotation_method=SHORT if short else MULTI if multi else METHOD,
                     reviewed_by_human=False))
    result=civil_candidate(text,None,infer=lambda *_:dict(status='experimental_candidate',intent='CREATE_EVENT'))
    if result is None or result.status!='candidate' or result.candidate!={'intent':'CREATE_EVENT','entities':entities}:
        raise ValueError('Civil template disagrees with candidate grammar')
    return row


def generate(training, *, expand_locations=False):
    """Generate range and control families, optionally balancing multiword locations."""
    _validated(training)
    support=sum(span.entity_type=='END_DATE' for row in training if row.intent=='CREATE_EVENT' for span in row.spans)
    if support>=24:
        return []
    occupied={_key(row.text) for row in training}
    groups={row.group for row in training}
    ids={row.id for row in training}
    result=[]
    for kind,indices in (('range',range(8)),('date_only',range(2)),('single',range(2,4))):
        family=[_render(verb,index,kind) for verb in _VERBS for index in indices]
        if expand_locations and not any(" " in e["value"] for r in family for e in r["entities"] if e["label"]=="LOCATION"):
            family.extend(_render(verb,index,kind,multi=True) for verb in _VERBS for index in indices)
        texts={_key(row['text']) for row in family}
        if (len(texts)!=len(family) or occupied.intersection(texts) or family[0]['group'] in groups or
                ids.intersection(row['id'] for row in family)):
            continue
        result.extend(family)
        occupied.update(texts)
        ids.update(row['id'] for row in family)
        groups.add(family[0]['group'])
    return result


_SHORT_QUOTED=re.compile(r'"[^"\r\n]*"|«[^»\r\n]*»|“[^”\r\n]*”|\'[^\'\r\n]*\'')


def _short_support(training):
    counts={'date_only':0,'all_day':0}
    for row in training:
        if row.intent!='CREATE_EVENT':
            continue
        titles=[span for span in row.spans if span.entity_type=='EVENT_TITLE']
        types=[span for span in row.spans if span.entity_type=='EVENT_TYPE']
        if len(titles)!=1 or len(types)!=1 or not any(s.entity_type=='DATE' for s in row.spans):
            continue
        title=titles[0]
        value=row.text[title.start:title.end]
        if (not re.fullmatch(r'[^\W\d_]+',value,re.UNICODE) or
                any(m.start()<=title.start and title.end<=m.end() for m in _SHORT_QUOTED.finditer(row.text))):
            continue
        kind=' '.join(row.text[types[0].start:types[0].end].casefold().split())
        if kind=='sin hora':
            counts['date_only']+=1
        elif kind=='todo el día':
            counts['all_day']+=1
    return counts


def generate_short(training):
    """Add bare one-word civil titles only for types with fewer than 12 train examples."""
    _validated(training)
    counts=_short_support(training)
    occupied={_key(row.text) for row in training}
    ids={row.id for row in training}
    result=[]
    for kind,indices in (('range',range(8)),('date_only',range(2)),('single',range(2,4))):
        category='date_only' if kind=='date_only' else 'all_day'
        if counts[category]>=12:
            continue
        family=[_render(verb,index,kind,short=True) for verb in _VERBS for index in indices]
        texts={_key(row['text']) for row in family}
        if len(texts)!=len(family) or occupied.intersection(texts) or ids.intersection(row['id'] for row in family):
            continue
        result.extend(family)
        occupied.update(texts)
        ids.update(row['id'] for row in family)
    return result
