"""Watching the episodes of a season pack.

Fool Night came out all at once, so its only release is one torrent called
"[NEST] Fool Night S01". Every played episode was looked up by that name, which
carries no episode number, and all twelve stayed unwatched on bgm (2026-12-21).
The played file's own name has the number. A pack also keeps seeding until every
episode in it has been played: one watched episode used to mean one torrent.
"""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import anime_rss as core

SUBJECT = 661692
EPISODES = {n: 9000 + n for n in range(1, 4)}


class PackCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.pack_dir = self.root / "2026.10" / "Fool Night" / "[NEST] Fool Night S01"
        (self.pack_dir / "SPs").mkdir(parents=True)
        for n in EPISODES:
            (self.pack_dir / self.name(n)).write_bytes(b"x")
        (self.pack_dir / "[NEST] Fool Night [NCOP][01].mkv").write_bytes(b"x")
        (self.pack_dir / "SPs" / "[NEST] Fool Night [02].mkv").write_bytes(b"x")
        self.pack = {"hash": "p1", "name": self.pack_dir.name, "state": "stalledUP",
                     "progress": 1, "save_path": str(self.pack_dir.parent),
                     "content_path": str(self.pack_dir)}
        self.torrents = [self.pack]
        self.played: list[int] = []
        self.marked: list[int] = []
        self.unmarked: list[int] = []
        self.stopped: list[str] = []
        self.started: list[str] = []
        self.ledger = self.root / "jf_played_seen.json"
        self.ledger.write_text(json.dumps({"other": ""}), encoding="utf-8")
        for name, val in (
                ("JF_PLAYED_SEEN_PATH", self.ledger),
                ("JELLYFIN_API_KEY", "k"),
                ("_jf_user_id", lambda: "uid"),
                ("_jf_item_played_now", lambda _i: False),
                ("_jf_req", self.jf_req),
                ("qb_get_json", lambda _p: self.torrents),
                ("qb_stop", self.stopped.append),
                ("qb_start", self.started.append),
                ("existing_rules", lambda: {}),
                ("load_manual_imports", lambda: {"p1": {"bgm_id": SUBJECT}}),
                ("load_season_cache", lambda: {}),
                ("load_span_cache", lambda: {}),
                ("_old_cour_reason", lambda *_a: None),
                ("bgm_subject_episodes", lambda _b, _c: EPISODES),
                ("bgm_mark_episode_watched", lambda _t, e: self.marked.append(e)),
                ("bgm_unmark_episode_watched", lambda _t, e: self.unmarked.append(e))):
            p = mock.patch.object(core, name, val)
            p.start()
            self.addCleanup(p.stop)

    @staticmethod
    def name(n: int) -> str:
        return f"[NEST] Fool Night - {n:02d} [NF WEB-DL 1080p AVC DDP5.1].mkv"

    def item(self, file: str, season: str = "Season 01") -> dict:
        return {"Id": f"i-{season}-{file}", "SeriesId": "series",
                "Path": f"X:\\BangumiJF\\2026.10\\Fool Night\\{season}\\{file}"}

    def jf_req(self, _method, _path, params=None, *_a, **_k):
        self.assertEqual(params["isPlayed"], "true")
        return 200, {"Items": [self.item(self.name(n)) for n in self.played]}

    def sweep(self) -> int:
        class Ctx:
            rule_bgmid, season, eps, span = {}, {}, {}, {}
            rules = staticmethod(lambda: {})
        return core.jellyfin_played_reconcile_pass("tok", ctx=Ctx())

    def hook(self, n: int, played: bool = True) -> None:
        core.handle_jellyfin_event({
            "NotificationType": "UserDataSaved", "SaveReason": "TogglePlayed",
            "Played": str(played), "ItemType": "Episode", "ItemId": "x",
            "Path": self.item(self.name(n))["Path"]}, "tok")


class SweepTest(PackCase):
    def test_every_played_episode_is_marked_and_the_pack_stops(self):
        self.played = [3, 2, 1]
        self.assertEqual(self.sweep(), 3)
        self.assertEqual(sorted(self.marked), [9001, 9002, 9003])
        self.assertEqual(self.stopped, ["p1"])

    def test_a_half_watched_pack_is_marked_and_keeps_seeding(self):
        self.played = [1, 2]
        self.assertEqual(self.sweep(), 2)
        self.assertEqual(self.stopped, [])

    def test_the_last_episode_stops_a_pack_whose_others_were_settled_before(self):
        self.played = [1, 2]
        self.sweep()
        self.played = [1, 2, 3]
        self.sweep()
        self.assertEqual(self.marked, [9001, 9002, 9003])
        self.assertEqual(self.stopped, ["p1"])

    def test_extras_are_no_episodes(self):
        for it in (self.item("[NEST] Fool Night [NCOP][01].mkv"),
                   self.item("[NEST] Fool Night [02].mkv", "Season 00")):
            with mock.patch.object(core, "_jf_req", lambda *_a, it=it, **_k: (200, {"Items": [it]})):
                self.assertEqual(self.sweep(), 0)
            self.assertIn(it["Id"], json.loads(self.ledger.read_text(encoding="utf-8")))
        self.assertEqual((self.marked, self.stopped), ([], []))


class HookTest(PackCase):
    def test_one_episode_is_marked_and_the_pack_keeps_seeding(self):
        self.hook(2)
        self.assertEqual((self.marked, self.stopped), ([9002], []))

    def test_a_single_release_of_that_episode_does_stop(self):
        self.torrents = [self.pack, {
            "hash": "s2", "name": "[ANi] Fool Night - 02 [1080P].mp4", "state": "uploading",
            "save_path": self.pack["save_path"], "content_path": "", "progress": 1}]
        self.hook(2)
        self.assertEqual(self.stopped, ["s2"])

    def test_taking_it_back_unmarks_that_episode_only(self):
        self.hook(2, played=False)
        self.assertEqual((self.unmarked, self.started), ([9002], ["p1"]))


class PackEpisodesTest(PackCase):
    def test_a_pack_lists_its_own_episodes(self):
        self.assertEqual(core._pack_episodes(self.pack),
                         {self.name(n).lower(): n for n in EPISODES})

    def test_two_cuts_of_one_episode_are_no_pack(self):
        d = self.root / "[TV版&完全无修版] Show - 08"
        d.mkdir()
        for f in ("Show 08【完全无修版】.mp4", "Show 08【TV版】.mp4"):
            (d / f).write_bytes(b"x")
        self.assertEqual(core._pack_episodes({"name": d.name, "content_path": str(d)}), {})

    def test_a_word_in_the_shows_own_name_is_no_extra(self):
        t = {"name": "[X] Show OVA [01-04]"}
        self.assertFalse(core._is_pack_extra("Season 01/[X] Show OVA [02].mkv", t))
        self.assertTrue(core._is_pack_extra("Season 01/[X] Show OVA [NCED][02].mkv", t))


if __name__ == "__main__":
    unittest.main()
