import unittest
from unittest.mock import patch

from agenda_nlu import isolated_profile as profile


class IsolatedProfileTests(unittest.TestCase):
    def test_canonical_hash_and_order(self):
        self.assertEqual(profile.frame_hashes([{"b": 2, "a": "ñ"}]), profile.frame_hashes([{"a": "ñ", "b": 2}]))
        self.assertNotEqual(profile.frame_hashes([{"a": 1}, {"a": 2}]), profile.frame_hashes([{"a": 2}, {"a": 1}]))

    def test_compare_and_guards(self):
        children = {name: {"frame_sha256": ["a"] * 139, "validation_sha256": "same", "pid": i}
                    for i, name in enumerate(profile.CONFIGS)}
        children["int8_2_threads"]["frame_sha256"][3] = "b"
        self.assertEqual(profile.compare(children)["int8_2_threads"], 1)
        children["int8_1_thread"]["pid"] = 0
        with self.assertRaises(ValueError):
            profile.compare(children)
        children["int8_1_thread"]["pid"] = 1
        children["int8_1_thread"]["validation_sha256"] = "other"
        with self.assertRaises(ValueError):
            profile.compare(children)

    def test_architecture_path(self):
        self.assertEqual(profile.report_path("AMD64").name, "EVIDENCIA-PERFIL-AISLADO-AMD64.json")
        with self.assertRaises(ValueError):
            profile.report_path("unknown")

    def test_invalid_child_is_rejected(self):
        with patch("sys.argv", ["profile", "--child", "bogus"]), self.assertRaises(SystemExit):
            profile.main()


if __name__ == "__main__":
    unittest.main()
