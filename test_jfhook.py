"""jfhook in both directions: watched -> stop+mark, unwatched -> resume+unmark.

The undo direction cannot be exercised against the real setup — it would resume
the user's actual torrents and rewrite their actual bgm history — so the two
payloads below are the ones captured off a live Jellyfin 10.11.11 with Webhook
21.0.0.0 (an episode ticked and unticked, template rendering every field), and
everything downstream of them is driven against stubs.
"""
from __future__ import annotations

import http.client
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import anime_rss as core

# Captured verbatim. Note Played is a capitalised *string* and PlayedToCompletion
# arrives as "" rather than going missing, which is what _falsy has to survive.
WATCHED = {
    "NotificationType": "UserDataSaved", "ItemType": "Episode",
    "ItemId": "2c0d61a7-93f1-a789-57bc-cedd56eea531", "SeriesName": "Future Diary",
    "EpisodeNumber": "1", "PlayedToCompletion": "", "Played": "True",
    "SaveReason": "TogglePlayed",
}
UNWATCHED = dict(WATCHED, Played="False")


class EventClassificationCase(unittest.TestCase):
    """Which payloads mean 'watched', which mean 'undo', and which mean neither."""

    def test_the_captured_tick_reads_as_watched(self):
        self.assertTrue(core._jf_is_watched_event(WATCHED))
        self.assertFalse(core._jf_is_unwatched_event(WATCHED))

    def test_the_captured_untick_reads_as_undo(self):
        self.assertTrue(core._jf_is_unwatched_event(UNWATCHED))
        self.assertFalse(core._jf_is_watched_event(UNWATCHED))

    def test_case_does_not_matter(self):
        for v in ("False", "false", "FALSE"):
            self.assertTrue(core._jf_is_unwatched_event(dict(WATCHED, Played=v)), v)
        for v in ("True", "true", "TRUE"):
            self.assertTrue(core._jf_is_watched_event(dict(WATCHED, Played=v)), v)

    def test_an_empty_played_is_not_an_undo(self):
        """Absent-rendered-as-empty must not read as 'the user unticked it'."""
        self.assertFalse(core._jf_is_unwatched_event(dict(WATCHED, Played="")))
        self.assertFalse(core._jf_is_unwatched_event(
            {k: v for k, v in WATCHED.items() if k != "Played"}))

    def test_a_different_save_reason_is_ignored(self):
        """UserDataSaved also fires for playback position, favourites, etc."""
        for reason in ("PlaybackProgress", "UpdateUserRating", ""):
            p = dict(UNWATCHED, SaveReason=reason)
            self.assertFalse(core._jf_is_unwatched_event(p), reason)

    def test_an_incomplete_playback_stop_is_not_an_undo(self):
        """Stopping halfway means 'I stopped', not 'undo what you recorded'."""
        p = {"NotificationType": "PlaybackStop", "ItemType": "Episode",
             "PlayedToCompletion": "False", "Played": "False", "SaveReason": ""}
        self.assertFalse(core._jf_is_unwatched_event(p))
        self.assertFalse(core._jf_is_watched_event(p))

    def test_a_completed_playback_stop_is_still_watched(self):
        p = {"NotificationType": "PlaybackStop", "ItemType": "Episode",
             "PlayedToCompletion": "True"}
        self.assertTrue(core._jf_is_watched_event(p))
        self.assertFalse(core._jf_is_unwatched_event(p))

    def test_no_payload_is_ever_both(self):
        for played in ("True", "False", "", "yes", "no", "1", "0", "garbage"):
            p = dict(WATCHED, Played=played)
            self.assertFalse(core._jf_is_watched_event(p)
                             and core._jf_is_unwatched_event(p), played)


class QbStartCase(unittest.TestCase):
    """qb_start mirrors qb_stop's 5.x-then-4.x endpoint fallback."""

    def drive(self, failing: set[str]):
        seen = []

        def fake_post(path, data):
            seen.append(path)
            if path in failing:
                raise RuntimeError("no such endpoint")

        with mock.patch.object(core, "qb_post", side_effect=fake_post):
            core.qb_start("abc")
        return seen

    def test_prefers_the_modern_endpoint(self):
        self.assertEqual(self.drive(set()), ["/api/v2/torrents/start"])

    def test_falls_back_to_resume_on_older_qbittorrent(self):
        self.assertEqual(self.drive({"/api/v2/torrents/start"}),
                         ["/api/v2/torrents/start", "/api/v2/torrents/resume"])

    def test_raises_only_when_both_fail(self):
        with mock.patch.object(core, "qb_post", side_effect=RuntimeError("down")):
            with self.assertRaises(RuntimeError):
                core.qb_start("abc")


