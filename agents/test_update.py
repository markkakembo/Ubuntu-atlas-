"""python3 -m unittest agents/test_update.py : the verifier's rules, with no network."""
import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import update as u

ISO = ["A", "B", "C", "D", "E", "F"]


def civs(key="life_exp", v=60.0, year=2024):
    return {i: {key: v + k, "years": {key: year}} for k, i in enumerate(ISO)}


def check(series, base=None, **more):
    bb = {"civs": base or civs(), "wdi": {"life_exp": series}, **more}
    u.verifier(bb)
    return bb


def same(**change):
    s = {i: {2024: 60.0 + k} for k, i in enumerate(ISO)}
    for i, v in change.items():
        s[i].update(v)
    return s


class Verifier(unittest.TestCase):
    def test_newer_year_is_accepted(self):
        self.assertEqual(check(same(A={2025: 60.6}))["ok"], {"A": {"life_exp": [60.6, 2025, 60.0, 2024, "wdi"]}})

    def test_same_figures_change_nothing(self):
        bb = check(same())
        self.assertEqual((bb["ok"], bb["same"]), ({}, 6))

    def test_wrong_series_is_refused_whole(self):
        bb = check({i: {2024: 90.0 + k, 2025: 70} for k, i in enumerate(ISO)})
        self.assertEqual(bb["ok"], {})
        self.assertIn("does not match", bb["refused"][0]["why"])

    def test_big_jump_is_held(self):
        bb = check(same(A={2025: 72.0}))
        self.assertEqual((bb["ok"], bb["held"][0]["iso"]), ({}, "A"))

    def test_impossible_value_is_refused(self):
        bb = check(same(A={2025: 200.0}))
        self.assertEqual((bb["ok"], len(bb["refused"])), ({}, 1))

    def test_never_goes_back_in_time(self):
        s = same()
        s["A"] = {2020: 58.0}
        bb = check(s)
        self.assertIn("older", bb["refused"][0]["why"])

    def test_running_total_cannot_fall(self):
        base = civs()
        base["A"]["mpox"] = {"cases": 100, "through": "2026-01-01"}
        bb = check(same(), base, mpox={"A": ("2026-05-01", 90)})
        self.assertIn("cannot fall", bb["refused"][0]["why"])
        bb = check(same(), base, mpox={"A": ("2025-05-01", 90)})
        self.assertIn("older", bb["refused"][0]["why"])

    def test_dead_scout_does_not_stop_the_rest_or_overwrite(self):
        def dead(bb):
            raise ConnectionError("down")
        crew = [("dead", dead, [], ["wdi"]), ("quakes", lambda bb: bb.update(quakes=[]), [], ["quakes"])] + u.CREW[3:]
        said = []
        self.assertIsNone(u.run(dry=False, crew=crew, say=said.append))
        self.assertTrue(any("quakes" in s for s in said))


if __name__ == "__main__":
    unittest.main()
