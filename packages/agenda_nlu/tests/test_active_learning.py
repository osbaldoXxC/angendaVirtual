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
