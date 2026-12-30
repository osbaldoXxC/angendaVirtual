"""Compare title repairs and a development-only, monotone frame supplement."""
import torch

from .auto_pipeline import check, save
from .frame_cycle import DOCS
from .frame_reply import _CLOCK_REPLY
from .frame_specialist import paired
from .lexical_evaluation import REQUIRED, evaluate_cycle
from .subword_turn import load_predictor
from .title_cycle import inputs


def supplement(primary, secondary):
    """Preserve full frames and literal slots. Never promote a new mutation."""
    directory, original = primary
    other, expert = secondary

    def predict(selected, text):
        before = original(selected, text)
        intent = before["intent"]
        if (before.get("status") != "experimental_candidate" or before.get("entity_source") != "crf"
                or intent == "OUT_OF_SCOPE"):
            return before
        clock = _CLOCK_REPLY.fullmatch(text)
        required = REQUIRED.get(intent)
        known = {e["label"] for e in before["entities"]}
        if not clock and (not required or required <= known):
            return before
        after = expert(other, text)
        if after["intent"] == "OUT_OF_SCOPE":
            return after
        if after.get("status") != "experimental_candidate" or after.get("entity_source") != "crf":
            return before
        if clock:
            start, end = clock.span("clock")
            expected = [dict(label="TIME", start=start, end=end, text=clock["clock"])]
            # A literal response still needs a matching live draft in frame_reply.
            if after["intent"] == "PROVIDE_INFORMATION" and after["entities"] == expected:
                return after
            return before
        if after["intent"] != intent or intent == "PROVIDE_INFORMATION":
            return before
        new = [e["label"] for e in after["entities"]]
        if (not required <= set(new) or set(new) - known - required or len(set(new)) != len(new)
                or any(slot not in after["entities"] for slot in before["entities"])):
            return before
        return after
    return directory, predict


def combined(root, model, *, int8, base, lexical):
    check(model["validation_sha256"], lexical["validation_sha256"])
    return supplement(paired(root, model, int8=int8, creation=base),
                      load_predictor(root, lexical, int8=int8))


if __name__ == "__main__":
    torch.set_num_threads(1)
    save(DOCS / "EVIDENCIA-TITULOS-COLOQUIAL.json", evaluate_cycle(inputs(), combined))
