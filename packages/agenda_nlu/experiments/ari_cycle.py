"""Offline Ari development loop. No production worker, command or permission."""
from collections import Counter
from pathlib import Path
import random
import argparse
import hashlib
import json
import re
import time

import numpy as np
import pycrfsuite
import torch
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import f1_score
from ari_experiment import SEEDS, normalize

ROOT = Path(__file__).resolve().parents[3]
TOKEN = re.compile(r"\d+:\d+|\w+|[^\w\s]")


def read(path):
    return [json.loads(line) for line in path.read_text("utf8").splitlines()]


def save(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), "utf8")
    temp.replace(path)


def split(kit, i):
    path, = kit.glob(f"0{i}_*.jsonl")
    return read(path)


def tokens(text):
    return list(TOKEN.finditer(text))


ANCHORS = set(("el la los las mi mis un una unos unas este esta ese esa en para con del al a sobre "
               "de por que como y pero solo sin cada o desde hasta antes despues manana hoy "
               "lunes martes miercoles jueves viernes sabado domingo proximo proxima siguiente "
               "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre "
               "dias dia semana noche tarde hora horas minutos medio media cuarto mes ano "
               "una dos tres cuatro cinco seis siete ocho nueve diez once doce "
               "virtual presencial telefonica titulo lugar direccion motivo modalidad gracias porfa favor").split())


def category(m):
    word = normalize(m[0])
    if word in ANCHORS:
        return word
    if not word:
        return m[0]
    if m[0][0].isdigit():
        return "clock" if ":" in m[0] else "number"
    if m[0][0].isupper():
        return "proper"
    return "open"


def features(matches, robust=False, rng=None):
    words = [normalize(m[0]) or m[0] for m in matches]
    if robust:
        kinds = ["^","^"]+[category(m) for m in matches]+["$","$"]
        if rng:
            words = ["" if w not in ANCHORS and rng.random()<.28 else w for w in words]
    for i, w in enumerate(words):
        attrs = ["w=" + w, "p=" + w[:3], "s=" + w[-3:],
               "shape=" + re.sub(r"\d", "d", matches[i][0]) if matches[i][0][0].isdigit() else "word",
               "capital=" + str(i > 0 and matches[i][0][0].isupper()),
               "before=" + (words[i-1] if i else "^"),
               "after=" + (words[i+1] if i+1 < len(words) else "$"),
               "pair=" + " ".join(words[max(0, i-1):i+1]),
               "next=" + " ".join(words[i:i+2])]


        if robust:
            attrs = [x for x in attrs if not x.endswith("=") and not x.endswith(" ") and "= " not in x]
            attrs.extend(["bias", "kind="+kinds[i+2], "prev="+kinds[i+1], "nextkind="+kinds[i+3],
                          "left="+" ".join(kinds[i:i+3]), "right="+" ".join(kinds[i+2:i+5]),
                          "around="+" ".join(kinds[i+1:i+4])])
        yield attrs


def fit_slots(rows, path, robust=False):
    rng = random.Random(101)
    trainer = pycrfsuite.Trainer(verbose=False)
    for row in rows:
        text = row["entrada"]["texto"]
        matches = tokens(text)
        labels = ["O"] * len(matches)
        for label, literal in row["objetivo"]["entidades_literales"].items():
            found = list(re.finditer(r"(?<!\w)" + re.escape(literal) + r"(?!\w)", text))
            if len(found) != 1:
                break
            span, = found
            for i, m in enumerate(matches):
                if span.start() <= m.start() < span.end():
                    labels[i] = ("B" if span.start() == m.start() else "I") + label
        else:
            if row["objetivo"]["intencion"] != "dialogo.multiple":
                trainer.append(list(features(matches, robust, rng)), labels)
    trainer.set_params({"c2": 0.2, "max_iterations": 45 if robust else 28, "feature.minfreq": 2.0})
    trainer.train(str(path))


def extract(tagger, text):
    matches = tokens(text)
    if not matches:
        return [], ""
    decoder, robust = tagger
    tags = decoder.tag(list(features(matches,robust)))
    spans = []
    for m, tag in zip(matches, tags, strict=True):
        if tag == "O":
            continue
        if tag[0] == "B" or not spans or spans[-1][0] != tag[1:] or text[spans[-1][2]:m.start()].strip():
            spans.append([tag[1:], m.start(), m.end()])
        else:
            spans[-1][2] = m.end()
    masked = text
    for key, a, b in reversed(spans):
        masked = masked[:a] + " slot" + key + " " + masked[b:]
    return [(key, text[a:b]) for key, a, b in spans], normalize(masked)


def slots(path):
    model = pycrfsuite.Tagger()
    model.open(str(path))
    return model, (path.parent / "robust.json").exists()


def corrected_inputs(examples, tagger, model):
    if int(model["stage"]) < 18:
        return examples
    from ari_variants import repair
    result = []
    for entry, found, masked in examples:
        text = entry["texto"]
        fixed = repair(text)
        if fixed == text:
            result.append((entry,found,masked))
            continue
        # A correction is used only as evidence, never to replace a literal field.
        matches, masked = extract(tagger,fixed)
        restored = []
        start = 0
        for key,value in matches:
            pos = fixed.index(value,start)
            start = pos+len(value)
            restored.append((key,text[pos:start]))
        result.append((entry,restored,masked))
    return result


def inputs(rows, tagger):
    return [(r["entrada"], *extract(tagger, r["entrada"]["texto"])) for r in rows]


def label(row):
    return row["objetivo"]["intencion"]


def entity_scores(rows, examples):
    tp = fp = fn = 0
    errors = []
    for row, (_, entities, _) in zip(rows, examples, strict=True):
        if label(row) == "dialogo.multiple":
            continue  # The kit does not annotate entities on these rows.
        gold = set(row["objetivo"]["entidades_literales"].items())
        actual = set(entities)
        tp += len(gold & actual)
        fp += len(actual - gold)
        fn += len(gold - actual)
        if gold != actual:
            errors.append(dict(id=row["id"], missing=sorted(gold-actual), extra=sorted(actual-gold)))
    return dict(f1=2*tp/max(1, 2*tp+fp+fn), tp=tp, fp=fp, fn=fn), errors


def bootstrap(kit, out):
    train = split(kit, 1) + split(kit, 2)
    val = split(kit, 3)
    assert len(train) == 20000 and len(val) == 2000
    assert len({normalize(r["entrada"]["texto"]) for r in train+val}) == 22000
    assert not {r["familia"] for r in train} & {r["familia"] for r in val}
    path = out / "literal.crfsuite"
    if not path.exists():
        fit_slots(train, path)
    tagger = slots(path)
    for rows, name in [(val, "validation"), (train, "train")]:
        examples = inputs(rows, tagger)
        save(out / (name+".json"), examples)
        if name == "validation":
            report, errors = entity_scores(rows, examples)
            save(out / "slots-errors.json", errors)
            print(report, flush=True)


