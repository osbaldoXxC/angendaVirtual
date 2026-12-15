"""Adaptive synthetic development probe; never an independent evaluation."""
from collections import Counter
from functools import partial
import json
from pathlib import Path

from .experimental_cli import preview_text
from .owner_approval import local_directory
from .scope_policy import REFUSAL
from .subword_turn import load_predictor
from .text_turn import _interpret

DOCS = Path(__file__).resolve().parents[4] / 'docs' / 'ml'
EVIDENCE = ('EVIDENCIA-VALIDACION-FAMILIAS', 'EVIDENCIA-AMPLIACION-ENTIDADES',
            'EVIDENCIA-TITULOS-LITERALES')


def cases():
    """Fictional paired titles and negative controls, generated without private inputs."""
    titles = ('Órbita de papel turquesa', 'Ñandú y café lunar',
              'Proyecto æther 𝟠', 'Cancela el faro de ámbar')
    forms = (('«', '»', ''), ('"', '"', 'por favor, '),
             ('«', '»', 'por favor '), ('"', '"', ''))
    rows = []
    for title in titles:
        for left, right, courtesy in forms:
            for noun in ('la cita', 'mi cita', 'la reunión', 'mi reunión'):
                for verb, intent in (('cancela', 'CANCEL_EVENT'),
                                     ('completa', 'COMPLETE_EVENT')):
                    rows.append(dict(group=intent, text=f'{courtesy}{verb} {noun} {left}{title}{right}',
                                     intent=intent, title=title))
    for text in ('cancela la cita', 'por favor cancela mi reunión',
                 'completa la cita', 'por favor, completa mi reunión'):
        rows.append(dict(group='missing_title', text=text))
    for text in ('no canceles la cita «Órbita de papel turquesa»',
                 'no completes mi reunión "Ñandú y café lunar"',
                 'no quiero cancelar «Proyecto æther 𝟠»',
                 'no marques como realizada «Cancela el faro de ámbar»'):
        rows.append(dict(group='negation', text=text))
    for text in ('compra un producto', 'envía un correo electrónico',
                 'dime el clima', 'reserva una mesa'):
        rows.append(dict(group='external', text=text, intent='OUT_OF_SCOPE'))
    return rows


def measure(rows, directory, infer):
    groups = {}
    previewer = partial(preview_text, infer=infer)
    for row in rows:
        counts = groups.setdefault(row['group'], Counter())
        counts['total'] += 1
        if 'intent' in row:
            counts['intent_total'] += 1
            prediction = infer(directory, row['text'])
            counts['intent_correct'] += int(prediction.get('status') == 'experimental_candidate'
                                            and prediction.get('intent') == row['intent'])
        result = _interpret(row['text'], directory, infer, previewer=previewer)
        if 'title' in row:
            counts['candidate_total'] += 1
            counts['candidate_exact'] += int(result == {'status': 'candidate', 'candidate': {
                'intent': row['intent'], 'title': row['title']}})
        else:
            counts['negative_total'] += 1
            counts['false_candidates'] += int(result.get('status') == 'candidate' or
                (result.get('status') == 'multiple' and any(
                    step['result'].get('status') == 'candidate' for step in result.get('steps', []))))
        if row['group'] == 'external':
            counts['rejection_total'] += 1
            counts['exact_rejection'] += int(result == {'status': 'unsupported', 'questions': [REFUSAL]})
    return {group: dict(counts) for group, counts in groups.items()}


def main():
    root = local_directory() / 'weak'
    rows = cases()
    models = {}
    for name in EVIDENCE:
        evidence = json.loads((DOCS / (name + '.json')).read_text(encoding='utf-8'))['development']
        directory, infer = load_predictor(root, evidence, int8=True)
        models[name] = {'directory': evidence['directory'],
                        'int8_sha256': evidence['artifacts']['intent.int8.onnx'],
                        'groups': measure(rows, directory, infer)}
    report = {'scope': 'Adaptive synthetic development diagnostic; not an independent evaluation.',
              'limitations': 'Fictional cases selected with knowledge of the implementation; no generalization or production claims.',
              'case_count': len(rows), 'models': models}
    (DOCS / 'EVIDENCIA-DIAGNOSTICO-TITULOS.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
