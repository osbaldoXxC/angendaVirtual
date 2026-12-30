from dataclasses import replace
from datetime import date, datetime, time, timedelta, timezone
from unittest import TestCase

from agenda_nlu.spanish_dates import normalize_spanish_date
from agenda_nlu.spanish_temporal import resolve_mentions
from agenda_nlu.spanish_times import normalize_time
from agenda_nlu.temporal_context import begin_temporal_context, clarify_temporal_context, inspect_temporal_context
from agenda_nlu.temporal_context_benchmark import compare_storage, measure
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.temporal_preparation import CivilDay, LocalEndpoint, TemporalInput


class TemporalContextTests(TestCase):
    def test_storage_comparison_protocol_with_explicit_double(self):
        clock = [0.0]
        fake_redis = {}
        commands = []

        def call(command, *args):
            commands.append((command, args))
            if command == "SET":
                key, value, option, ttl = args
                self.assertEqual(option, "EX")
                fake_redis[key] = (value, clock[0] + int(ttl))
                return "OK"
            if command == "GET":
                value, expiry = fake_redis[args[0]]
                return value if clock[0] < expiry else ""
            if command == "DEL":
                for key in args:
                    fake_redis.pop(key, None)
                return str(len(args))
            raise AssertionError(command)

        def wait(seconds):
            clock[0] += seconds

        report = compare_storage(call, wait, lambda: clock[0])
        self.assertTrue(report["ttl_expired"])
        self.assertEqual(len(report["workload_sha256"]), 64)
        for backend in ("ram", "redis"):
            self.assertEqual(report["results"][backend]["operations"], 16)
            self.assertEqual(report["results"][backend]["cross_scope_denied"], 8)
        self.assertEqual(fake_redis, {})
        self.assertEqual(commands[-1][0], "DEL")
        self.assertTrue(all(key.startswith("agenda-ap990-") for key in commands[-1][1]))

    def test_synthetic_windows_evict_whole_turns_and_never_guess(self):
        for compact in (False, True):
            with self.subTest(compact=compact):
                narrow = measure((8, 16, 32), 4, compact)
                full = measure((8, 16, 32), 32, compact)
                for row in (narrow, full):
                    self.assertEqual(row["critical"], 0)
                    self.assertEqual(row["denied"], 18)
                    self.assertEqual(row["correct"] + row["missing"], 15)
                self.assertGreater(narrow["missing"], 0)
                self.assertEqual(full["missing"], 0)

    def setUp(self):
        self.scope = TemporalScope(*(f"00000000-0000-4000-8000-{i:012d}" for i in range(1, 5)))
        self.now = datetime(2026, 10, 31, 12, tzinfo=timezone.utc)
        self.zone = "America/New_York"
        self.start = LocalEndpoint(CivilDay(date(2026, 11, 1)), time(1, 30))
        source = TemporalInput("TIMED", self.zone, self.now, timed_start=self.start)
        result = begin_temporal_context(self.scope, source, self.now)
        self.assertEqual(result.status, "clarification_required")
        self.context = result.context

    def test_inspection_retries_and_bad_offsets_do_not_extend_context(self):
        later = self.now + timedelta(minutes=29)
        checked = inspect_temporal_context(self.context, self.scope, 1, later, self.zone)
        self.assertEqual(checked.context.last_valid_interaction, self.now)
        for attempt in (self.start, replace(self.start, selected_offset=timedelta(hours=-6))):
            with self.subTest(attempt=attempt):
                reply = clarify_temporal_context(checked.context, self.scope, 1, later, self.zone,
                                                 "timed_start", attempt)
                self.assertEqual(reply.status, "clarification_required")
                self.assertEqual(reply.context.last_valid_interaction, self.now)
                self.assertEqual(reply.context.draft.revision, 1)
                expired = inspect_temporal_context(reply.context, self.scope, 1,
                                                   self.now + timedelta(minutes=30), self.zone)
                self.assertEqual(expired.status, "expired")
                self.assertIsNone(expired.context)

    def test_new_nonexistent_time_needs_a_new_answer_without_extending_expiry(self):
        gap = LocalEndpoint(CivilDay(date(2027, 3, 14)), time(2, 30))
        reply = clarify_temporal_context(self.context, self.scope, 1, self.now + timedelta(minutes=29),
                                         self.zone, "timed_start", gap)
        self.assertEqual(reply.status, "clarification_required")
        self.assertEqual(reply.context.draft.result.reason, "nonexistent")
        self.assertEqual(reply.context.draft.revision, 2)
        self.assertEqual(reply.context.last_valid_interaction, self.now)

    def test_revalidate_scope_and_revision_before_accepting_offset(self):
        later = self.now + timedelta(minutes=29)
        choice = replace(self.start, selected_offset=timedelta(hours=-5))
        for field in ("actor_id", "owner_id", "session_id", "dialogue_id"):
            other = replace(self.scope, **{field: "00000000-0000-4000-8000-000000000009"})
            reply = clarify_temporal_context(self.context, other, 1, later, self.zone, "timed_start", choice)
            self.assertEqual(reply.status, "stale")
            self.assertIsNone(reply.context)
        valid = clarify_temporal_context(self.context, self.scope, 1, later, self.zone, "timed_start", choice)
        self.assertEqual(valid.status, "ready")
        self.assertEqual(valid.context.last_valid_interaction, later)
        self.assertEqual(valid.context.draft.revision, 2)
        retry = clarify_temporal_context(valid.context, self.scope, 1, later, self.zone, "timed_start", choice)
        self.assertEqual(retry.status, "stale")
        self.assertIsNone(retry.context)

    def test_late_clarification_cannot_recover_an_expired_draft(self):
        choice = replace(self.start, selected_offset=timedelta(hours=-5))
        deadline = self.now + timedelta(minutes=30)
        late = clarify_temporal_context(
            self.context, self.scope, 1, deadline, self.zone, "timed_start", choice,
        )
        self.assertEqual(late.status, "expired")
        self.assertIsNone(late.context)
        # The caller must discard its old copy; an empty result cannot be used
        # to reconstruct a confirmed proposal or renew the original deadline.
        retry = clarify_temporal_context(
            late.context, self.scope, 1, deadline, self.zone, "timed_start", choice,
        )
        self.assertEqual(retry.status, "stale")
        self.assertIsNone(retry.context)

    def test_midnight_requires_review_without_refreshing_inactivity(self):
        before = datetime(2026, 12, 17, 5, 59, tzinfo=timezone.utc)
        source = TemporalInput("DATE_ONLY", "America/Guatemala", before, civil_start=CivilDay(relative="tomorrow"))
        initial = begin_temporal_context(self.scope, source, before).context
        result = inspect_temporal_context(initial, self.scope, 1, before + timedelta(minutes=1), source.zone)
        self.assertEqual(result.status, "changed")
        self.assertEqual(result.context.draft.result.civil_start, date(2026, 12, 18))
        self.assertEqual(result.context.last_valid_interaction, before)

    def test_offset_choice_stays_bound_to_the_zone_and_the_endpoint(self):
        end = LocalEndpoint(self.start.day, time(1, 45))
        source = TemporalInput("TIMED", self.zone, self.now, timed_start=self.start, timed_end=end)
        pending = begin_temporal_context(self.scope, source, self.now).context
        choice = replace(self.start, selected_offset=timedelta(hours=-4))
        chosen_end = replace(end, selected_offset=timedelta(hours=-5))
        start_resolved = clarify_temporal_context(pending, self.scope, 1, self.now,
                                                  self.zone, "timed_start", choice)
        ready = clarify_temporal_context(start_resolved.context, self.scope, 2, self.now,
                                         self.zone, "timed_end", chosen_end)
        self.assertEqual(ready.status, "ready")
        later = self.now + timedelta(minutes=1)
        same = inspect_temporal_context(ready.context, self.scope, 3, later, self.zone)
        self.assertEqual(same.status, "ready")
        self.assertEqual(same.context.draft.revision, 3)
        zone = "America/Detroit"  # Both old offsets are also possible in Detroit.
        changed = inspect_temporal_context(ready.context, self.scope, 3, later, zone)
        self.assertEqual(changed.status, "clarification_required")
        self.assertEqual(changed.context.draft.revision, 4)
        self.assertEqual(changed.context.draft.result.field, "timed_start")
        self.assertIsNone(changed.context.draft.source.timed_start.selected_offset)
        self.assertIsNone(changed.context.draft.source.timed_end.selected_offset)
        self.assertIsNone(changed.context.draft.result.starts_at_utc)
        self.assertEqual(changed.context.last_valid_interaction, self.now)
        retry = clarify_temporal_context(changed.context, self.scope, 3, later,
                                         zone, "timed_start", choice)
        self.assertEqual(retry.status, "stale")
        next_choice = clarify_temporal_context(changed.context, self.scope, 4, later,
                                               zone, "timed_start", choice)
        self.assertEqual(next_choice.status, "clarification_required")
        self.assertEqual(next_choice.context.draft.result.field, "timed_end")

    def test_offset_choice_cannot_follow_today_into_a_day_with_two_offsets(self):
        before = datetime(2026, 11, 1, 3, 59, tzinfo=timezone.utc)
        endpoint = LocalEndpoint(CivilDay(relative="today"), time(1, 30), timedelta(hours=-4))
        source = TemporalInput("TIMED", self.zone, before, timed_start=endpoint)
        initial = begin_temporal_context(self.scope, source, before)
        self.assertEqual(initial.status, "ready")
        after = before + timedelta(minutes=1)
        changed = inspect_temporal_context(initial.context, self.scope, 1, after, self.zone)
        self.assertEqual(changed.status, "clarification_required")
        self.assertEqual(changed.context.draft.revision, 2)
        self.assertEqual(changed.context.draft.result.reason, "ambiguous")
        self.assertIsNone(changed.context.draft.source.timed_start.selected_offset)
        self.assertEqual(len(changed.context.draft.result.candidates), 2)
        self.assertEqual(changed.context.last_valid_interaction, before)


