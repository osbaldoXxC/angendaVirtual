"""Recreate the frozen interval comparison without fitting superseded labels."""
from collections import Counter

from .auto_pipeline import check, read
from .civil_experiment import extend
from .context_training import DOCS
from .curation import encode, prepare
from .pilot import digest, read_lines
from .quoted_experiment import historical_rows
from .subword_turn import quoted_evidence


def historical_intervals(root,accepted,conflicts):
    base = quoted_evidence(DOCS)
    original = historical_rows(root)
    cycle = prepare(root,accepted,conflicts,version="curated-es-v6")
    current = list(read_lines(root/cycle["development"]["file"]))
    check(digest(encode(current)),cycle["development"]["sha256"])
    additions = extend(original,current,method="literal-es-v1")
    counts = dict(sorted(Counter(r["provenance"]["template_family"] for r in additions).items()))
    previous = read(DOCS/"EVIDENCIA-CORRECCION-LITERAL.json")
    check(previous["baseline_sha256"],base["input_sha256"])
    check({k:v for k,v in counts.items() if k!="consulta_busqueda:02"},previous["additions"])
    if not counts.get("consulta_busqueda:02"):
        raise ValueError("No literal date intervals to compare")
    check(len(additions),cycle["selected"]["train"]["literal_grammar"])
    combined = original+additions
    check(digest(encode(combined)),read(DOCS/"EVIDENCIA-INTERVALOS-LITERALES.json")["development"]["input_sha256"])
    return combined


if __name__=="__main__":
    from .reference_roles_experiment import main
    main()
