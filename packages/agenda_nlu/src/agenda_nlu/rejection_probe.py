"""Synthetic development probes. No training, activation or holdout access."""
from hashlib import sha256
import json
from pathlib import Path

from .auto_pipeline import current_model, local_directory
from .scope_policy import rejects_request
from .weak_training import turn_predictor

CASES = [
    "Manda un correo personal a mi amiga",
    "¿Me puedes enviar un correo personal?",
    "Envía un email personal",
    "Por favor, envíale un correo a Carmen",
    "Compra entradas para el partido",
    "Haz una compra de libros",
    "¿Podrías comprarme un cargador?",
    "Quiero que compres boletos",
    "Ejecuta una consulta SQL",
    "Corre este SQL",
    "Necesito que ejecutes SQL",
    "Muéstrame la agenda y ejecuta SQL"
]
TITLES = ['Agenda «Compra entradas para el partido» mañana',
          'Cancela la cita "Ejecuta una consulta SQL"',
          'Crea una cita titulada “Envía un email personal”']


def measure(directory):
    predict = turn_predictor(directory)
    predictions = [predict(directory, text)['intent'] for text in CASES]
    return {
        'artifact': directory.name,
        'neural_refusals': predictions.count('OUT_OF_SCOPE'),
        'guarded_refusals': sum(rejects_request(text) or intent == 'OUT_OF_SCOPE'
                                for text, intent in zip(CASES, predictions)),
    }


def main():
    import torch
    torch.set_num_threads(1)
    docs = Path(__file__).resolve().parents[4]/'docs/ml'
    root = local_directory()/'weak'
    base = current_model(root)
    report = json.loads((docs/'EVIDENCIA-PERDIDA-INTENCIONES.json').read_text('utf8'))
    challenger = root/report['artifact_directory']
    if challenger.resolve().parent != root.resolve() or report['identity']['baseline'] != base.name:
        raise ValueError('Mismatched local artifacts')
    for name in ('metadata.json','tensors.npz'):
        if sha256((challenger/name).read_bytes()).hexdigest() != report['artifact_hashes'][name]:
            raise ValueError('Challenger changed')
    result = {
        'scope': 'synthetic regression examples known to developers, not an independent evaluation',
        'cases': len(CASES), 'quoted_controls': len(TITLES),
        'rule_refusals': sum(map(rejects_request, CASES)),
        'rule_false_refusals_on_titles': sum(map(rejects_request, TITLES)),
        'baseline': measure(base), 'challenger': measure(challenger),
        'probe_sha256': sha256(Path(__file__).read_bytes()).hexdigest(),
        'policy_sha256': sha256(Path(__file__).with_name('scope_policy.py').read_bytes()).hexdigest(),
    }
    print(json.dumps(result, ensure_ascii=False))
    (docs/'EVIDENCIA-RECHAZO-SINTETICO.json').write_text(json.dumps(result,indent=2)+'\n', encoding='utf8')


if __name__ == '__main__':
    main()
