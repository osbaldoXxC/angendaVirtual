import hashlib
import hmac
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from agenda_nlu import active_learning as active
from agenda_nlu.pilot import digest


class ActiveLearningTest(TestCase):
    def test_only_validated_automatic_train_drafts_overlay_raw_votes(self):
        from agenda_nlu.curation import encode, save_version
        text = "Agéndame la consulta"
        rows = {k:dict(id=k,text=text) for k in "abc"}
        index = {k:dict(group=k,split="train" if k!="c" else "validation",
                        text_sha256=digest(text.encode())) for k in rows}
        weak = {k:dict(issues=["critical"],flags=["multiple"],intents=["DELETE_EVENT"],entities=[])
                for k in rows}
        def record(k):
            return dict(id=k,group=k,text=text,intent="CREATE_EVENT",source="curated-es-v3/agreement",
                        entities=[dict(label="EVENT_TITLE",value="consulta",start=12,end=20)],
                        reviewed_by_human=False,split=index[k]["split"])
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            kept = save_version(root, "development", encode([record("a"),record("c")]))
            excluded = save_version(root, "quarantine", encode([dict(id="b",reason="self_correction")]))
            curation = dict(version="curated-es-v3",development=kept,quarantine=excluded)
            overlay = active.training_drafts(root, curation, rows, index, weak)
            self.assertEqual(weak["a"]["intents"], ["DELETE_EVENT"])
            self.assertEqual(overlay["a"]["intents"], ["CREATE_EVENT"])
            self.assertEqual(overlay["a"]["entities"][0]["action"],0)
            self.assertEqual(overlay["a"]["flags"],[])
            self.assertEqual(overlay["b"]["intents"],[])
            self.assertEqual(overlay["b"]["flags"],["correction"])
            self.assertEqual(overlay["c"],weak["c"])
            selected,_ = active.select(rows,index,overlay,{})
            self.assertIn("self_correction",selected["b"])
            (root/kept["file"]).write_bytes(b"changed")
            with self.assertRaises(ValueError):
                active.training_drafts(root, curation, rows, index, weak)

    def test_review_only_uncertain_train_and_fixed_blind_sample(self):
        index = {k:dict(group=k, split=s) for k,s in zip("abcdeft",
                 ["train","train","train","validation","holdout","holdout","test"])}
        drafts = {k:dict(issues=["critical"] if k in "cdt" else [],
                         flags=[], intents=["CREATE_EVENT"]) for k in index}
        scores = {"a":dict(intent="CREATE_EVENT", confidence=.5, margin=.1, invalid_bio=False)}
        selected, blind = active.select(index,index,drafts,scores,evaluation=1)
        self.assertEqual(set(selected), {"a","c"})
        self.assertIn(blind[0], "ef")
        self.assertEqual(active.select(index,index,drafts,scores,evaluation=1,
                                      reviewed=set(blind+["a"])), ({"c":["critical"]},[]))

    def test_selective_signature_links_and_unicode(self):
        catalog = active.load_catalog()
        key = bytes(range(32))
        row = dict(id="test", text="📅 reunión")
        assignment = {"test":dict(group="sample",split="train")}
        stamp = "2026-07-02T00:00:00+00:00"
        item = dict(id="test", text_sha256=digest(row["text"].encode()),
                    guide_version=active.guide_version(catalog), reviewer_id="titular",
                    intents=["CREATE_EVENT"], flags=[], recorded_at=stamp,
                    entities=[dict(start=2,end=9,label="EVENT_TITLE",value="reunión",action=0)],
                    context=dict(mode="standalone",previous_id=None))
        with TemporaryDirectory() as tmp, patch.object(active, "read_state",
                return_value=({"test":row},assignment,{})):
            directory = Path(tmp)
            (directory/"partitions.json").write_bytes(b"{}")
            path = directory/"fixture.json"
            blob = json.dumps(dict(purpose=active.PURPOSE, partition=digest(b"{}"),
                                   approved_at=stamp, items=[item]))
            path.write_text(json.dumps(dict(payload=blob,signature=hmac.new(
                key,blob.encode(),hashlib.sha256).hexdigest())),encoding="utf8")
            record = active.verify_selective(path,directory,key)["test"]
            self.assertEqual(record["bio"][1][2], "B-EVENT_TITLE")
            with self.assertRaises(ValueError):
                active.verify_selective(path,directory,bytes(32))
            assignment["test"]["split"]="test"
            with self.assertRaises(ValueError):
                active.verify_selective(path,directory,key)
            for invalid in (dict(start=3),dict(action=1)):
                item["entities"][0].update(start=2)
                item["entities"][0].update(invalid)
                with self.assertRaises(ValueError):
                    active.check_links(item,row,{"test":row},assignment,catalog)

    def test_signed_holdout_decisions_must_be_in_the_fixed_sample(self):
        holdout = [f"blind-{i:02}" for i in range(50)]
        rows = {identity: dict(id=identity, text=f"Consulta {identity}") for identity in holdout}
        index = {identity: dict(group=f"group-{i // 2}", split="holdout")
                 for i, identity in enumerate(holdout)}
        _, sample = active.select(rows, index, {}, {}, budget=0, evaluation=48)
        self.assertEqual(len(sample), 48)
        outside = sorted(rows.keys() - set(sample))[0]
        rows["train"] = dict(id="train", text="Consulta mis citas")
        index["train"] = dict(group="training", split="train")
        key = bytes(range(32))
        stamp = "2026-07-02T00:00:00+00:00"
        version = active.guide_version(active.load_catalog())

        def signed_decision(identity):
            return dict(id=identity, text_sha256=digest(rows[identity]["text"].encode()),
                        guide_version=version, reviewer_id="titular", intents=["QUERY_EVENTS"],
                        flags=[], recorded_at=stamp, entities=[], context=dict(mode="standalone", previous_id=None))

        with TemporaryDirectory() as tmp, patch.object(active, "read_state", return_value=(rows, index, {})):
            directory = Path(tmp)
            (directory / "partitions.json").write_bytes(b"{}")
            path = directory / "fixture.json"

            def write_envelope(*identities):
                blob = json.dumps(dict(purpose=active.PURPOSE, partition=digest(b"{}"), approved_at=stamp,
                                       items=[signed_decision(identity) for identity in identities]))
                path.write_text(json.dumps(dict(payload=blob, signature=hmac.digest(key, blob.encode(), "sha256").hex())),
                                encoding="utf8")

            write_envelope("train", sample[0], sample[-1])
            self.assertEqual(set(active.verify_selective(path, directory, key)), {"train", sample[0], sample[-1]})

            write_envelope(sample[0], outside)
            with self.assertRaisesRegex(ValueError, "Outside the fixed blind sample"):
                active.verify_selective(path, directory, key)
