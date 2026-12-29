"""Offline only. Run with the extracted kit path and the weak artifact directory."""
from pathlib import Path
import json
import re
import sys
import time
import unicodedata
from collections import Counter
import numpy as np
import torch
from sklearn.metrics import f1_score
from sklearn.feature_extraction.text import TfidfVectorizer
from scipy.sparse import hstack
from agenda_nlu.auto_pipeline import current_model
from agenda_nlu.weak_training import turn_predictor

SEEDS = (101, 202, 303, 404, 505)
GROUPS = {
    "QUERY_EVENTS": "agenda.consultar agenda.buscar agenda.detalle",
    "CREATE_EVENT": "cita.crear_hora cita.crear_fecha cita.crear_dia cita.sin_fecha cita.hora_ambigua",
    "RESCHEDULE_EVENT": "cita.mover_hora cita.mover_fecha",
    "UPDATE_EVENT": "cita.editar_lugar",
    "CANCEL_EVENT": "cita.cancelar",
    "DELETE_EVENT": "cita.eliminar",
    "COMPLETE_EVENT": "cita.completar asignacion.completar",
    "SHARE_EVENT": "cita.compartir",
    "SET_VISIBILITY": "cita.privatizar",
    "ADD_COMMENT": "comentario.agregar",
    "ASSIGN_EVENT": "equipo.asignar",
    "REMOVE_ASSIGNEE": "equipo.retirar",
    "ACKNOWLEDGE_EVENT": "asignacion.acusar",
    "APPROVE_CHANGE_REQUEST": "solicitud.aprobar",
    "REJECT_CHANGE_REQUEST": "solicitud.rechazar",
    "WITHDRAW_CHANGE_REQUEST": "solicitud.retirar",
    "SET_REMINDER": "recordatorio.crear",
    "REJECT_ACTION": "dialogo.descartar dialogo.negacion",
}
COMMON = {label: group for group, labels in GROUPS.items() for label in labels.split()}


def normalize(text):
    plain = unicodedata.normalize("NFD", text.casefold()).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9]+", " ", plain).strip()


def score(truth, predicted, original=False):
    pairs = [(COMMON[t], p if original else COMMON.get(p, "?"))
             for t, p in zip(truth, predicted, strict=True) if t in COMMON]
    scores = {"common_n": len(pairs), "common_correct": sum(a == b for a, b in pairs),
              "common_f1": f1_score(*zip(*pairs), labels=list(GROUPS), average="macro")}
    if not original:
        scores.update(correct=sum(a == b for a, b in zip(truth, predicted)),
                      macro_f1=f1_score(truth, predicted, average="macro"),
                      errors=Counter(a for a, b in zip(truth, predicted) if a != b))
    return scores


def run(kit, root, out):
    torch.set_num_threads(2)
    out.mkdir(exist_ok=True)
    seen, families, sets = set(), set(), []
    for i, n in enumerate((10000, 10000, 2000, 2000), 1):
        path, = kit.glob(f"0{i}_*.jsonl")
        rows = [json.loads(line) for line in path.read_text("utf8").splitlines()]
        data = [(normalize(r["entrada"]["texto"]), r["objetivo"]["intencion"]) for r in rows]
        current = {r["familia"] for r in rows}
        if i > 2 and families & current:
            raise ValueError("Family leak")
        families.update(current)
        texts = {x for x, _ in data}
        if len(data) != n or len(texts) != n or seen & texts or "" in texts:
            raise ValueError("Invalid partition")
        seen.update(texts)
        sets.append(rows)
    test = sets[2] + sets[3]
    raw = [r["entrada"]["texto"] for r in test]
    truth = [r["objetivo"]["intencion"] for r in test]
    model = current_model(root)
    infer = turn_predictor(model)
    infer(model, "Agenda")
    start = time.perf_counter()
    base = [infer(model, x)["intent"] for x in raw]
    results = []

    def record(stage, pred, seconds, **details):
        row = dict(stage=stage, seconds_4000=seconds, **details)
        for name, s in [("validation", slice(2000)), ("test", slice(2000, None)), ("all", slice(None))]:
            row[name] = score(truth[s], pred[s], stage == 0)
        results.append(row)
        (out / "metrics.json").write_text(json.dumps(results, indent=2), "utf8")
        print(stage, seconds, row["all"]["common_correct"], row["all"].get("correct"), flush=True)

    record(0, base, time.perf_counter() - start, model=model.name)
    for size in (10000, 20000):
        training = (sets[0] + sets[1])[:size]
        names = sorted({r["objetivo"]["intencion"] for r in training})
        target = torch.tensor([names.index(r["objetivo"]["intencion"]) for r in training])
        texts = [normalize(r["entrada"]["texto"]) for r in training]
        vecs = [TfidfVectorizer(analyzer=a, ngram_range=b, min_df=2, max_features=6500,
                                dtype=np.float32, sublinear_tf=True)
                for a, b in (("word", (1, 2)), ("char_wb", (3, 5)))]
        x = hstack([v.fit_transform(texts) for v in vecs], format="csr")
        votes = []
        for seed in SEEDS:
            torch.manual_seed(seed)
            layer = torch.nn.Linear(x.shape[1], len(names))
            optimizer = torch.optim.AdamW(layer.parameters(), lr=0.06)
            for epoch in range(6):
                for batch in torch.randperm(size).split(512):
                    logits = layer(torch.from_numpy(x[batch.numpy()].toarray()))
                    loss = torch.nn.functional.cross_entropy(logits, target[batch])
                    optimizer.zero_grad()
                    loss.backward()
                    optimizer.step()
            votes.append(layer.weight.detach().numpy().copy())
            votes[-1] = (votes[-1], layer.bias.detach().numpy().copy())
        weights, bias = [np.mean(a, axis=0) for a in zip(*votes)]
        np.savez_compressed(out / f"ari-{size}.npz", weights=weights, bias=bias, names=names,
                            **{f"terms{i}": v.get_feature_names_out().astype(str) for i,v in enumerate(vecs)},
                            **{f"idf{i}": v.idf_ for i,v in enumerate(vecs)})
        start = time.perf_counter()
        val = hstack([v.transform([normalize(t) for t in raw]) for v in vecs], format="csr")
        pred = [names[k] for k in (val @ weights.T + bias).argmax(axis=1)]
        record(size, pred, time.perf_counter() - start, features=x.shape[1])


if __name__ == "__main__":
    run(*map(Path, sys.argv[1:]))