class BgmUnmarkCase(unittest.TestCase):
    def test_unmark_puts_type_zero(self):
        with mock.patch.object(core, "_bgm_put_episode_type") as put:
            core.bgm_unmark_episode_watched("tok", 42)
        put.assert_called_once_with("tok", 42, 0)

    def test_mark_still_puts_type_two(self):
        with mock.patch.object(core, "_bgm_put_episode_type") as put:
            core.bgm_mark_episode_watched("tok", 42)
        put.assert_called_once_with("tok", 42, 2)


class HandlerRoutingCase(unittest.TestCase):
    """The handler picks a direction and inherits every existing guard."""

    def setUp(self) -> None:
        self.torrent = {"hash": "H", "name": "[ANi] Show - 03 [1080P].mp4", "state": "uploading",
                        "content_path": r"X:\Bangumi\2026.07\Show\ep03.mp4"}
        self.calls: list[tuple] = []
        for name in ("qb_stop", "qb_start"):
            p = mock.patch.object(core, name,
                                  lambda h, n=name: self.calls.append((n, h)))
            p.start()
            self.addCleanup(p.stop)
        for name in ("bgm_mark_episode_watched", "bgm_unmark_episode_watched"):
            p = mock.patch.object(core, name,
                                  lambda t, e, n=name: self.calls.append((n, e)))
            p.start()
            self.addCleanup(p.stop)
        for name, val in (("existing_rules", lambda: {}),
                          ("rules_by_savepath", lambda r: {}),
                          ("qb_get_json", lambda p: [self.torrent]),
                          ("_jf_find_torrent", lambda p, t, i=None: self.torrent),
                          ("_jf_item_played_now", lambda i: False),
                          ("_jf_forget_played", lambda i: None)):
            p = mock.patch.object(core, name, val)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(core, "resolve_torrent_target",
                              lambda *a, **k: (900, 77, "ok"))
        p.start()
        self.addCleanup(p.stop)
        for target, value in (("JFHOOK_REVERSE_ENABLED", True),
                              ("JFHOOK_REVERSE_RATE_LIMIT", 0)):
            p = mock.patch.object(core, target, value)
            p.start()
            self.addCleanup(p.stop)
        core._JF_REVERSE_HITS.clear()

    def run_event(self, payload, path=r"X:\BangumiJF\2026.07\Show\Season 01\ep03.mp4", **kw):
        core.handle_jellyfin_event(dict(payload, Path=path), "tok", **kw)
        return self.calls

    def test_watched_stops_seeding_and_marks(self):
        self.assertEqual(self.run_event(WATCHED),
                         [("qb_stop", "H"), ("bgm_mark_episode_watched", 77)])

    def test_undo_resumes_seeding_and_unmarks(self):
        self.assertEqual(self.run_event(UNWATCHED),
                         [("qb_start", "H"), ("bgm_unmark_episode_watched", 77)])

    def test_ancient_is_untouched_in_both_directions(self):
        """The hard gate is inherited, not reimplemented on the undo path."""
        anc = r"X:\BangumiJF\Ancient\Show\Season 01\ep03.mp4"
        self.run_event(UNWATCHED, path=anc)
        self.run_event(WATCHED, path=anc)
        self.assertEqual(self.calls, [])

    def test_an_old_cour_is_untouched_in_both_directions(self):
        """resolve_torrent_target is the single red line for both."""
        with mock.patch.object(core, "resolve_torrent_target",
                               lambda *a, **k: (None, None, "旧番 2025.10（手动管理）")):
            self.run_event(UNWATCHED)
            self.run_event(WATCHED)
        self.assertEqual(self.calls, [])

    def test_an_unmapped_episode_still_stops_seeding(self):
        """bgm down (or a numbering not yet read) must not keep a played episode
        seeding; the mark is left for jf-played and the undo path stays strict."""
        miss = (None, None, "集数 11 在 subject 639938 找不到对应集(ep/sort 都无)")
        with mock.patch.object(core, "resolve_torrent_target", lambda *a, **k: miss):
            self.run_event(WATCHED)
            self.run_event(UNWATCHED)
        self.assertEqual(self.calls, [("qb_stop", "H")])

    def test_a_missing_torrent_does_nothing(self):
        with mock.patch.object(core, "_jf_find_torrent", lambda p, t, i=None: None):
            self.run_event(UNWATCHED)
        self.assertEqual(self.calls, [])

    def test_a_non_episode_is_ignored(self):
        self.run_event(dict(UNWATCHED, ItemType="Movie"))
        self.assertEqual(self.calls, [])

    def test_undo_can_be_switched_off_without_affecting_forward(self):
        with mock.patch.object(core, "JFHOOK_REVERSE_ENABLED", False):
            self.run_event(UNWATCHED)
            self.assertEqual(self.calls, [])
            self.run_event(WATCHED)
        self.assertEqual(self.calls, [("qb_stop", "H"),
                                      ("bgm_mark_episode_watched", 77)])

    def test_dry_run_touches_nothing(self):
        self.run_event(UNWATCHED, dry_run=True)
        self.run_event(WATCHED, dry_run=True)
        self.assertEqual(self.calls, [])

    def test_a_seeding_failure_does_not_stop_the_bgm_write(self):
        """Best-effort: one leg failing must not swallow the other."""
        with mock.patch.object(core, "qb_start", side_effect=RuntimeError("down")):
            self.run_event(UNWATCHED)
        self.assertEqual(self.calls, [("bgm_unmark_episode_watched", 77)])

    def test_a_bgm_failure_is_swallowed(self):
        with mock.patch.object(core, "bgm_unmark_episode_watched",
                               side_effect=RuntimeError("down")):
            self.run_event(UNWATCHED)
        self.assertEqual(self.calls, [("qb_start", "H")])

    def test_no_token_still_resumes_seeding(self):
        core.handle_jellyfin_event(
            dict(UNWATCHED, Path=r"X:\BangumiJF\2026.07\Show\Season 01\ep03.mp4"), "")
        self.assertEqual(self.calls, [("qb_start", "H")])

    def test_an_unrelated_event_is_a_no_op(self):
        self.run_event(dict(UNWATCHED, SaveReason="PlaybackProgress"))
        self.assertEqual(self.calls, [])

    def test_playback_finished_counts_as_watched(self):
        """Jellyfin's own "played" flag after a finished playback. When the
        PlaybackStop event is lost, this is the only signal (11-30, ep 9)."""
        self.run_event(dict(WATCHED, SaveReason="PlaybackFinished"))
        self.assertEqual(self.calls, [("qb_stop", "H"), ("bgm_mark_episode_watched", 77)])

    def test_a_stale_undo_is_ignored_while_jellyfin_says_played(self):
        with mock.patch.object(core, "_jf_item_played_now", lambda i: True):
            self.run_event(UNWATCHED)
        self.assertEqual(self.calls, [])

    def test_watched_stops_every_copy_of_the_episode(self):
        """Two releases of one episode in one folder: watching either stops both,
        and a copy already stopped or of another episode is left alone."""
        sp = "X:/Bangumi/2026.10/Show"
        main = dict(self.torrent, save_path=sp)
        pack = {"hash": "P", "name": "[TV版&完全无修版] Show - 03 [简／繁]", "state": "stalledUP",
                "save_path": sp}
        done = {"hash": "D", "name": "【10月】Show 03【完全无修版】.mkv", "state": "stoppedUP",
                "save_path": sp}
        other = {"hash": "O", "name": "[ANi] Show - 04 [1080P].mp4", "state": "uploading",
                 "save_path": sp}
        with mock.patch.object(core, "qb_get_json", lambda p: [main, pack, done, other]), \
             mock.patch.object(core, "_jf_find_torrent", lambda p, t, i=None: main):
            self.run_event(WATCHED)
        self.assertEqual(self.calls, [("qb_stop", "H"), ("qb_stop", "P"),
                                      ("bgm_mark_episode_watched", 77)])