class SpanishTemporalTests(TestCase):
    def request(self, day="mañana", zone="America/Guatemala", kind="TIMED", **fields):
        return resolve_mentions(kind, day=day, zone=zone,
                                reference=datetime(2026, 12, 13, 1, tzinfo=timezone.utc), **fields)

    def test_weekday_requires_a_matching_explicit_date(self):
        reference = datetime(2026, 12, 13, 1, tzinfo=timezone.utc)
        for expression in ("martes", "el martes", "próximo martes", "martes 15 de diciembre"):
            with self.subTest(expression=expression):
                result = normalize_spanish_date(expression, reference, "America/Guatemala")
                self.assertEqual(result.status, "clarification_required")
                self.assertIsNone(result.start)
        confirmed = normalize_spanish_date("martes 15 de diciembre de 2026", reference, "America/Guatemala")
        self.assertEqual(confirmed.start, date(2026, 12, 15))
        mismatch = normalize_spanish_date("lunes 15 de diciembre de 2026", reference, "America/Guatemala")
        self.assertEqual(mismatch.status, "clarification_required")
        self.assertIsNone(mismatch.start)

    def test_time_boundaries_and_unqualified_twelve(self):
        self.assertEqual(normalize_time("al mediodía").value, time(12))
        self.assertEqual(normalize_time("a la medianoche").value, time(0))
        for malformed in ("000", "012", "023", "023 y media", "24:00"):
            self.assertEqual(normalize_time(malformed).status, "invalid")
        ambiguous = normalize_time("a las doce")
        self.assertEqual(ambiguous.status, "ambiguous")
        self.assertIsNone(ambiguous.value)
        self.assertEqual(ambiguous.candidates, (time(0), time(12)))

    def test_no_zone_fallback(self):
        reference = datetime(2026, 12, 13, 1, tzinfo=timezone.utc)
        missing = normalize_spanish_date("mañana", reference, "")
        unknown = normalize_spanish_date("15 de diciembre de 2026", reference, "Unknown/Zone")
        self.assertEqual(missing.status, "invalid")
        self.assertEqual(unknown.status, "unavailable")
        self.assertIsNone(missing.start)
        self.assertIsNone(unknown.start)

    def test_local_date_and_elapsed_duration(self):
        result = self.request(start="a las cuatro de la tarde", duration="una hora").result
        self.assertEqual(result.starts_at_utc, datetime(2026, 12, 13, 22, tzinfo=timezone.utc))
        self.assertEqual(result.ends_at_utc - result.starts_at_utc, timedelta(hours=1))
        self.assertIsNone(self.request(start="16:00").result.ends_at_utc)
        self.assertIsNone(self.request(start="16:00", end="17:30", duration="una hora").result)
        self.assertIn("04:00 o 16:00", self.request(start="a las cuatro").question)

    def test_calendar_date_interval(self):
        result = self.request(day="de hoy a mañana", kind="ALL_DAY").result
        self.assertEqual(result.civil_start, date(2026, 12, 12))
        self.assertEqual(result.civil_end, date(2026, 12, 14))
        self.assertIsNone(self.request(kind="ALL_DAY", end_day="pasado mañana").result)
        self.assertIsNone(self.request(kind="DATE_ONLY", start="14:00").result)

    def test_clock_changes_require_explicit_choice(self):
        gap = self.request("8 de marzo de 2026", "America/New_York", start="02:30")
        self.assertEqual(gap.result.reason, "nonexistent")
        fold = self.request("1 de noviembre de 2026", "America/New_York", start="01:30")
        self.assertEqual(len(fold.result.candidates), 2)
        choice = fold.result.candidates[1]
        confirmed = self.request("1 de noviembre de 2026", "America/New_York",
                                 start="01:30", start_offset=choice.utc_offset)
        self.assertEqual(confirmed.result.starts_at_utc, choice.instant_utc)

    def test_civil_dates_match_a05_without_midnight_or_zone_shift(self):
        for zone in ("Pacific/Kiritimati", "America/Guatemala"):
            day = self.request("martes 2026-12-15", zone, "DATE_ONLY").result
            self.assertEqual(day.civil_start, date(2026, 12, 15))
            self.assertIsNone(day.civil_end)
            self.assertIsNone(day.starts_at_utc)
            whole = self.request("el 2028-02-29", zone, "ALL_DAY").result
            self.assertEqual((whole.civil_start, whole.civil_end),
                             (date(2028, 2, 29), date(2028, 3, 1)))
            self.assertIsNone(whole.starts_at_utc)
        span = self.request("de 2026-12-31 a 2027-01-01", kind="ALL_DAY").result
        self.assertEqual(span.civil_end, date(2027, 1, 2))
        for invalid in ("2026-02-29", "2026-1-05", "0000-01-01", "lunes 2026-12-15", "2026-12-15T00:00Z"):
            self.assertIsNone(self.request(invalid, kind="DATE_ONLY").result)
        self.assertIsNone(self.request("9999-12-31", kind="ALL_DAY").result)

    def test_dst_question_names_the_endpoint_and_only_real_options(self):
        fields = dict(day="2026-11-01", zone="America/New_York", start="00:30", end="01:30")
        question = self.request(**fields).question
        self.assertIn("fin", question)
        self.assertIn("UTC-04:00 o UTC-05:00", question)
        invalid = self.request(**fields, end_offset=timedelta(hours=-6))
        self.assertEqual(invalid.result.reason, "invalid_choice")
        self.assertEqual(invalid.question, question)
        for hour in (4, 5):
            chosen = self.request(**fields, end_offset=timedelta(hours=-hour))
            self.assertIsNone(chosen.question)
            self.assertEqual(chosen.result.ends_at_utc,
                             datetime(2026, 11, 1, hour + 1, 30, tzinfo=timezone.utc))
        half = self.request("2026-04-05", "Australia/Lord_Howe", start="01:45")
        self.assertIn("UTC+11:00 o UTC+10:30", half.question)
