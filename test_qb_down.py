"""The panel opens and names the fault when qBittorrent does not answer.

On 2026-12-21 qBittorrent froze, /api/overview answered 500, and the page never got past its
loading ride although every list it shows comes from bangumi.
"""
import json
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

import webui

core = webui.core

SHOW = {"bgm_id": 501, "name": "Show", "name_cn": "番", "date": "2026-10-04", "image": None, "score": 7.1}
RULE = {"savePath": "Y:\\Anime\\2026.10\\Show", "affectedFeeds": ["https://mikanani.me/RSS/Bangumi?bangumiId=9&subgroupid=1"]}
TORRENT = {"hash": "AA", "name": "[G] Show - 01", "save_path": "Y:\\Anime\\2026.10\\Show", "progress": 1,
           "state": "uploading", "size": 5, "tracker": "not kept"}


class QbDown(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.last = Path(self._tmp.name) / "qb_last.json"
        self.alive = False
        self.knocks = 0
        for target, name, value in (
            (webui, "_QB_LAST_PATH", self.last), (webui, "_qb_last", {}),
            (webui, "_qb_down_at", 0.0), (webui, "_qb_saved_at", 0.0),
            (webui, "bgm_watching_rich", lambda _u: [dict(SHOW)]),
            (webui, "classify_broadcast", lambda *_a: (None, False)),
            (webui, "show_air_info", lambda *_a, **_k: {"at": None, "en": None}),
            (webui, "ensure_group_name", lambda *_a: "G"),
            (webui, "_no_mikan_ids", set), (webui, "_load_airing_cache", dict),
            (webui, "_save_airing_cache", lambda _c: None),
            (webui, "_start_progress_fill", lambda *_a: None), (webui, "_progress", {}),
            (webui.urllib.request, "urlopen", self._knock),
            (core, "qb_get_json", self._ask),
            (core, "rule_bgm_id", lambda *_a: 501), (core, "bgm_token", lambda _t: "token"),
            (core, "load_grace", dict), (core, "load_manual_imports", dict),
            (core, "is_manual_old_show", lambda *_a: False), (core, "custom_keyword", lambda *_a: ""),
            (core, "show_premiere_date", lambda *_a: "2026-10-04"),
        ):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def _knock(self, *_a, **_k):
        self.knocks += 1
        if not self.alive:
            raise urllib.error.URLError("refused")
        return mock.MagicMock()

    def _ask(self, path):
        if not self.alive:
            raise core.HttpError("GET failed")
        return {"Show": RULE} if path.endswith("rules") else [dict(TORRENT)]

    def test_never_seen_the_page_still_opens(self):
        d = webui.api_overview()
        self.assertFalse(d["qb_ok"])
        # not "unresolved": that would say mikan has no feed for it
        self.assertEqual([s["status"] for s in d["shows"]], ["unknown"])
        p = webui.api_progress()
        self.assertEqual((p["qb_ok"], p["qb_known"]), (False, False))
        self.assertIn("501", p["shows"])

    def test_what_it_said_last_is_kept_across_a_restart(self):
        self.alive = True
        d = webui.api_overview()
        self.assertTrue(d["qb_ok"])
        self.assertEqual(d["shows"][0]["status"], "subscribed")
        self.assertNotIn("tracker", json.loads(self.last.read_text(encoding="utf-8"))["torrents"][0])
        self.alive = False
        with mock.patch.object(webui, "_qb_last", {}):      # a new process
            d = webui.api_overview()
            p = webui.api_progress()
        self.assertFalse(d["qb_ok"])
        self.assertEqual(d["shows"][0]["status"], "subscribed")
        self.assertEqual(d["shows"][0]["torrents"], [{"progress": 1.0}])
        self.assertTrue(p["qb_known"])

    def test_it_is_left_alone_for_a_while_then_asked_again(self):
        webui.api_overview()
        webui.api_progress()
        self.assertEqual(self.knocks, 1)
        self.alive = True
        webui._qb_down_at -= webui._QB_REST
        self.assertTrue(webui.api_overview()["qb_ok"])

    def test_a_broken_file_is_no_answer(self):
        self.last.write_text("{", encoding="utf-8")
        self.assertEqual(webui.api_overview()["shows"][0]["status"], "unknown")

    def test_a_change_stops_instead_of_trusting_the_kept_copy(self):
        webui._qb_last = {"rules": {"Show": RULE}, "torrents": [dict(TORRENT)]}
        with mock.patch.object(core, "qb_post") as post, self.assertRaises(core.HttpError):
            webui.api_rule_switch(webui.RuleSwitch(rule_name="Show", subgroup=2))
        post.assert_not_called()


if __name__ == "__main__":
    unittest.main()
