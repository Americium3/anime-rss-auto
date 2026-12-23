"""A show watched to the end stays stopped.

战车椅子, 2026-12-21: its rule was removed when the show was marked 看过, the raw
guard then held its eleven stopped torrents by mistake, and putting them back
started all of them. With the rule gone nothing could stop them again. The same
look into it found an episode whose mark was lost between the hook and the sweep
(Fool Night ep 9), which the last case covers.
"""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import anime_rss as core

SP = r"X:\Bangumi\2026.10\Tank Chair"
KEY = "x:/bangumi/2026.10/tank chair"
SUBJECT = 636023


def torrent(h: str, state: str = "stalledUP", **kw) -> dict:
    return dict({"hash": h, "name": f"TANK.CHAIR.S01E{int(h):02d}.1080p.mkv", "state": state,
                 "progress": 1, "save_path": SP, "content_path": f"{SP}\\{h}.mkv"}, **kw)


class Ctx:
    """The slice of SyncContext these passes use."""

    def __init__(self, ctype=2, rules=None):
        self.ctype, self._rules, self.asked = ctype, rules or {}, []
        self.rule_bgmid, self.season, self.eps, self.span = {}, {SUBJECT: "2026.10"}, {}, {}
        self.created_this_run: set = set()

    def rules(self):
        return self._rules

    def feed_paths(self):
        return {}

    def rule_bgm_id_of(self, _rdef):
        return SUBJECT

    def watching_sibling_of(self, *_a):
        return None

    def collection_type_of(self, bgm_id):
        self.asked.append(bgm_id)
        return self.ctype


class FinishedCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        root = Path(self._tmp.name)
        self.stopped: list[str] = []
        self.started: list[str] = []
        self.torrents = [torrent("1"), torrent("2", "uploading"), torrent("3", "stoppedUP")]
        for name, val in (
                ("RULE_OWNERS_PATH", root / "rule_owners.json"),
                ("MANUAL_IMPORTS_PATH", root / "manual_imports.json"),
                ("SEED_STATES_PATH", root / "seed_states.json"),
                ("HELD_PATH", root / "held.json"),
                ("JF_PLAYED_SEEN_PATH", root / "seen.json"),
                ("SKIP_BEFORE_SEASON", "2026.04"),
                ("qb_get_json", lambda _p: self.torrents),
                ("qb_stop", self.stopped.append),
                ("qb_start", self.started.append)):
            p = mock.patch.object(core, name, val)
            p.start()
            self.addCleanup(p.stop)


class StopFinishedTest(FinishedCase):
    def test_everything_still_seeding_is_stopped(self):
        core.record_rule_owner(SP, SUBJECT)
        self.assertEqual(core.stop_finished_shows_pass(Ctx()), 2)
        self.assertEqual(self.stopped, ["1", "2"])

    def test_a_show_not_marked_watched_is_left_alone(self):
        core.record_rule_owner(SP, SUBJECT)
        for ctype in (3, 1, None):
            self.assertEqual(core.stop_finished_shows_pass(Ctx(ctype)), 0)

    def test_a_show_with_a_rule_is_left_to_the_episode_links(self):
        core.record_rule_owner(SP, SUBJECT)
        self.assertEqual(core.stop_finished_shows_pass(Ctx(rules={"r": {"savePath": SP}})), 0)

    def test_files_nobody_claims_are_left_alone(self):
        ctx = Ctx()
        self.assertEqual(core.stop_finished_shows_pass(ctx), 0)
        self.assertEqual(ctx.asked, [])

    def test_old_cours_and_ancient_are_never_touched(self):
        core.record_rule_owner(SP, SUBJECT)
        ctx = Ctx()
        ctx.season = {SUBJECT: "2020.01"}
        with mock.patch.object(core, "cour_still_airing", lambda *_a: False):
            self.assertEqual(core.stop_finished_shows_pass(ctx), 0)
        old = r"X:\Bangumi\Ancient\Tank Chair"
        core.record_rule_owner(old, SUBJECT)
        self.torrents = [torrent("1", save_path=old)]
        self.assertEqual(core.stop_finished_shows_pass(Ctx()), 0)

    def test_a_finished_import_is_stopped_too(self):
        core.save_manual_imports({"1": {"bgm_id": SUBJECT}})
        self.assertEqual(core.stop_finished_shows_pass(Ctx()), 1)
        self.assertEqual(self.stopped, ["1"])

    def test_mark_watched_does_not_take_it_for_the_users_pause(self):
        core.record_rule_owner(SP, SUBJECT)
        core.save_seed_states({"1": "stalledUP", "2": "uploading", "3": "stoppedUP"})
        core.stop_finished_shows_pass(Ctx())
        self.torrents = [torrent(h, "stoppedUP") for h in "123"]
        with mock.patch.object(core, "bgm_mark_episode_watched") as mark, \
             mock.patch.object(core, "resolve_torrent_target", return_value=(SUBJECT, 5, "ok")):
            core.mark_watched_pass("tok", ctx=Ctx())
        mark.assert_not_called()


