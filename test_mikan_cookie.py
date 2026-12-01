#!/usr/bin/env python3
"""Tests: replacing the mikan cookie while watch and webui keep running, and the
progress panel reading movies and straight-through fansub numbering.

Run:  python test_mikan_cookie.py         (stdlib unittest, no network, no qB)
"""
from __future__ import annotations

import json
import os
import tempfile
import time
import unittest
import unittest.mock as mock
from pathlib import Path

import anime_rss as core
import webui

NAME = core.MIKAN_COOKIE_NAME
VAL = "CfDJ8" + "x" * 60


class CleanCookieTest(unittest.TestCase):
    def test_shapes_a_paste_can_take(self):
        for raw in (VAL, f"  {VAL}  ", f'"{VAL}"', f"{VAL};", f"{NAME}={VAL}",
                    f"other=1; {NAME}={VAL}; more=2", f"{VAL[:30]}\n{VAL[30:]}"):
            self.assertEqual(core.clean_mikan_cookie(raw), VAL, raw)

    def test_empty(self):
        self.assertEqual(core.clean_mikan_cookie(""), "")
        self.assertEqual(core.clean_mikan_cookie(None), "")


class WriteCookieTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.path = Path(self._tmp.name) / "config.local.json"
        self._patches = [mock.patch.object(core, "CONFIG_PATH", self.path),
                         mock.patch.dict(core.CONFIG, {}, clear=False)]
        for p in self._patches:
            p.start()

    def tearDown(self):
        for p in reversed(self._patches):
            p.stop()
        self._tmp.cleanup()

    def test_swaps_value_in_place_and_keeps_layout(self):
        text = '{\n    "bgm_user": "942942",\n    "mikan_cookie": "old\\"one",\n    "x": 1\n}\n'
        self.path.write_text(text, encoding="utf-8")
        core.write_mikan_cookie(VAL)
        got = self.path.read_text(encoding="utf-8")
        self.assertEqual(got, text.replace('"old\\"one"', json.dumps(VAL)))
        self.assertEqual(core.CONFIG["mikan_cookie"], VAL)

    def test_adds_missing_key(self):
        self.path.write_text('{"bgm_user": "1"}', encoding="utf-8")
        core.write_mikan_cookie(VAL)
        d = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(d, {"bgm_user": "1", "mikan_cookie": VAL})

    def test_running_process_sees_a_cookie_edited_by_hand(self):
        # watch/webui load CONFIG once; the owner then edits the file in Notepad.
        self.path.write_text('{"mikan_cookie": "old"}', encoding="utf-8")
        core.CONFIG["mikan_cookie"] = "old"
        core._config_mtime = self.path.stat().st_mtime
        self.assertEqual(core.config_mikan_cookie(), "old")
        self.path.write_text('{"mikan_cookie": "new"}', encoding="utf-8")
        later = time.time() + 5
        os.utime(self.path, (later, later))
        self.assertEqual(core.config_mikan_cookie(), "new")
        self.assertEqual(core.mikan_cookie(None), "new")

    def test_half_saved_file_keeps_last_good(self):
        self.path.write_text('{"mikan_cookie": "good"}', encoding="utf-8")
        core.CONFIG["mikan_cookie"] = "good"
        core._config_mtime = 0.0
        self.path.write_text('{"mikan_cookie": "ne', encoding="utf-8")
        self.assertEqual(core.config_mikan_cookie(), "good")


def ep(n, sort, airdate, watched=False):
    return {"ep": n, "sort": sort, "airdate": airdate, "watched": watched, "name": ""}


class ProgressNumberingTest(unittest.TestCase):
    TODAY = "2026-11-30"

    def test_straight_through_numbering_reads_by_sort(self):
        # Steel Ball Run 2nd & 3rd stage: sort = ep + 1, ep 11 airs 12-04.
        eps = [ep(n, n + 1, f"2026-{9 + (n + 2) // 5:02d}-01") for n in range(1, 11)]
        eps.append(ep(11, 12, "2026-12-04"))
        have = {n: {"progress": 1, "seeding": False} for n in range(2, 12)}
        got = webui._renumber_by_sort(have, eps, self.TODAY)
        self.assertEqual(sorted(got), list(range(1, 11)))
        self.assertNotIn(11, got)

    def test_per_season_numbering_is_left_alone(self):
        eps = [ep(n, n + 24, "2026-10-01") for n in range(1, 6)]
        have = {n: {"progress": 1, "seeding": False} for n in range(1, 6)}
        self.assertIs(webui._renumber_by_sort(have, eps, self.TODAY), have)

    def test_movie_through_a_rule_counts_as_its_one_episode(self):
        tors = [{"save_path": "X:\\Bangumi\\2026.10\\M", "progress": 1, "state": "uploading",
                 "name": "[Grp] 剧场版「X」 [Movie][1080P].mp4"}]
        self.assertEqual(webui._torrent_episodes(tors, "X:/Bangumi/2026.10/M"), {})
        got = webui._torrent_episodes(tors, "X:/Bangumi/2026.10/M", only_ep=1)
        self.assertEqual(list(got), [1])
        self.assertEqual(got[1]["progress"], 1)


if __name__ == "__main__":
    unittest.main()
