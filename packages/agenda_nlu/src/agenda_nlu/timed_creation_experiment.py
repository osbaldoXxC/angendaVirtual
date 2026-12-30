"""Generate isolated synthetic timed-creation and quoted-reference contrasts.

Only selected train/validation development data is read. Never treat these
synthetic labels as human review or use this experiment to activate a model.
"""
import hashlib
import json
import os
import re
import unicodedata
from pathlib import Path

from .auto_pipeline import current_model, models
from .curation import checked, encode, save_version
from .corpus5000 import load_package
from .pilot import read_lines

# Fixed phrases independent of evaluation data and distinct from integration smoke.
_CASES=(
    ('Entrega de llaves','2029-04-18','08:15','09:10','revisar inventario','biblioteca','virtual'),
    ('Ensayo del coro','2029-06-21','10:20','11:25','organizar partituras','auditorio','telefónica'),
    ('Reunión de ventas','2029-09-13','16:40','17:20','preparar cotización','recepción','virtual'),
    ('Recorrido del museo','2029-11-07','09:45','10:50','consultar horarios','vestíbulo','telefónica'),
    ('Taller de jardinería','2030-02-12','13:10','14:35','revisar herramientas','invernadero','virtual'),
    ('Entrega de planos','2030-03-16','07:25','08:40','discutir avances','estudio','telefónica'),
    ('Visita del taller','2030-05-08','15:30','16:45','confirmar reparaciones','taller','virtual'),
    ('Reunión editorial','2030-08-22','11:05','12:15','definir contenidos','sala sur','telefónica'),
)
# Label delimiters are internal construction markers, never included in output.
_TEMPLATES=(
 ('CREATE_EVENT','Crea una cita titulada «{title}» el {date} a las {start} hasta las {end}, motivo: {reason}, lugar: {place}, modalidad: {mode}'),
 ('CREATE_EVENT','Agenda «{title}» el {date} de {start} a {end}, para {reason}, en {place}, modalidad: {mode}'),
 ('CREATE_EVENT','Programa una cita titulada «{title}» el {date} a las {start}, motivo: {reason}, lugar: {place}, modalidad: {mode}'),
 ('CREATE_EVENT','Reserva «{title}» para el {date} a las {start}, motivo: {reason}, lugar: {place}, modalidad: {mode}'),
 ('QUERY_EVENTS','Consulta la cita «{title}» el {date}'),
 ('QUERY_EVENTS','Busca «{title}» para el {date}'),
 ('CANCEL_EVENT','Cancela la cita «{title}» del {date}'),
 ('CANCEL_EVENT','Cancela «{title}» programada para el {date}'),
)
_LABELS={'title':None,'date':'DATE','start':'TIME','end':'END_TIME','reason':'REASON','place':'LOCATION','mode':'MODALITY'}
_TOKEN=re.compile(r'\{(title|date|start|end|reason|place|mode)\}')


def _normal(text):
    return ' '.join(unicodedata.normalize('NFKC',text).casefold().split())


def _shape(text):
    """Conservative normalized skeleton for collision guards, never model fitting."""
    text=_normal(text)
    text=re.sub(r'[«"]([^»"]+)[»"]','<title>',text)
    text=re.sub(r'\b\d{4}-\d{2}-\d{2}\b','<date>',text)
    text=re.sub(r'\b\d{1,2}:\d{2}\b','<time>',text)
    for case in _CASES:
        for value in case[4:]:
            text=re.sub(r'(?<!\w)'+re.escape(_normal(value))+r'(?!\w)','<value>',text)
    return text