def encode(item, stage):
    entry, found, masked = item
    ctx = entry.get("contexto") or {}
    role = ctx.get("rol")
    kind = ctx.get("tipo_actual")
    # Whitelist schema signals only. Never use free-form values or account IDs.
    hints = ["ctx" + k for k in ("borrador", "pendiente", "opciones_lugar", "estado") if ctx.get(k)]
    if role in ("propietario", "asistente"):
        hints.append("ctx" + role)
    if kind in ("TIMED", "DATE_ONLY", "ALL_DAY"):
        hints.append("ctx" + kind)
    text = normalize(entry["texto"])
    if stage >= 2:
        from ari_variants import semantic
        hints.extend(semantic(text, masked, found))
    return text, masked + " " + " ".join(hints * 2)


def vectorize(examples, stage, previous=None):
    raw, masked = zip(*(encode(item, stage) for item in examples))
    blocks = []
    configs = [("char_wb", (3, 5), 4200, raw), ("word", (1, 2), 3200, masked)]
    metadata = {}
    for i, (kind, ng, limit, corpus) in enumerate(configs):
        vec = TfidfVectorizer(analyzer=kind, ngram_range=ng, max_features=limit,
                              sublinear_tf=True, min_df=2, dtype=np.float32,
                              vocabulary=None if previous is None else previous[f"terms{i}"].tolist())
        if previous is not None:
            vec.idf_ = previous[f"idf{i}"]
        block = vec.fit_transform(corpus) if previous is None else vec.transform(corpus)
        metadata[f"terms{i}"] = vec.get_feature_names_out().astype(str)
        metadata[f"idf{i}"] = vec.idf_
        blocks.append(block * ([1., 1.35] if stage == 1 else [0.75, 1.7])[i])
    return hstack(blocks, format="csr"), metadata


def fit(train, examples, stage, path):
    x, vocabulary = vectorize(examples, stage)
    names = sorted(set(map(label, train)))
    assert len(names) == 50
    target = torch.tensor([names.index(label(row)) for row in train])
    torch.set_num_threads(3)
    # Exact sparse full-batch gradients for a linear softmax head, no dense corpus copy.
    def csr(mat):
        return torch.sparse_csr_tensor(mat.indptr, mat.indices, mat.data, size=mat.shape)
    xt = csr(x.T.tocsr())
    data = csr(x)
    votes = []
    for seed in SEEDS:
        torch.manual_seed(seed)
        w = torch.nn.Parameter(torch.randn(x.shape[1], 50) * .03)
        b = torch.nn.Parameter(torch.zeros(50))
        optimizer = torch.optim.AdamW([w, b], lr=.19 if stage == 1 else .14)
        for epoch in range(14 if stage == 1 else 19):
            with torch.no_grad():
                diff = (torch.sparse.mm(data, w) + b).softmax(1)
                diff[torch.arange(len(target)), target] -= 1.
                diff.div_(len(target))
                w.grad = torch.sparse.mm(xt, diff)
                b.grad = diff.sum(0)
                optimizer.step()
        votes.append((w.detach().numpy(), b.detach().numpy()))
    weights, bias = [np.mean(column, axis=0) for column in zip(*votes)]
    np.savez_compressed(path, stage=stage, names=names, weights=weights, bias=bias, **vocabulary)