class FindTorrentCase(unittest.TestCase):
    """A played file is matched to the torrent that really holds it."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        root = Path(self._tmp.name)
        pack_dir = root / "[TV版&完全无修版] Show - 08 [简／繁]"
        pack_dir.mkdir()
        for f in ("Show 08【完全无修版】.mp4", "Show 08【TV版】.mp4"):
            (pack_dir / f).write_bytes(b"x")
        self.single = {"hash": "S", "name": "Show 08【完全无修版】.mkv", "state": "stoppedUP",
                       "content_path": str(root / "Show 08【完全无修版】.mkv")}
        self.pack = {"hash": "P", "name": pack_dir.name, "state": "uploading",
                     "content_path": str(pack_dir)}
        self.torrents = [self.single, self.pack]

    def find(self, name):
        return core._jf_find_torrent("X:/BangumiJF/Show/Season 01/" + name, self.torrents)

    def test_a_file_inside_a_folder_torrent_finds_the_folder(self):
        self.assertIs(self.find("Show 08【完全无修版】.mp4"), self.pack)
        self.assertIs(self.find("Show 08【TV版】.mp4"), self.pack)

    def test_the_extension_tells_two_same_named_files_apart(self):
        self.assertIs(self.find("Show 08【完全无修版】.mkv"), self.single)

    def test_a_name_without_its_extension_still_matches(self):
        self.assertIs(self.find("Show 08【TV版】"), self.pack)


class JfhookServerCase(unittest.TestCase):
    """The ack closes the connection, so a pooled client cannot reuse it."""

    def test_ack_says_connection_close_and_events_keep_their_order(self):
        got = []
        with mock.patch.object(core, "handle_jellyfin_event",
                               lambda p, tp, dry_run=False: got.append(p)):
            srv = core.run_jfhook_server(0, "tok")
            port = srv.server_address[1]
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            try:
                for i in range(3):
                    c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                    c.request("POST", "/", body=json.dumps({"n": i}).encode(),
                              headers={"Content-Type": "application/json"})
                    r = c.getresponse()
                    r.read()
                    self.assertEqual(r.status, 200)
                    self.assertEqual(r.getheader("Connection"), "close")
                    c.close()
                for _ in range(50):
                    if len(got) == 3:
                        break
                    time.sleep(0.05)
            finally:
                srv.shutdown()
                srv.server_close()
        self.assertEqual([p["n"] for p in got], [0, 1, 2])


class ReverseRateLimitCase(unittest.TestCase):
    """Marking a Series played cascades one webhook per episode."""

    def setUp(self) -> None:
        core._JF_REVERSE_HITS.clear()
        self.addCleanup(core._JF_REVERSE_HITS.clear)

    def test_disabled_by_default_never_brakes(self):
        with mock.patch.object(core, "JFHOOK_REVERSE_RATE_LIMIT", 0):
            self.assertFalse(any(core._jf_reverse_rate_limited() for _ in range(500)))

    def test_sheds_past_the_limit(self):
        with mock.patch.object(core, "JFHOOK_REVERSE_RATE_LIMIT", 3):
            got = [core._jf_reverse_rate_limited() for _ in range(5)]
        self.assertEqual(got, [False, False, False, True, True])

    def test_the_window_rolls_forward(self):
        with mock.patch.object(core, "JFHOOK_REVERSE_RATE_LIMIT", 2):
            self.assertFalse(core._jf_reverse_rate_limited())
            self.assertFalse(core._jf_reverse_rate_limited())
            self.assertTrue(core._jf_reverse_rate_limited())
            core._JF_REVERSE_HITS[:] = [t - 61 for t in core._JF_REVERSE_HITS]
            self.assertFalse(core._jf_reverse_rate_limited())

    def test_the_forward_direction_is_never_braked(self):
        """A binge marking many episodes watched must still all be recorded."""
        calls = []
        with mock.patch.object(core, "JFHOOK_REVERSE_RATE_LIMIT", 1), \
             mock.patch.object(core, "qb_stop", lambda h: calls.append(h)), \
             mock.patch.object(core, "bgm_mark_episode_watched", lambda t, e: None), \
             mock.patch.object(core, "existing_rules", lambda: {}), \
             mock.patch.object(core, "rules_by_savepath", lambda r: {}), \
             mock.patch.object(core, "qb_get_json", lambda p: []), \
             mock.patch.object(core, "_jf_find_torrent",
                               lambda p, t, i=None: {"hash": "H", "name": "Show - 03.mp4",
                                                     "state": "uploading"}), \
             mock.patch.object(core, "resolve_torrent_target",
                               lambda *a, **k: (900, 77, "ok")):
            for _ in range(5):
                core.handle_jellyfin_event(
                    dict(WATCHED, Path=r"X:\BangumiJF\2026.07\S\Season 01\e.mp4"), "tok")
        self.assertEqual(len(calls), 5)


if __name__ == "__main__":
    unittest.main(verbosity=2)