def generate(rows, candidates=None, origins=None):
    if not isinstance(rows,list) or any(not isinstance(r,dict) or r.get('split') not in ('train','validation') for r in rows):
        raise ValueError('Expected train/validation development records only')
    candidates = {} if candidates is None else candidates
    origins = {} if origins is None else origins
    if not isinstance(candidates,dict) or not isinstance(origins,dict) or candidates.keys()!=origins.keys():
        raise ValueError('Candidate and origin collision guards must agree')
    guarded=list(rows)+list(candidates.values())
    existing_text={_normal(row['text']) for row in guarded}; existing_shapes={_shape(row['text']) for row in guarded}
    groups={row['group'] for row in rows} | {origin.get(key) for origin in origins.values() for key in ('template_family','split_group')}
    ids={row['id'] for row in guarded}; result=[]
    for intent,template in _TEMPLATES:
        forms=[]
        for case in _CASES:
            values=dict(zip(('title','date','start','end','reason','place','mode'),case))
            parts=[]; entities=[]; pos=0; length=0
            for match in _TOKEN.finditer(template):
                chunk=template[pos:match.start()]; parts.append(chunk); length+=len(chunk)
                key=match.group(1); value=values[key]; label=('EVENT_TITLE' if intent=='CREATE_EVENT' else 'EVENT_REFERENCE') if key=='title' else _LABELS[key]
                parts.append(value); entities.append(dict(label=label,start=length,end=length+len(value),value=value))
                length+=len(value); pos=match.end()
            parts.append(template[pos:]); text=''.join(parts)
            forms.append((text,entities))
        shapes={_shape(text) for text,_ in forms}
        if shapes & existing_shapes or any(_normal(text) in existing_text for text,_ in forms):
            continue
        group='synthetic-timed-'+hashlib.sha256((intent+template).encode()).hexdigest()[:16]
        if group in groups: raise ValueError('Synthetic group collision')
        for index,(text,entities) in enumerate(forms):
            identifier=group+'-'+str(index+1)
            if identifier in ids: raise ValueError('Synthetic ID collision')
            row=checked(dict(id=identifier,text=text,split='train',group=group,intent=intent,entities=entities,
                             source='synthetic-timed-v1',reviewed_by_human=False))
            result.append(row); ids.add(identifier); existing_text.add(_normal(text))
        groups.add(group); existing_shapes.update(shapes)
    return result


def run(directory):
    root=Path(directory); cycle=json.loads((root/'cycle.json').read_text('utf-8'))
    short=cycle.get('short_experiment',{})
    data=short['data'] if short.get('selected') is True else cycle['development']
    source=root/data['file']
    if Path(data['file']).name!=data['file'] or hashlib.sha256(source.read_bytes()).hexdigest()!=data['sha256']:
        raise ValueError('Selected development mismatch')
    baseline=current_model(root)
    if json.loads((baseline/'report.json').read_text('utf-8'))['input_sha256']!=data['sha256']:
        raise ValueError('Selected model does not match development')
    rows=list(read_lines(source)); candidates,origins=load_package()
    extra=generate(rows,candidates,origins)
    if not extra: raise ValueError('No noncolliding synthetic families')
    new_data=save_version(root,'development',encode(rows+extra))
    if new_data['sha256']==data['sha256']: raise ValueError('No effective expansion')
    challenger, config=models(root,new_data,baseline=baseline)
    report={'scope':'synthetic train augmentation and weak validation only; no promotion',
            'baseline':baseline.name,'challenger':challenger.name,'configuration':config,
            'base_development_sha256':data['sha256'],'expanded_development_sha256':new_data['sha256'],
            'synthetic_examples':len(extra),'candidate_collision_guard_count':len(candidates),'synthetic_families':len({r['group'] for r in extra}),
            'validation_unchanged':True,'test_evaluated':False,'holdout_evaluated':False,
            'baseline_validation':json.loads((baseline/'hybrid.json').read_text('utf-8')),
            'challenger_validation':json.loads((challenger/'hybrid.json').read_text('utf-8'))}
    return report


def main():
    root=Path(os.environ['LOCALAPPDATA'])/'AgendaVirtual'/'ML'/'weak'
    report=run(root)
    target=Path(__file__).resolve().parents[4]/'docs/ml/EVIDENCIA-CREACION-TIMED-SINTETICA.json'
    target.write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False))


if __name__=='__main__': main()