def classify(model, examples):
    stage = int(model["stage"])
    if stage >= 18:
        from ari_variants import repair
        examples = [(dict(entry,texto=repair(entry["texto"])),found,masked) for entry,found,masked in examples]
    x, _ = vectorize(examples, stage, model)
    scores = x @ model["weights"] + model["bias"]
    names = model["names"].tolist()
    pred = [names[i] for i in scores.argmax(axis=1)]
    if stage >= 3:
        from ari_variants import resolve
        pred = [resolve(entry, found, masked, guess, stage) for (entry, found, masked), guess
                in zip(examples, pred, strict=True)]
    if stage >= 4:
        from ari_variants import reconcile
        pred = [reconcile(entry, found, guess, stage) for (entry, found, _), guess
                in zip(examples, pred, strict=True)]
    if stage >= 6:
        from ari_variants import refine
        pred = [refine(entry, found, masked, guess) for (entry,found,masked),guess
                in zip(examples, pred, strict=True)]
    if stage >= 7:
        from ari_variants import linguistic
        pred = [linguistic(entry, found, masked, guess, stage) for (entry,found,masked),guess
                in zip(examples, pred, strict=True)]
    if stage >= 8:
        from ari_variants import domain
        pred = [domain(entry,found,guess) for (entry,found,_),guess in zip(examples,pred,strict=True)]
    if stage >= 9:
        from ari_variants import scoped_domain
        pred = [scoped_domain(entry,found,masked,guess) for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 11:
        from ari_variants import resolve_scope
        pred = [resolve_scope(entry,found,masked,guess) for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 12:
        from ari_variants import predicate
        pred = [predicate(entry,found,masked,guess) for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 13:
        from ari_variants import speech_act
        pred = [speech_act(entry,found,masked,guess) for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 14:
        from ari_variants import constrained
        pred = [constrained(entry,found,masked,guess) for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 15:
        from ari_variants import veto
        pred = ["dialogo.negacion" if veto(e["texto"]) and not re.search(
                r"\bno agendes nada (?:durante|mas)\b",normalize(e["texto"])) else guess
                for (e,_,_),guess in zip(examples,pred,strict=True)]
    if stage >= 16:
        for i, (entry, _, masked) in enumerate(examples):
            if pred[i] == "dialogo.negacion" and (entry.get("contexto") or {}).get("pendiente") and re.search(
                    r"\b(?:descart\w*|no guardes|no confirmes|no apliques)\b",masked):
                pred[i] = "dialogo.descartar"
            elif pred[i] == "agenda.buscar" and re.search(
                    r"\b(?:sitio|domicilio|direccion|ubicacion|lugar|sede|detalles) de slotcita\b",masked):
                pred[i] = "agenda.detalle"
    return pred


def decoded(examples, pred, stage):
    if stage < 8:
        return examples
    from ari_variants import literal_slots
    if stage >= 17:
        from ari_variants import surface_form
        return [(entry,surface_form(entry,guess,literal_slots(entry,found,guess)),masked)
                for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 14:
        from ari_variants import boundaries
        return [(entry,boundaries(entry,guess,literal_slots(entry,found,guess)),masked)
                for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 13:
        from ari_variants import complements
        return [(entry,complements(entry,guess,literal_slots(entry,found,guess)),masked)
                for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 12:
        from ari_variants import separate_fields
        return [(entry,separate_fields(entry,guess,literal_slots(entry,found,guess)),masked)
                for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 11:
        from ari_variants import canonical_slots
        return [(entry,canonical_slots(entry,guess,literal_slots(entry,found,guess)),masked)
                for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 10:
        from ari_variants import bounded_slots
        return [(entry,bounded_slots(entry,guess,literal_slots(entry,found,guess)),masked)
                for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    if stage >= 9:
        from ari_variants import noun_slots
        return [(entry,noun_slots(entry,guess,literal_slots(entry,found,guess)),masked)
                for (entry,found,masked),guess in zip(examples,pred,strict=True)]
    return [(entry,literal_slots(entry,found,guess),masked)
            for (entry,found,masked),guess in zip(examples,pred,strict=True)]


def evaluate(rows, examples, model, folder, tag):
    started = time.perf_counter()
    if int(model["stage"]) >= 18:
        examples = corrected_inputs(examples,slots(folder/"literal.crfsuite"),model)
    truth = list(map(label, rows))
    pred = classify(model, examples)
    examples = decoded(examples,pred,int(model["stage"]))
    seconds = time.perf_counter() - started
    errors = []
    confusions = Counter()
    for row, example, target, guess in zip(rows, examples, truth, pred, strict=True):
        if target == guess:
            continue
        confusions[(target, guess)] += 1
        errors.append(dict(id=row["id"], expected=target, predicted=guess, masked=example[2],
                           tokens=encode(example, int(model["stage"]))[1],
                           context=list(example[0].get("contexto", {}))))
    entities, bad_entities = entity_scores(rows, examples)
    names = model["names"].tolist()
    assert set(names) == set(truth)
    report = dict(n=len(rows), correct=len(rows)-len(errors), accuracy=1-len(errors)/len(rows),
                  macro_f1=f1_score(truth, pred, labels=names, average="macro"), entities=entities,
                  seconds=seconds, confusion=[[a,b,n] for (a,b),n in confusions.most_common()],
                  by_label={k:dict(support=truth.count(k), predicted=pred.count(k),
                                  tp=sum(t == k == p for t,p in zip(truth,pred))) for k in names})
    for item in errors:
        item["diagnosis"] = ("contextual contrast" if item["context"] else
                             "similar actions" if item["expected"].split(".")[0] == item["predicted"].split(".")[0]
                             else "cross-family lexical confusion")
    for item in bad_entities:
        gold = {k for k, _ in item["missing"]}
        proposed = {k for k, _ in item["extra"]}
        item["diagnosis"] = ("boundary or literal mismatch" if gold & proposed else
                             "wrong type" if gold and proposed else "missing" if gold else "spurious")
    save(folder / f"{tag}-errors.json", dict(intent=errors, entities=bad_entities))
    save(folder / f"{tag}.json", report)
    print(tag, report["accuracy"], report["macro_f1"], entities, report["confusion"][:12], flush=True)
    return report


def checkpoint(folder, report, size, change, tag="validation"):
    digest = hashlib.sha256((folder / "head.npz").read_bytes()).hexdigest()
    row = dict(name=folder.name, train=size, change=change, sha256=digest, partition=tag,
               accuracy=report["accuracy"], macro_f1=report["macro_f1"], entity_f1=report["entities"]["f1"])
    save(folder / f"{tag}-checkpoint.json", row)
    with (ROOT / "ARI_PROGRESS.md").open("a", encoding="utf8") as log:
        log.write(f"\n- {folder.name} · {tag}, {size} ejemplos. {change}. Exactitud {row['accuracy']:.3%}, "
                  f"F1 macro {row['macro_f1']:.3%}, entidades {row['entity_f1']:.3%}. "
                  f"Pesos {folder.name}/head.npz ({digest[:12]}), errores {folder.name}/{tag}-errors.json.\n")


def cycle(kit, out, stage, change):
    folder = out / f"v{stage}"
    folder.mkdir(exist_ok=True)
    if (folder/"validation-checkpoint.json").exists():
        raise ValueError("Already evaluated. Use a new version for any changes.")
    train = split(kit, 1) + split(kit, 2)
    val = split(kit, 3)
    tagger = slots(out / "literal.crfsuite")
    examples = json.loads((out / "train.json").read_text("utf8"))
    if stage >= 2:
        from ari_variants import augment
        extra = augment(train, stage)
        if stage >= 3:
            from ari_variants import hard_examples
            extra.extend(hard_examples(train,{normalize(r["entrada"]["texto"]) for r in train+extra}))
            if stage >= 4:
                from ari_variants import diverse
                extra.extend(diverse(train,extra,{normalize(r["entrada"]["texto"]) for r in train+extra}))
            if stage >= 6:
                from ari_variants import open_phrases
                extra.extend(open_phrases(train+extra[:10000], {normalize(r["entrada"]["texto"]) for r in train+extra}))
            if stage >= 7:
                from ari_variants import compact_examples
                extra.extend(compact_examples(train+extra[:10000], {normalize(r["entrada"]["texto"]) for r in train+extra}))
            literal = folder/"literal.crfsuite"
            if not literal.exists():
                if stage >= 5:
                    save(folder/"robust.json", dict(seed=101, dropout=.28, iterations=45))
                fit_slots(train + extra, literal, robust=stage >= 5)
            tagger = slots(literal)
            examples = inputs(train, tagger)
        assert len({normalize(r["entrada"]["texto"]) for r in train+val+extra}) == len(train+val+extra)
        save(folder/"additional.json", extra)
        train.extend(extra)
        examples.extend(inputs(extra, tagger))
    assert all(e[0] == r["entrada"] for r,e in zip(train,examples,strict=True))
    path = folder / "head.npz"
    if not path.exists():
        fit(train, examples, stage, path)
    with np.load(path, allow_pickle=False) as model:
        report = evaluate(val, inputs(val, tagger), model, folder, "validation")
        checkpoint(folder, report, len(train), change)


def proposal_cases(final=False):
    """Separate compatible-creation benchmark. Gold checked only after inference."""
    from datetime import date, timedelta
    subjects = (["Cierre de inventario", "Examen de química", "Historia clínica", "Taller de pintura",
                 "Seguimiento de obra", "Café literario", "Entrega de credenciales", "Curso de robótica"]
                if final else ["Revisión mensual", "Visita al museo", "Conferencia de diseño", "Plan de compras"])
    reasons = ["revisar facturas", "organizar recursos", "compartir avances", "preparar material"] if final else [
        "revisar notas", "hacer el balance", "evaluar pedidos"]
    places = ["Oficina Norte", "Salón Principal", "Auditorio Azul"] if final else ["Oficina Central", "Sala Verde"]
    for i in range(120 if final else 45):
        kind = ["TIMED", "DATE_ONLY", "ALL_DAY"][i%3]
        title, place, reason = subjects[i%len(subjects)], places[(i//3)%len(places)], reasons[(i//5)%len(reasons)]
        day = date(2033 if final else 2031, 1, 1) + timedelta(days=i)
        mode = ["virtual", "telefónica", "presencial"][(i//3)%3]
        verb = ["Crea", "Agenda", "Programa"][(i//9)%3]
        quote = ["«»", '""', "“”"][(i//4)%3]
        start = f"{verb} {quote[0]}{title}{quote[1]} el {day}"
        fields = dict(title=title, place=place, reason=reason, visibility="PRIVATE", priority="NORMAL",
                      modality={"virtual":"VIRTUAL", "presencial":"IN_PERSON", "telefónica":"PHONE"}[mode])
        if kind == "TIMED":
            clock = f"{8+i%11:02d}:{(i%4)*15:02d}"
            text = f"{start} a las {clock}, motivo: {reason}, lugar: {place}, modalidad: {mode}"
            fields.update(timeZone="UTC", startsAt=f"{day}T{clock}:00+00:00")
        else:
            marker = "sin hora" if kind == "DATE_ONLY" else "todo el día"
            text = f"{start} {marker} para {reason} en {place} modalidad {mode}"
            fields.update(type=kind, startDate=str(day))
            if kind == "ALL_DAY":
                fields.update(endDate=str(day+timedelta(days=1)), busy=True)
        if mode == "presencial":
            fields["address"] = "Calle Olivo 42" if final else "Avenida Pino 16"
            text += (", dirección: " if kind == "TIMED" else " dirección ") + fields["address"]
        yield dict(text=text, expected=fields, kind=kind)


def interpret_batch(model, tagger, entries):
    from agenda_nlu.text_turn import _interpret
    from agenda_nlu.experimental_cli import preview_text
    from functools import partial
    examples = [(e, *extract(tagger, e["texto"])) for e in entries]
    if model is not None:
        examples = corrected_inputs(examples,tagger,model)
    predicted = classify(model, examples)
    results = []
    stage = int(model["stage"]) if model is not None else 0
    for (entry,found,_), guess in zip(decoded(examples,predicted,stage), predicted, strict=True):
        if stage >= 15:
            from ari_variants import veto
            if veto(entry["texto"]):
                results.append(dict(predicted=guess, result=dict(status="clarification_required",
                    questions=["No haré cambios con esta instrucción."])))
                continue
        def infer(_, part):
            # Do not promote a label across a split, edit, actor or intention.
            allowed = guess in ("cita.crear_hora", "cita.crear_fecha", "cita.crear_dia")
            intent = "CREATE_EVENT" if allowed and part == entry["texto"] else "OUT_OF_SCOPE"
            return dict(status="experimental_candidate", intent=intent, entities=[])
        result = _interpret(entry["texto"], None, infer, previewer=partial(preview_text, infer=infer))
        if model is not None and int(model["stage"]) >= 7:
            from ari_variants import retry_purpose
            result = retry_purpose(entry, guess, result)
        if stage >= 8 and result.get("status") == "clarification_required":
            from ari_variants import guard_context
            specific = guard_context(entry,guess,found)
            if not specific and result.get("questions") in (["¿Qué deseas hacer con tu agenda?"],["¿Puedes precisar qué deseas hacer?"]):
                keys = {k for k,v in found}
                if guess in ("cita.crear_hora","cita.crear_fecha","cita.crear_dia") and "cita" in keys:
                    if "lugar" not in keys:
                        specific = "¿Dónde será la cita y qué modalidad tendrá?"
                elif guess == "cita.hora_ambigua":
                    specific = "¿A qué hora exacta? Indica mañana, tarde o noche."
                elif guess=="cita.sin_fecha":
                    specific = "¿Qué fecha quieres para la cita?"
                elif guess=="dialogo.multiple":
                    specific = "¿Qué instrucción quieres revisar primero?"
                elif guess=="equipo.retirar":
                    specific = "Revisa la asignación en Equipo antes de retirar a alguien."
                elif guess=="recordatorio.cancelar":
                    specific = "Revisa el aviso en Recordatorios antes de desactivarlo."
                if stage >= 11 and not specific:
                    from ari_variants import contextual_prompt
                    specific = contextual_prompt(guess, entry, keys)
            if specific:
                result = dict(result,questions=[specific])
        results.append(dict(predicted=guess, result=result))
    return results


def proposals(out, stage, final=False):
    folder = out/f"v{stage}"
    tagger = slots(folder/"literal.crfsuite" if (folder/"literal.crfsuite").exists() else out/"literal.crfsuite")
    cases = list(proposal_cases(final))
    with np.load(folder/"head.npz", allow_pickle=False) as model:
        results = interpret_batch(model, tagger, [dict(texto=c["text"], contexto={}) for c in cases])
    data = [dict(**case, **res) for case,res in zip(cases,results,strict=True)]
    save(folder/("proposals-final.json" if final else "proposals.json"), data)
    print(stage, Counter((r["kind"], r["predicted"], r["result"]["status"]) for r in data))


def stress(validation):
    """Validation perturbations, not an independent test. No substitution in training."""
    import copy
    pool = {
        "cita":["mi chequeo dental","el desayuno familiar","la cita de pediatría","la posada del barrio",
                "el partido de fútbol","la limpieza del consultorio","mi corte de cabello","el ensayo de coro"],
        "persona":["Ximena","Toño","Maricela","Héctor Ruiz","César","Rocío","Lalo"],
        "motivo":["platicar sobre el viaje","acomodar las sillas","repartir volantes","tomar medidas","pedir informes"],
        "lugar":["el quiosco","la explanada municipal","la cafetería de abajo","el parque del Carmen"],
        "fecha":["el 29 de febrero de 2032","el otro lunes","el próximo domingo","hoy","en tres días"],
        "hora":["a las 20:25","a las diez en punto de la mañana","a las dos de la tarde","a las 17:45"],
    }
    rows = []
    for i, source in enumerate(validation):
        row = copy.deepcopy(source)
        old = row["objetivo"]["entidades_literales"]
        for key, value in list(old.items()):
            if key not in pool:
                continue
            changed = pool[key][i%len(pool[key])]
            row["entrada"]["texto"] = row["entrada"]["texto"].replace(value, changed, 1)
            old[key] = changed
            ctx = row["entrada"]["contexto"]
            if ctx.get("cita") == value:
                ctx["cita"] = changed
            if value in ctx.get("opciones_lugar", []):
                opts = ctx["opciones_lugar"]
                opts[opts.index(value)] = changed
            if ctx.get("borrador", {}).get(key) == value:
                ctx["borrador"][key] = changed
        rows.append(row)
    return rows


def stress_score(kit, out, stage):
    folder = out/f"v{stage}"
    data = stress(split(kit, 3))
    tagger = slots(folder/"literal.crfsuite" if (folder/"literal.crfsuite").exists() else out/"literal.crfsuite")
    with np.load(folder/"head.npz", allow_pickle=False) as model:
        return evaluate(data, inputs(data, tagger), model, folder, "stress")


def load(path):
    return json.loads(path.read_text("utf8"))


def measure_dev(kit, out, version):
    """Re-score frozen weights to retain per-error diagnostics; never re-fit."""
    folder = out/f"v{version}"
    path = folder/"literal.crfsuite"
    tagger = slots(path if path.exists() else out/"literal.crfsuite")
    val = split(kit, 3)
    previous = load(folder/"validation.json")
    with np.load(folder/"head.npz", allow_pickle=False) as model:
        report = evaluate(val, inputs(val, tagger), model, folder, "validation")
    if any(report[key] != previous[key] for key in ("accuracy", "macro_f1", "entities")):
        raise ValueError("Frozen validation result changed")
    stress_score(kit, out, version)
    proposals(out, version)


def summarize(folder):
    row = load(folder/"validation-checkpoint.json")
    val = load(folder/"validation.json")
    stress_result = load(folder/"stress.json")
    host = load(folder/"proposals-host.json")
    row.update(stress_entities=stress_result["entities"]["f1"], stress_f1=stress_result["macro_f1"],
               stress_accuracy=stress_result["accuracy"], proposals=host["correct"]/host["total"],
               proposals_n=host["total"], denied=host["rejected"],
               focus={k:val["by_label"][k] for k in ("equipo.retirar","recordatorio.cancelar")})
    return row


def quality(row):
    return min(row[k] for k in ("accuracy","macro_f1","entity_f1","stress_accuracy","stress_f1",
                                "stress_entities","proposals"))


def freeze(out, count):
    """Select solely by the weakest validation criterion before reading either test."""
    if (out/"selection.json").exists():
        raise ValueError("Selection already frozen")
    rows = [summarize(out/f"v{i}") for i in range(1,count+1)]
    best = max(rows,key=quality)
    if quality(best) < .8:
        raise ValueError("Minimum validation gates not reached")
    folder = out/best["name"]
    paths = [folder/"head.npz",folder/"literal.crfsuite",Path(__file__),Path(__file__).with_name("ari_variants.py")]
    hashes = {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
    if hashes["head.npz"] != best["sha256"]:
        raise ValueError("Weights changed")
    save(out/"selection.json",dict(iterations=rows, best=best["name"], hashes=hashes))
    with (ROOT/"ARI_PROGRESS.md").open("a",encoding="utf8") as log:
        for row in rows:
            log.write(f"\n- {row['name']} · F1 de entidades con sustituciones {row['stress_entities']:.2%}, "
                      f"propuestas {row['proposals']:.2%} de {row['proposals_n']}, controles negativos {row['denied']}.\n")
        log.write(f"\nSelección congelada por mínimo de validación y estrés: {best['name']}. Sin leer etiquetas finales.\n")


def final_score(kit, out):
    selection = load(out/"selection.json")
    folder = out/selection["best"]
    for path in [folder/"head.npz",folder/"literal.crfsuite",Path(__file__),Path(__file__).with_name("ari_variants.py")]:
        if hashlib.sha256(path.read_bytes()).hexdigest() != selection["hashes"][path.name]:
            raise ValueError("Candidate changed after selection")
    blind = out/"blind"/"final.jsonl"
    if hashlib.sha256(blind.read_bytes()).hexdigest() != "c40e2b291fa4f5af92336dba78021573c0093e175ba324ce63abe52f09b32920":
        raise ValueError("Unexpected blind evaluation")
    trained = split(kit,1)+split(kit,2)+load(folder/"additional.json")
    val = split(kit,3)
    seen = {normalize(r["entrada"]["texto"]) for r in trained+val}
    tagger = slots(folder/"literal.crfsuite")
    with np.load(folder/"head.npz",allow_pickle=False) as model:
        for tag,rows in (("historical",split(kit,4)),("blind",read(blind))):
            texts = {normalize(r["entrada"]["texto"]) for r in rows}
            if seen & texts or len(texts) != len(rows):
                raise ValueError("Cross-partition duplication")
            seen.update(texts)
            if (folder/f"{tag}-checkpoint.json").exists():
                continue
            report = evaluate(rows,inputs(rows,tagger),model,folder,tag)
            checkpoint(folder,report,len(trained),"Candidato congelado, sin reajuste",tag)
            if tag == "historical":
                results = interpret_batch(model,tagger,[r["entrada"] for r in val+rows])
                save(folder/"turns.json",dict(counts=Counter(r["result"]["status"] for r in results),
                                               questions=Counter(q for r in results for q in r["result"].get("questions",[]))))
    proposals(out,int(folder.name[1:]),True)


PLAN = [
    "CRF de entidades y contexto estructurado",
    "Contrastes léxicos y nueva ponderación",
    "Datos de alta completa y desambiguación contextual",
    "Ampliación de nombres y títulos",
    "CRF con categorías y ocultación parcial",
    "Expresiones horarias, títulos compuestos, avisos y responsables",
    "Títulos breves y nombres propios, límites de cita y motivo",
]


def followup(kit,out,version):
    """Second campaign. Validation language is independent of both closed tests."""
    import shutil
    dev = out/"blind/dev2.jsonl"
    if hashlib.sha256(dev.read_bytes()).hexdigest()!="125765cf198bcbbbafd3457b4ab4687d47898e3ba9f94415ced3e24fa4507236":
        raise ValueError("Unexpected validation set")
    folder = out/f"v{version}"
    folder.mkdir(exist_ok=True)
    if version == 7 and not (folder/"validation-checkpoint.json").exists():
        cycle(kit,out,version,PLAN[6])
    if version > 7 and not (folder/"head.npz").exists():
        for name in ("literal.crfsuite","robust.json"):
            shutil.copyfile(out/"v7"/name,folder/name)
        with np.load(out/"v7/head.npz",allow_pickle=False) as reference:
            np.savez_compressed(folder/"head.npz", **{**dict(reference), "stage":version})
    tagger=slots(folder/"literal.crfsuite")
    with np.load(folder/"head.npz",allow_pickle=False) as model:
        if not (folder/"validation-checkpoint.json").exists():
            val = split(kit,3)
            report=evaluate(val,inputs(val,tagger),model,folder,"validation")
            checkpoint(folder,report,75000,PLAN[version-1])
        if not (folder/"dev2-checkpoint.json").exists():
            rows=read(dev)
            report=evaluate(rows,inputs(rows,tagger),model,folder,"dev2")
            checkpoint(folder,report,75000,PLAN[version-1],"dev2")
    stress_score(kit,out,version)
    proposals(out,version)
    proposals(out,version,True)


PLAN.append("Decodificación restringida por dominio y límites literales, mismos pesos v7")
PLAN.append("Delimitación de frases nominales y alcance de acciones, pesos v7")
PLAN.append("Reparación conservadora de títulos y complementos separados, pesos v7")


def fingerprints(folder):
    paths = [folder/"head.npz", folder/"literal.crfsuite", Path(__file__),
             Path(__file__).with_name("ari_variants.py")]
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


def freeze_second(out):
    import shutil
    rows = []
    for version in range(7, len(PLAN)+1):
        folder = out/f"v{version}"
        row = summarize(folder)
        dev = load(folder/"dev2-checkpoint.json")
        row["additional_validation"] = dev
        row["minimum"] = min(quality(row), dev["accuracy"], dev["macro_f1"], dev["entity_f1"])
        rows.append(row)
    best = max(rows, key=lambda r:r["minimum"])
    folder = out/best["name"]
    hashes = fingerprints(folder)
    if best["minimum"] < .8 or hashes["head.npz"] != best["sha256"]:
        raise ValueError("Cannot freeze candidate")
    backup = out/("frozen-"+folder.name)
    backup.mkdir(exist_ok=True)
    for name in hashes:
        source = Path(__file__).with_name(name) if name.endswith(".py") else folder/name
        shutil.copyfile(source, backup/name)
    save(out/"selection2.json", dict(best=folder.name, iterations=rows, hashes=hashes))
    with (ROOT/"ARI_PROGRESS.md").open("a", encoding="utf8") as log:
        for row in rows:
            log.write(f"\n- {row['name']} · estrés de entidades {row['stress_entities']:.2%}, "
                      f"propuestas de validación {row['proposals']:.2%}, controles rechazados {row['denied']}.\n")
        log.write(f"\nSelección congelada por mínimo de validación, estrés, dev2 y host, {folder.name}.\n")


def second_test(kit, out):
    selection = load(out/"selection2.json")
    folder = out/selection["best"]
    if fingerprints(folder) != selection["hashes"]:
        raise ValueError("Frozen files changed")
    blind = out/"blind/fresh.jsonl"
    if hashlib.sha256(blind.read_bytes()).hexdigest() != "bf48dfbcfef20222eba7e963c57d2cb74b97dbb4826328d0d6746959af96fe8e":
        raise ValueError("Unexpected test")
    tagger = slots(folder/"literal.crfsuite")
    with np.load(folder/"head.npz", allow_pickle=False) as model:
        if not (folder/"fresh-checkpoint.json").exists():
            train = split(kit,1)+split(kit,2)+load(out/"v7/additional.json")
            prior = train+split(kit,3)+read(out/"blind/dev2.jsonl")+split(kit,4)+read(out/"blind/final.jsonl")
            seen = {normalize(r["entrada"]["texto"]) for r in prior}
            rows = read(blind)
            texts = {normalize(r["entrada"]["texto"]) for r in rows}
            if seen & texts or len(texts) != len(rows):
                raise ValueError("Cross-partition duplication")
            encoded = inputs(rows,tagger)
            report = evaluate(rows,encoded,model,folder,"fresh")
            checkpoint(folder,report,len(train),"Prueba independiente tras congelación","fresh")
            inclusive = decoded(encoded,classify(model,encoded),int(model["stage"]))
            gold = [set(r["objetivo"]["entidades_literales"].items()) for r in rows]
            pairs = [(g,set(e)) for g,(_,e,_) in zip(gold,inclusive,strict=True)]
            save(folder/"all-entities.json",dict(tp=sum(len(g&e) for g,e in pairs),
                 fp=sum(len(e-g) for g,e in pairs),fn=sum(len(g-e) for g,e in pairs)))
        if not (folder/"turns.json").exists():
            results = interpret_batch(model,tagger,[r["entrada"] for r in split(kit,3)+split(kit,4)])
            save(folder/"turns.json", dict(counts=Counter(r["result"]["status"] for r in results),
                 questions=Counter(q for r in results for q in r["result"].get("questions",[]))))


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("kit", type=Path)
    cli.add_argument("out", type=Path)
    cli.add_argument("operation", choices=["develop","freeze","final","extend","freeze2","final2","spoken","freeze3","sealed","robust","freeze4","audit"])
    cli.add_argument("--digest")
    args = cli.parse_args()
    kit, out = args.kit, args.out
    out.mkdir(exist_ok=True)
    if args.operation == "audit":
        return audit(kit,out,args.digest)
    if (out/"selection4.json").exists():
        raise ValueError("Audit campaign closed")
    if args.operation == "freeze4":
        return select_audit(out)
    if args.operation == "robust":
        for version in (17,18):
            benchmark(kit,out,version)
            robustness(out,version)
        return
    if args.operation == "sealed":
        return sealed_test(kit, out)
    if (out/"selection3.json").exists():
        raise ValueError("Third campaign closed")
    if args.operation == "freeze3":
        return lock_third(out)
    if args.operation == "spoken":
        train_spoken(kit, out)
        for version in range(10,17):
            benchmark(kit,out,version)
        return
    if args.operation == "final2":
        return second_test(kit,out)
    if (out/"selection2.json").exists():
        raise ValueError("Second campaign closed")
    if args.operation == "freeze2":
        return freeze_second(out)
    if args.operation == "extend":
        for version in range(7,len(PLAN)+1):
            if not (out/f"v{version}/proposals-final.json").exists():
                followup(kit,out,version)
        return
    if args.operation == "final":
        return final_score(kit,out)
    if (out/"selection.json").exists():
        raise ValueError("First campaign closed")
    if args.operation == "freeze":
        return freeze(out,6)
    if not (out/"train.json").exists():
        bootstrap(kit,out)
    for version, change in enumerate(PLAN[:6],1):
        folder = out/f"v{version}"
        if not (folder/"validation-checkpoint.json").exists():
            cycle(kit,out,version,change)
        if not (folder/"diagnosed.json").exists():
            measure_dev(kit,out,version)
            save(folder/"diagnosed.json",dict(done=True))



CHANGES = {
    18: 'Transposiciones únicas fuera de comillas para clasificación y extracción, pesos v11',
    17: 'Conservar identificadores numéricos y convenciones literales de 01 durante las correcciones',
    16: 'Descarte de borrador pendiente frente a negación, ubicación frente a búsqueda, pesos v11',
    15: 'Veto explícito de negaciones antes de generar un borrador, pesos v11',
    14: 'Reservar frente a separar, avisos, responsables, recurrencias y límites de actividad, pesos v11',
    13: 'Modalidad, límites de complementos, parentescos, encargos y canales, pesos v11',
    12: 'Verbo fuera del título y separación de motivo, persona y cita, pesos v11',
    11: "Nuevos órdenes sintácticos, contraste de negaciones, CRF estratificado y límites horarios del kit"
}


def train_spoken(kit, out):
    from ari_variants import spoken
    folder = out/"v11"
    folder.mkdir(exist_ok=True)
    if (folder/"head.npz").exists():
        return
    train = split(kit,1)+split(kit,2)
    extra = load(out/"v7/additional.json")
    spoken_rows = spoken(train,{normalize(r["entrada"]["texto"]) for r in train+extra})
    save(folder/"additional.json",extra+spoken_rows)
    rows = train+extra+spoken_rows
    assert len({normalize(r["entrada"]["texto"]) for r in rows+split(kit,3)}) == 87000
    save(folder/"robust.json",dict(seed=101,dropout=.28,iterations=45))
    literal = folder/"literal.crfsuite"
    if not literal.exists():
        fit_slots(train+random.Random(296).sample(extra,12000)+spoken_rows,literal,True)
    fit(rows,inputs(rows,slots(literal)),11,folder/"head.npz")


def benchmark(kit, out, version):
    import shutil
    folder = out/f"v{version}"
    folder.mkdir(exist_ok=True)
    if version > 11 and not (folder/"head.npz").exists():
        for name in ("literal.crfsuite","robust.json"):
            shutil.copyfile(out/"v11"/name,folder/name)
        with np.load(out/"v11/head.npz",allow_pickle=False) as reference:
            np.savez_compressed(folder/"head.npz", **{**dict(reference), "stage":version})
    tagger = slots(folder/"literal.crfsuite")
    with np.load(folder/"head.npz",allow_pickle=False) as model:
        for tag in ("validation","dev2","dev3"):
            if (folder/f"{tag}-checkpoint.json").exists():
                continue
            if tag == "dev3" and not (out/"blind/dev3.jsonl").exists():
                continue
            rows = split(kit,3) if tag == "validation" else read(out/f"blind/{tag}.jsonl")
            report = evaluate(rows,inputs(rows,tagger),model,folder,tag)
            checkpoint(folder,report,75000 if version == 10 else 85000,
                       PLAN[9] if version == 10 else CHANGES[version],tag)
    if not (folder/"stress.json").exists():
        stress_score(kit,out,version)
    if not (folder/"proposals.json").exists():
        proposals(out,version)
        proposals(out,version,True)


def conversations(model, tagger, folder):
    """Simulated session state only. Propagate the predicted draft, never the gold slots."""
    trials = 500
    drafts = [{} for _ in range(trials)]
    errors = []
    correct = Counter()
    for turn in range(4):
        entries, expected = [], []
        for i, draft in enumerate(drafts):
            title = ("la revisión","la consulta","la visita","la junta","la cena")[i%5]+" del grupo "+str(i+1)
            new_clock = f"a las {8+i%12:02d}:{(i//12%4)*15:02d}"
            new_day = f"el {1+i%28} de abril de 2031"
            if turn == 0:
                text = f"Agenda {title} mañana a las 14:30 para revisar los informes"
                context = {}
                target, values = "cita.crear_hora",dict(cita=title,fecha="mañana",hora="a las 14:30",motivo="revisar los informes")
            elif turn == 1:
                text = ("Corrijo, era ","Mejor déjala ","Mueve solo la hora, ","Quise decir ")[i%4]+new_clock
                context = dict(borrador=draft.copy()) if draft else {}
                target, values = "dialogo.corregir_hora",dict(hora=new_clock)
            elif turn == 2:
                text = ("Perdona, será ","Cambia solo el día a ","No, la fecha correcta es ","Mejor para ")[i%4]+new_day
                context = dict(borrador=draft.copy()) if draft else {}
                target, values = "dialogo.corregir_fecha",dict(fecha=new_day)
            else:
                text = ("Descarta la propuesta de ","Cancela solo el borrador de ","No apliques el cambio de ")[i%3]+title
                context = dict(pendiente="propuesta revisable de Ari", cita=draft["cita"]) if draft.get("cita") else {}
                target, values = "dialogo.descartar",{}
            entries.append(dict(texto=text,contexto=context))
            expected.append((target,values))
        examples = [(entry,*extract(tagger,entry["texto"])) for entry in entries]
        examples = corrected_inputs(examples,tagger,model)
        guesses = classify(model,examples)
        for i, ((entry, found, _), guess, (target,values)) in enumerate(zip(
                decoded(examples,guesses,int(model["stage"])),guesses,expected,strict=True)):
            actual = dict(found)
            if guess == target and all(actual.get(k)==v for k,v in values.items()):
                correct[str(turn)] += 1
            else:
                errors.append(dict(dialogue=i,turn=turn,expected=target,predicted=guess,
                                   missing=[k for k,v in values.items() if actual.get(k)!=v]))
            if turn == 0 and guess == "cita.crear_hora":
                drafts[i] = actual
            elif turn in (1,2) and guess == target and drafts[i]:
                key = "hora" if turn == 1 else "fecha"
                if key in actual:
                    drafts[i][key] = actual[key]
            elif turn == 3 and guess == "dialogo.descartar":
                drafts[i].clear()
    save(folder/"conversations-errors.json",errors)
    save(folder/"conversations.json",dict(trials=trials,correct_turns=correct,
         exact=trials-len({e["dialogue"] for e in errors}),remaining=sum(bool(d) for d in drafts)))


def lock_third(out):
    import shutil
    rows = []
    for version in range(10,17):
        folder = out/f"v{version}"
        row = summarize(folder)
        row["minimum"] = quality(row)
        for tag in ("dev2","dev3"):
            score = load(folder/f"{tag}-checkpoint.json")
            row[tag] = score
            row["minimum"] = min(row["minimum"],score["accuracy"],score["macro_f1"],score["entity_f1"])
        rows.append(row)
    # Break ties on broader validation, never the most recent test.
    best = max(rows,key=lambda r:(r["minimum"],r["dev3"]["macro_f1"],r["dev3"]["entity_f1"],int(r["name"][1:])))
    folder = out/best["name"]
    hashes = fingerprints(folder)
    if best["minimum"] < .8 or hashes["head.npz"] != best["sha256"]:
        raise ValueError("Validation gates not met")
    backup = out/("round3-"+folder.name)
    backup.mkdir(exist_ok=True)
    for name in hashes:
        source = Path(__file__).with_name(name) if name.endswith(".py") else folder/name
        shutil.copyfile(source,backup/name)
    manifest = dict(dev3="63ecbc514e7a151b586e1aa51cb3cd25a21cd3e6c8983f60fcbcc833dec24212",
                    sealed="3934601f691f823e07a435c6d11035e895bb310f500e33c64a031a07b9910bc5")
    if hashlib.sha256((out/"blind/dev3.jsonl").read_bytes()).hexdigest() != manifest["dev3"]:
        raise ValueError("Unexpected validation file")
    save(out/"selection3.json",dict(best=folder.name,hashes=hashes,iterations=rows,manifest=manifest))
    with (ROOT/"ARI_PROGRESS.md").open("a",encoding="utf8") as log:
        for row in rows:
            log.write(f"\n- {row['name']} · mínimo {row['minimum']:.2%}, estrés de entidades "
                      f"{row['stress_entities']:.2%}, propuestas {row['proposals']:.2%}, negativos {row['denied']}.\n")
        log.write(f"\nTercera selección cerrada con {folder.name}. Sin promoción.\n")


def sealed_test(kit, out):
    selection = load(out/"selection3.json")
    folder = out/selection["best"]
    if fingerprints(folder) != selection["hashes"]:
        raise ValueError("Frozen files changed")
    for name in ("dev3","sealed"):
        if hashlib.sha256((out/f"blind/{name}.jsonl").read_bytes()).hexdigest() != selection["manifest"][name]:
            raise ValueError("Changed evaluation set")
    tagger = slots(folder/"literal.crfsuite")
    with np.load(folder/"head.npz",allow_pickle=False) as model:
        if not (folder/"sealed-checkpoint.json").exists():
            train = split(kit,1)+split(kit,2)+load(out/("v7" if folder.name=="v10" else "v11")/"additional.json")
            prior = train+split(kit,3)+split(kit,4)
            for tag in ("dev2","dev3","final","fresh"):
                prior.extend(read(out/f"blind/{tag}.jsonl"))
            seen = {normalize(r["entrada"]["texto"]) for r in prior}
            rows = read(out/"blind/sealed.jsonl")
            texts = {normalize(r["entrada"]["texto"]) for r in rows}
            if seen & texts or len(texts)!=len(rows):
                raise ValueError("Cross-partition duplication")
            encoded = inputs(rows,tagger)
            report = evaluate(rows,encoded,model,folder,"sealed")
            checkpoint(folder,report,len(train),"Prueba sellada sin reajuste","sealed")
            decoded_rows = decoded(encoded,classify(model,encoded),int(model["stage"]))
            pairs = [(set(r["objetivo"]["entidades_literales"].items()),set(e))
                     for r,(_,e,_) in zip(rows,decoded_rows,strict=True)]
            save(folder/"sealed-all-entities.json",dict(tp=sum(len(g&e) for g,e in pairs),
                 fp=sum(len(e-g) for g,e in pairs),fn=sum(len(g-e) for g,e in pairs)))
        if not (folder/"conversations.json").exists():
            conversations(model,tagger,folder)
        if not (folder/"turns.json").exists():
            results = interpret_batch(model,tagger,[r["entrada"] for r in split(kit,3)+split(kit,4)])
            save(folder/"turns.json", dict(counts=Counter(r["result"]["status"] for r in results),
                 questions=Counter(q for r in results for q in r["result"].get("questions",[]))))




def perturb(rows):
    """One interior transposition per validation utterance when a command token is available."""
    import copy
    rng = random.Random(7239)
    cases = copy.deepcopy(rows)
    for row in cases:
        entry = row["entrada"]
        text = entry["texto"]
        values = list(row["objetivo"]["entidades_literales"].values())
        positions = []
        for hit in re.finditer(r"\b[^\W\d_]{6,}\b",text):
            for j in range(hit.start()+1,hit.end()-2):
                if text[j]!=text[j+1]:
                    positions.append(j)
        rng.shuffle(positions)
        for j in positions:
            changed = text[:j]+text[j:j+2][::-1]+text[j+2:]
            if all(v in changed for v in values):
                entry["texto"]=changed
                break
    return cases


def robustness(out, version):
    folder = out/f"v{version}"
    tagger = slots(folder/"literal.crfsuite")
    with np.load(folder/"head.npz",allow_pickle=False) as model:
        if not (folder/"typos.json").exists():
            dev = read(out/"blind/dev2.jsonl")+read(out/"blind/dev3.jsonl")
            rows = perturb(dev)
            save(folder/"perturbations.json",dict(changed=sum(x!=y for x,y in zip(dev,rows,strict=True))))
            evaluate(rows,inputs(rows,tagger),model,folder,"typos")
        if not (folder/"conversations.json").exists():
            conversations(model,tagger,folder)


def select_audit(out):
    import shutil
    rows = []
    for version in (17,18):
        folder = out/f"v{version}"
        row = summarize(folder)
        dialogue = load(folder/"conversations.json")
        row["dialogues"] = dialogue["exact"]/dialogue["trials"]
        row["minimum"] = min(quality(row),row["dialogues"])
        for tag in ("dev2","dev3","typos"):
            score = load(folder/f"{tag}.json")
            row[tag] = dict(accuracy=score["accuracy"],macro_f1=score["macro_f1"],entity_f1=score["entities"]["f1"])
            row["minimum"] = min(row["minimum"],*row[tag].values())
        rows.append(row)
    best = max(rows,key=lambda row:row["minimum"])
    folder = out/best["name"]
    hashes = fingerprints(folder)
    if best["minimum"] < .8 or best["sha256"] != hashes["head.npz"]:
        raise ValueError("Insufficient validation evidence")
    backup = out/("frozen-"+folder.name)
    backup.mkdir(exist_ok=True)
    for name in hashes:
        source = Path(__file__).with_name(name) if name.endswith(".py") else folder/name
        shutil.copyfile(source,backup/name)
    shutil.copyfile(folder/"robust.json",backup/"robust.json")
    save(out/"selection4.json",dict(best=folder.name,hashes=hashes,iterations=rows))
    with (ROOT/"ARI_PROGRESS.md").open("a",encoding="utf8") as log:
        for row in rows:
            log.write(f"\n- {row['name']} · propuestas {row['proposals']:.2%}, negativos {row['denied']}, "
                      f"diálogos {row['dialogues']:.2%}, validación con erratas {row['typos']['accuracy']:.2%}, "
                      f"F1 macro {row['typos']['macro_f1']:.2%}, entidades {row['typos']['entity_f1']:.2%}.\n")
        log.write(f"\nÚltima selección cerrada antes de auditar 300 ejemplos independientes, {folder.name}.\n")


def audit(kit, out, digest):
    selection = load(out/"selection4.json")
    folder = out/selection["best"]
    if fingerprints(folder)!=selection["hashes"]:
        raise ValueError("Different candidate")
    path = out/"blind/audit.jsonl"
    if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
        raise ValueError("Different audit data")
    tagger = slots(folder/"literal.crfsuite")
    with np.load(folder/"head.npz",allow_pickle=False) as model:
        if not (folder/"audit-checkpoint.json").exists():
            combined = split(kit,1)+split(kit,2)+load(out/"v11/additional.json")+split(kit,3)+split(kit,4)
            for tag in ("dev2","dev3","final","fresh","sealed"):
                combined.extend(read(out/f"blind/{tag}.jsonl"))
            seen = {normalize(r["entrada"]["texto"]) for r in combined}
            rows = read(path)
            texts = {normalize(r["entrada"]["texto"]) for r in rows}
            if len(texts)!=300 or len(rows)!=300 or seen & texts or set(Counter(map(label,rows)).values())!={6}:
                raise ValueError("Duplicated or unbalanced audit")
            encoded = inputs(rows,tagger)
            report = evaluate(rows,encoded,model,folder,"audit")
            checkpoint(folder,report,85000,"Auditoría final sin reajuste","audit")
            encoded = corrected_inputs(encoded,tagger,model)
            predicted = decoded(encoded,classify(model,encoded),int(model["stage"]))
            pairs = [(set(r["objetivo"]["entidades_literales"].items()),set(e))
                     for r,(_,e,_) in zip(rows,predicted,strict=True)]
            save(folder/"audit-all-entities.json",dict(sha256=digest,tp=sum(len(g&e) for g,e in pairs),
                 fp=sum(len(e-g) for g,e in pairs),fn=sum(len(g-e) for g,e in pairs)))
        if not (folder/"turns.json").exists():
            results = interpret_batch(model,tagger,[r["entrada"] for r in split(kit,3)+split(kit,4)])
            save(folder/"turns.json",dict(counts=Counter(r["result"]["status"] for r in results),
                questions=Counter(q for r in results for q in r["result"].get("questions",[]))))


if __name__ == "__main__":
    main()
