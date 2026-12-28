from copy import deepcopy
from pathlib import Path
from unittest import TestCase

from agenda_nlu.civil_probe import probes
from agenda_nlu.integral_turn import interpret


def prediction(row):
    return dict(
        status="experimental_candidate", intent="CREATE_EVENT", entity_source="crf",
        entities=[
            dict(label=e["label"], start=e["start"], end=e["end"], text=e["value"])
            for e in row["entities"]
        ],
    )


def models(primary, creation):
    return {
        "primary": (Path("primary"), lambda *_: primary),
        "creation": (Path("creation"), lambda *_: creation),
        "secondary": (Path("secondary"), lambda *_: primary),
    }


class IntegralCivilTest(TestCase):
    def test_inclusive_ranges_reconcile_exact_second_date(self):
        for short in (False, True):
            for row in probes(short=short):
                if not row["group"].endswith("range"):
                    continue
                with self.subTest(text=row["text"]):
                    creation = prediction(row)
                    primary = deepcopy(creation)
                    primary["entities"][2]["label"] = "DATE"
                    before = deepcopy(primary)
                    result = interpret(row["text"], models(primary, creation))

                    self.assertEqual(result, dict(status="candidate", candidate=dict(
                        intent="CREATE_EVENT", entities=row["entities"],
                    )))
                    self.assertEqual(primary, before)

    def test_inclusive_range_temporal_conflicts_still_require_clarification(self):
        row = next(row for row in probes(short=True) if row["group"] == "probe-free_range")
        creation = prediction(row)
        primary = deepcopy(creation)
        primary["entities"][2]["label"] = "DATE"
        for component, conflict, change in (
            ("primary", "offset", lambda spans: spans[2].update(start=spans[2]["start"] + 1)),
            ("primary", "wrong date", lambda spans: spans[2].update(text="8 de octubre de 2030")),
            ("primary", "wrong start role", lambda spans: spans[1].update(label="END_DATE")),
            ("primary", "duplicate", lambda spans: spans.insert(3, dict(spans[2]))),
            ("primary", "wrong availability", lambda spans: spans[4].update(text="ocupado")),
            ("primary", "unexpected clock", lambda spans: spans.append(dict(label="TIME", text="12:00"))),
            ("creation", "wrong end role", lambda spans: spans[2].update(label="DATE")),
            ("creation", "offset", lambda spans: spans[2].update(end=spans[2]["end"] + 1)),
            ("creation", "missing availability", lambda spans: spans.pop(4)),
            ("creation", "wrong bare title", lambda spans: spans[0].update(text="Otro título")),
        ):
            with self.subTest(component=component, conflict=conflict):
                modified = deepcopy(primary if component == "primary" else creation)
                change(modified["entities"])
                selected = (modified, creation) if component == "primary" else (primary, modified)

                result = interpret(row["text"], models(*selected))

                self.assertEqual(result["status"], "clarification_required")
                self.assertNotIn("candidate", result)

    def test_matching_decoders_cannot_replace_literal_civil_spans(self):
        row = next(row for row in probes(short=False) if row["group"] == "probe-free_range")
        for conflict, change in (
            ("wrong availability", lambda spans: spans[4].update(text="ocupado")),
            ("missing availability", lambda spans: spans.pop(4)),
            ("unexpected clock", lambda spans: spans.append(dict(label="TIME", text="12:00"))),
        ):
            with self.subTest(conflict=conflict):
                creation = prediction(row)
                change(creation["entities"])
                primary = deepcopy(creation)
                primary["entities"][2]["label"] = "DATE"

                result = interpret(row["text"], models(primary, creation))

                self.assertEqual(result["status"], "clarification_required")
                self.assertNotIn("candidate", result)
