"""mikan subscription changes survive a dead sign-in.

mikan replies {"success": true} to Subscribe/UnsubscribeBangumi whatever the
cookie is, so from 2026-07 every change the pipeline made was a silent no-op.
These tests pin the replacement: sign-in is checked separately, a change that
cannot be made is queued, the dashboard says so, and the queue drains once a
working cookie is back.
"""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import anime_rss as core


class _Resp:
    def __init__(self, url):
        self._url = url

    def geturl(self):
        return self._url

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def landing(url):
    return lambda req, timeout=15: _Resp(url)


class Base(unittest.TestCase):
    def setUp(self):
        d = Path(tempfile.mkdtemp())
        self.notes: list = []
        patches = [
            mock.patch.object(core, "MIKAN_QUEUE_PATH", d / "mikan_queue.json"),
            mock.patch.object(core, "load_notifications", side_effect=lambda: json.loads(json.dumps(self.notes))),
            mock.patch.object(core, "save_notifications", side_effect=self._save_notes),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        core._mikan_session.update(cookie=None, ok=None, at=0.0)
        self.addCleanup(core._mikan_session.update, cookie=None, ok=None, at=0.0)

    def _save_notes(self, items):
        self.notes = items

    def pending(self):
        return core.load_mikan_queue()["pending"]


class SessionCheck(Base):
    def test_a_redirect_to_login_means_signed_out(self):
        with mock.patch.object(core.urllib.request, "urlopen",
                               landing("https://mikanani.me/Account/Login?ReturnUrl=%2FAccount%2FManage")):
            self.assertIs(core.mikan_session_ok("dead"), False)

    def test_staying_on_manage_means_signed_in(self):
        with mock.patch.object(core.urllib.request, "urlopen",
                               landing("https://mikanani.me/Account/Manage")):
            self.assertIs(core.mikan_session_ok("good"), True)

    def test_unreachable_is_no_answer(self):
        with mock.patch.object(core.urllib.request, "urlopen", side_effect=OSError("down")):
            self.assertIs(core.mikan_session_ok("x"), core._NO_ANSWER)

    def test_no_cookie_is_signed_out(self):
        self.assertIs(core.mikan_session_ok(None), False)


class ChangesWhileSignedOut(Base):
    def test_unsubscribe_is_queued_not_reported_done(self):
        with mock.patch.object(core, "mikan_session_ok", return_value=False), \
             mock.patch.object(core, "mikan_post") as post:
            with self.assertRaises(core.MikanSignedOut):
                core.mikan_unsubscribe("dead", 3887, 203, why="a show")
        post.assert_not_called()
        self.assertEqual(self.pending()["3887:203"]["op"], "unsubscribe")

    def test_signed_in_change_goes_straight_through(self):
        with mock.patch.object(core, "mikan_session_ok", return_value=True), \
             mock.patch.object(core, "mikan_post", return_value={"success": True}) as post:
            core.mikan_subscribe("good", 4107, 615)
        post.assert_called_once()
        self.assertEqual(self.pending(), {})

    def test_a_later_change_replaces_an_earlier_one(self):
        q = core.load_mikan_queue()
        core.mikan_enqueue(q, "subscribe", 4107, 615)
        core.mikan_enqueue(q, "unsubscribe", 4107, 615)
        self.assertEqual([v["op"] for v in q["pending"].values()], ["unsubscribe"])
        core.mikan_enqueue(q, "subscribe", 4107, 370)
        core.mikan_enqueue(q, "unsubscribe", 4107, None)   # whole entry wins
        self.assertEqual(list(q["pending"]), ["4107:*"])
        core.mikan_enqueue(q, "subscribe", 4107, 615)      # picked back up
        self.assertEqual(list(q["pending"]), ["4107:615"])


class QueuePass(Base):
    def seed(self):
        q = core.load_mikan_queue()
        core.mikan_enqueue(q, "unsubscribe", 3776, None, "抛弃 bgm 507078")
        core.mikan_enqueue(q, "unsubscribe", 3777, None, "抛弃 bgm 539395")
        core.save_mikan_queue(q)

    def test_signed_out_raises_one_banner_and_keeps_its_count(self):
        self.seed()
        with mock.patch.object(core, "mikan_session_ok", return_value=False):
            core.mikan_queue_pass("dead")
            core.mikan_queue_pass("dead")
        banners = [n for n in self.notes if n.get("kind") == "mikan_login"]
        self.assertEqual(len(banners), 1)
        self.assertEqual(banners[0]["pending"], 2)
        self.assertEqual(len(self.pending()), 2)

    def test_a_dismissed_banner_is_not_raised_again(self):
        with mock.patch.object(core, "mikan_session_ok", return_value=False):
            core.mikan_queue_pass("dead")
            self.notes[0]["read"] = True
            core.mikan_queue_pass("dead")
        self.assertEqual(len(self.notes), 1)
        self.assertTrue(self.notes[0]["read"])

    def test_signed_in_drains_and_clears_the_banner(self):
        self.seed()
        with mock.patch.object(core, "mikan_session_ok", return_value=False):
            core.mikan_queue_pass("dead")
        with mock.patch.object(core, "mikan_session_ok", return_value=True), \
             mock.patch.object(core, "mikan_post", return_value={"success": True}) as post:
            core.mikan_queue_pass("good")
        self.assertEqual(post.call_count, 2)
        self.assertEqual(post.call_args.args[0], "/Home/UnsubscribeBangumi")
        self.assertEqual(self.pending(), {})
        self.assertEqual(self.notes, [])

    def test_a_failed_call_stays_queued(self):
        self.seed()
        with mock.patch.object(core, "mikan_session_ok", return_value=True), \
             mock.patch.object(core, "mikan_post", side_effect=OSError("reset")):
            core.mikan_queue_pass("good")
        self.assertEqual(len(self.pending()), 2)

    def test_outage_touches_nothing(self):
        self.seed()
        with mock.patch.object(core, "mikan_session_ok", return_value=core._NO_ANSWER), \
             mock.patch.object(core, "mikan_post") as post:
            core.mikan_queue_pass("x")
        post.assert_not_called()
        self.assertEqual(self.notes, [])


class _Ctx:
    def __init__(self, dropped, resolved, rules=None):
        self._d, self._r, self._rules = dropped, resolved, rules or {}

    def collection(self, ctype):
        assert ctype == 5
        if isinstance(self._d, Exception):
            raise self._d
        return self._d

    def rules(self):
        return self._rules

    def resolve(self, s):
        return self._r[s["bgm_id"]]


HIGH, GUESS = "high", "low (name match, bgm id NOT confirmed)"


class DropSweep(Base):
    def test_every_dropped_show_is_queued_once(self):
        ctx = _Ctx([{"bgm_id": 507078, "name_cn": "人形机器人玛丽"}, {"bgm_id": 657656, "name_cn": "装备我最强"}],
                   {507078: {"mikan_id": 3776, "confidence": HIGH}, 657656: {"mikan_id": 4107, "confidence": HIGH}})
        core.mikan_drop_sweep_pass(ctx, "c")
        self.assertEqual(sorted(self.pending()), ["3776:*", "4107:*"])
        q = core.load_mikan_queue()
        q["pending"] = {}
        core.save_mikan_queue(q)
        core.mikan_drop_sweep_pass(ctx, "c")
        self.assertEqual(self.pending(), {}, "a show already swept is not queued again")

    def test_an_entry_a_live_rule_reads_is_left_alone(self):
        rules = {"r": {"affectedFeeds": ["https://mikanani.me/RSS/Bangumi?bangumiId=3887&subgroupid=203"]}}
        ctx = _Ctx([{"bgm_id": 551918}], {551918: {"mikan_id": 3887, "confidence": HIGH}}, rules)
        core.mikan_drop_sweep_pass(ctx, "c")
        self.assertEqual(self.pending(), {})
        self.assertNotIn(551918, core.load_mikan_queue()["dropped_done"], "looked at again next pass")

    def test_a_guessed_mapping_is_never_acted_on(self):
        ctx = _Ctx([{"bgm_id": 1}], {1: {"mikan_id": 9, "confidence": GUESS}})
        core.mikan_drop_sweep_pass(ctx, "c")
        self.assertEqual(self.pending(), {})

    def test_bgm_down_skips_the_sweep(self):
        core.mikan_drop_sweep_pass(_Ctx(core.HttpError("GET failed", 502), {}), "c")
        self.assertEqual(core.load_mikan_queue()["dropped_done"], [])

    def test_no_cookie_means_mikan_is_off(self):
        ctx = _Ctx([{"bgm_id": 1}], {1: {"mikan_id": 9, "confidence": HIGH}})
        core.mikan_drop_sweep_pass(ctx, None)
        self.assertEqual(self.pending(), {})


if __name__ == "__main__":
    unittest.main()
