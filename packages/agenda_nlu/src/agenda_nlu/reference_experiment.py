"""Train-only contrast sets for identifying a quoted appointment across actions."""
from .auto_pipeline import models, read, save
from .corpus5000 import load_package
from .curation import checked, encode, save_version
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .short_commands import _normalized
import re

TITLES = ("Visita técnica","Control anual","Entrega de planos","Consulta de seguimiento",
          "Revisión trimestral","Entrevista inicial","Cierre de mes","Taller regional")
STEMS = {"CANCEL_EVENT":("Cancela","Cancela la cita","Cancelar mi reunión","Por favor, cancela mi cita"),
         "CREATE_EVENT":("Crea una cita titulada","Agenda una reunión llamada"),
         "QUERY_EVENTS":("Busca la cita","Consulta la reunión")}


def generate(rows, candidates):
    # Skip whole quoted title families if they collide with an existing template.
    pattern = re.compile(r'["«][^"«»]+["»]')
    def family(text):
        return pattern.sub("{}",_normalized(text).strip(".!"))
    occupied = {family(x["text"]) for x in [*rows,*candidates.values()]}
    groups = {x["group"] for x in rows}
    for intent,stems in STEMS.items():
        for stem in stems:
            shape = family(stem+' «título»')
            group = "quoted-"+digest(shape.encode())[:16]
            if shape in occupied or group in groups:
                continue
            occupied.add(shape)
            for i,title in enumerate(TITLES):
                left,right = ("«","»") if i%2 else ('"','"')
                text = f"{stem} {left}{title}{right}"
                start = text.index(title)
                span = dict(start=start,end=start+len(title),value=title,
                            label="EVENT_TITLE" if intent=="CREATE_EVENT" else "EVENT_REFERENCE")
                yield checked(dict(id=f"{group}-{i}",text=text,group=group,intent=intent,entities=[span],
                                   split="train",source="synthetic-quoted-v1",reviewed_by_human=False))


def run(directory):
    cycle = read(directory/"cycle.json")
    short = cycle.get("short_experiment",{})
    source = short["data"] if short.get("selected") else cycle["development"]
    path = directory/source["file"]
    if digest(path.read_bytes())!=source["sha256"]:
        raise ValueError("Dataset changed")
    rows = list(read_lines(path))
    extra = list(generate(rows,load_package()[0]))
    if not extra:
        return {"generated":0}
    data = save_version(directory,"development",encode(rows+extra))
    baseline = directory/cycle["model"]
    if read(baseline/"report.json")["input_sha256"]!=source["sha256"]:
        raise ValueError("Inconsistent model and development version")
    output,_ = models(directory,data,baseline=baseline)
    report = dict(scope="Development validation only. No cancellation ground truth in validation.",
                  generated=len(extra),model=output.name,baseline=baseline.name,
                  hybrid=read(output/"hybrid.json"),data=data)
    save(output/"references.json",report)
    return report


if __name__=="__main__":
    print(run(local_directory()/"weak"))
