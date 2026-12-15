"""Reconstruct the old comparison input in memory. Only corrected roles may train."""
from .auto_pipeline import check
from .context_training import DOCS
from .curation import encode
from .pilot import digest
from .slot_experiment import prepare_families
from .slot_templates import pairs, templates
from .subword_turn import quoted_evidence


def historical_rows(root):
    # Reproduce IDs, text and provenance before replacing the legacy slot label.
    rows,extra,*_ = prepare_families(root,patterns=[*templates(),*pairs()],legacy_titles=True)
    check(digest(encode(rows+extra)),quoted_evidence(DOCS)["input_sha256"])
    return rows+extra


if __name__=="__main__":
    from .reference_roles_experiment import main
    main()
