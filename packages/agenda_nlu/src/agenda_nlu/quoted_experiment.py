"""Paired training families for two different actions on identical fictitious titles."""
import torch

from .auto_pipeline import read, save, check
from .context_training import DOCS
from .owner_approval import local_directory
from .slot_experiment import experiment
from .slot_templates import pairs, templates


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        previous = read(DOCS/"EVIDENCIA-AMPLIACION-ENTIDADES.json")
        report = experiment(root, patterns=[*templates(), *pairs()])
        check(previous["synthetic_sha256"], report["synthetic_sha256"])
        check(previous["development"]["validation_sha256"], report["development"]["validation_sha256"])
        report["comparison_directory"] = previous["development"]["directory"]
        save(DOCS/"EVIDENCIA-TITULOS-LITERALES.json",report)
        print(report["by_intent"],report["development"]["validation_frames"],report["after"]["metrics"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