class OwnerOutlivesRuleTest(FinishedCase):
    def test_removing_a_finished_shows_rule_keeps_its_owner(self):
        with mock.patch.object(core, "remove_subscription") as rm, \
             mock.patch.object(core, "show_premiere_date", return_value=""), \
             mock.patch.object(core, "prune_empty_rss_folders"):
            core.reconcile_removed("u", None, False, False,
                                   ctx=Ctx(rules={"r": {"savePath": SP, "affectedFeeds": []}}))
        rm.assert_called_once()
        self.assertEqual(core.load_rule_owners(), {KEY: SUBJECT})

    def test_its_episodes_still_resolve(self):
        args = ({}, {}, {SUBJECT: "2026.10"}, {}, {})
        with mock.patch.object(core, "bgm_subject_episodes", return_value={4: 44}):
            t = torrent("4")
            self.assertIsNone(core.resolve_torrent_target(t, *args)[0])
            core.record_rule_owner(SP, SUBJECT)
            self.assertEqual(core.resolve_torrent_target(t, *args), (SUBJECT, 44, "ok"))


class HoldTest(FinishedCase):
    def hold(self, state: str) -> dict:
        held: dict = {}
        with mock.patch.object(core.llm_judge, "verdict", return_value=None), \
             mock.patch.object(core.llm_judge, "answer", return_value=None), \
             mock.patch.object(core.llm_judge, "enqueue"):
            for now in (state, "stoppedUP"):       # a second pass sees it stopped
                core._model_agrees_to_delete(torrent("1", now), True, False, "", SUBJECT, held, False)
        return held

    def test_what_was_stopped_before_the_hold_stays_stopped(self):
        held = self.hold("stoppedUP")
        core._release_hold(torrent("1", "stoppedUP"), held, False)
        self.assertEqual((self.started, held), ([], {}))

    def test_what_was_seeding_or_downloading_goes_on(self):
        for state in ("uploading", "downloading"):
            self.started.clear()
            held = self.hold(state)
            core._release_hold(torrent("1", "stoppedUP"), held, False)
            self.assertEqual((self.started, held), (["1"], {}))

    def test_a_hold_is_not_a_watched_mark(self):
        core.save_seed_states({"1": "uploading"})
        self.hold("uploading")
        self.assertEqual(core.load_seed_states(), {"1": "stoppedUP"})


class LedgerRaceTest(FinishedCase):
    def test_what_the_hook_forgets_during_a_sweep_stays_forgotten(self):
        core.save_jf_played_seen({"ep8": "", "ep9": ""})

        def jf_req(*_a, **_k):
            core._jf_forget_played("ep9")          # unticked while the sweep runs
            return 200, {"Items": [{"Id": "ep10", "Path": r"X:\BangumiJF\Ancient\a.mkv"}]}
        with mock.patch.object(core, "_jf_req", jf_req), \
             mock.patch.object(core, "JELLYFIN_API_KEY", "k"), \
             mock.patch.object(core, "_jf_user_id", lambda: "u"):
            core.jellyfin_played_reconcile_pass("tok", ctx=Ctx())
        self.assertEqual(set(core.load_jf_played_seen()), {"ep8", "ep10"})

    def test_a_mark_the_hook_could_not_write_goes_back_to_the_sweep(self):
        core.save_jf_played_seen({"ep8": "", "ep9": ""})
        ev = {"NotificationType": "UserDataSaved", "SaveReason": "TogglePlayed", "Played": "True",
              "ItemType": "Episode", "ItemId": "ep9", "Path": f"{SP}\\1.mkv"}
        miss = (None, None, f"集数 1 在 subject {SUBJECT} {core._UNMAPPED_EPISODE}(ep/sort 都无)")
        with mock.patch.object(core, "resolve_torrent_target", return_value=miss), \
             mock.patch.object(core, "existing_rules", return_value={}):
            core.handle_jellyfin_event(ev, "tok")
        self.assertEqual(set(core.load_jf_played_seen()), {"ep8"})
        core.save_jf_played_seen({"ep8": "", "ep9": ""})
        with mock.patch.object(core, "resolve_torrent_target", return_value=(SUBJECT, 5, "ok")), \
             mock.patch.object(core, "existing_rules", return_value={}), \
             mock.patch.object(core, "bgm_mark_episode_watched", side_effect=RuntimeError("down")):
            core.handle_jellyfin_event(ev, "tok")
        self.assertEqual(set(core.load_jf_played_seen()), {"ep8"})


if __name__ == "__main__":
    unittest.main()
