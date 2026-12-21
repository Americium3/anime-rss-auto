"""A sequel riding on its prequel's mikan entry.

Two live cases, 2026-11:

· JoJo SBR 2nd & 3rd STAGE (bgm 639938) has its own rule in 2026.10, but the
  feed is mikan 3887, whose page names 第一赛段 (551918, 2026.01). Every torrent
  resolved to the prequel, hit the old-cour red line, and was skipped: Jellyfin
  played eps [02]-[10] and qB kept seeding all of them.
· 恶女不才 第2部分 (705345) sat in 想看 with no air date. Its name matched season
  one's entry 4012, whose feed already held season one, so the premiere pass
  promoted it and its new rule downloaded season one's eleven episodes again.
"""
from __future__ import annotations

import datetime
import unittest
from unittest import mock

import anime_rss as core

PREQUEL, SEQUEL = 551918, 639938
SP = "x:/bangumi/2026.10/steel ball run jojo's bizarre adventure 2nd & 3rd stage"
RULE = {"affectedFeeds": ["https://mikanani.me/RSS/Bangumi?bangumiId=3887&subgroupid=203"],
        "savePath": SP}

PREQUEL_EPS = {1: 7001}
# own numbering 1-11 and a whole-series sort 2-12: the two overlap, which is why
# reading [07] as the sequel's own ep7 would land on a real but wrong episode.
SEQUEL_EPS = {s: 8000 + s - 1 for s in range(2, 13)} | {n: 8000 + n for n in range(1, 12)}
SPANS = {PREQUEL: {"first": "2026-03-19", "last": "2026-03-19", "count": 1},
         SEQUEL: {"first": "2026-09-25", "last": "2026-12-04", "count": 11}}
SEASONS = {PREQUEL: "2026.01", SEQUEL: "2026.10"}


def torrent(n, sp=SP):
    return {"name": f"[Sakurato] Steel Ball Run： JoJo no Kimyou na Bouken [{n:02d}][HEVC-10bit 1080P AAC][CHS&CHT].mkv",
            "save_path": sp, "hash": "ab" * 20}


class Base(unittest.TestCase):
    owners: dict = {}
    resolved = (PREQUEL, SEQUEL)

    def setUp(self):
        self.recorded = []
        eps = {PREQUEL: PREQUEL_EPS, SEQUEL: SEQUEL_EPS}
        patches = [
            mock.patch.object(core, "load_rule_owners", side_effect=lambda: dict(self.owners)),
            mock.patch.object(core, "record_rule_owner", side_effect=lambda sp, b: self.recorded.append((sp, b))),
            mock.patch.object(core, "_subjects_resolved_onto", side_effect=lambda _m: list(self.resolved)),
            mock.patch.object(core, "bgm_subject_episodes", side_effect=lambda s, _c: eps.get(s, {})),
            mock.patch.object(core, "bgm_episode_span", side_effect=lambda s, _c: SPANS.get(s, {})),
            mock.patch.object(core, "bgm_subject_season", side_effect=lambda s, _c: SEASONS.get(s)),
            mock.patch.object(core, "cour_still_airing", return_value=False),
            mock.patch.object(core, "SKIP_BEFORE_SEASON", "2026.04"),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def resolve(self, n, rules=None, sp=SP):
        rules = rules if rules is not None else {SP: RULE}
        return core.resolve_torrent_target(torrent(n, sp), rules, {3887: PREQUEL}, {}, {}, {})


class SequelOnPrequelEntry(Base):
    def test_the_episodes_that_kept_seeding(self):
        """[02] is the sequel's first episode: the one-episode first stage was [01]."""
        self.assertEqual(self.resolve(2), (SEQUEL, SEQUEL_EPS[1], "ok"))
        self.assertEqual(self.resolve(7), (SEQUEL, 8006, "ok"))
        self.assertEqual(self.resolve(11), (SEQUEL, 8010, "ok"))
        self.assertIn((SP, SEQUEL), self.recorded)

    def test_the_prequel_red_line_still_holds_for_its_own_rule(self):
        """A hand-made rule for the old show sits in an old cour folder and is
        never handed to the sequel."""
        old_sp = "x:/bangumi/2026.04/jojo 7"
        rule = dict(RULE, savePath=old_sp)
        _, _, why = self.resolve(1, rules={old_sp: rule}, sp=old_sp)
        self.assertIn("旧番", why)

    def test_no_current_sibling_means_old_cour(self):
        self.resolved = (PREQUEL,)
        _, _, why = self.resolve(7)
        self.assertIn("旧番", why)


class LedgerOwner(Base):
    owners = {SP: SEQUEL}
    resolved = ()

    def test_recorded_owner_wins_without_the_resolve_cache(self):
        self.assertEqual(self.resolve(3), (SEQUEL, SEQUEL_EPS[2], "ok"))


class Numbering(Base):
    def test_a_group_that_restarts_at_one(self):
        """Not every group keeps counting; ep - offset < 1 falls back to own numbering."""
        S1, S2 = 545008, 705345
        eps = {S1: {n: 100 + n for n in range(1, 12)}, S2: {n: 200 + n for n in range(1, 12)}}
        spans = {S1: {"first": "2026-07-12", "last": "2026-09-20"},
                 S2: {"first": "2027-01-10", "last": "2027-03-28"}}
        with mock.patch.object(core, "bgm_subject_episodes", side_effect=lambda s, _c: eps[s]), \
             mock.patch.object(core, "bgm_episode_span", side_effect=lambda s, _c: spans[s]):
            self.assertEqual(core.borrowed_entry_episode(S2, S1, 12, {}, {}), 201)  # ANi "- 12"
            self.assertEqual(core.borrowed_entry_episode(S2, S1, 1, {}, {}), 201)   # restart "- 01"


class BorrowedFrom(unittest.TestCase):
    def test_only_a_guess_can_borrow(self):
        r = {"bgm_id": 705345, "mikan_id": 4012, "confidence": "high"}
        self.assertIsNone(core.borrowed_from(r, {4012: 545008}))

    def test_a_guess_on_another_subjects_page(self):
        r = {"bgm_id": 705345, "mikan_id": 4012, "confidence": "low (name match, bgm id NOT confirmed)"}
        self.assertEqual(core.borrowed_from(r, {4012: 545008}), 545008)

    def test_a_guess_on_a_page_naming_nobody(self):
        r = {"bgm_id": 705345, "mikan_id": 4012, "confidence": "low (name match, bgm id NOT confirmed)"}
        self.assertIsNone(core.borrowed_from(r, {4012: None}))


class _Ctx:
    def __init__(self, shows, resolved, wishlist=False):
        self._shows, self._r = shows, resolved
        self.rule_bgmid = {4012: 545008}
        self.span = {}
        self.promoted_this_run = set()

    def collection(self, _t):
        return self._shows

    def rules(self):
        return {}

    def resolve(self, s):
        return dict(self._r, bgm_id=s["bgm_id"])

    def record_write(self, *_a):
        pass


SHOW = {"bgm_id": 705345, "name": "ふつつかな悪女ではございますが 第2クール",
        "name_cn": "恶女不才，请多关照 ～雏宫蝶鼠换身传～ 第2部分", "date": None, "image": ""}
GUESS = {"mikan_id": 4012, "subgroup": 583, "subgroup_name": "ANi", "available_subgroups": [583],
         "mikan_title": "Mikan Project - 恶女不才", "confidence": "low (name match, bgm id NOT confirmed)"}


class PremiereGate(unittest.TestCase):
    def run_pass(self, pdate):
        ctx = _Ctx([SHOW], GUESS)
        with mock.patch.object(core, "load_premiere_seen", return_value=set()), \
             mock.patch.object(core, "is_manual_old_show", return_value=False), \
             mock.patch.object(core, "cour_still_airing", return_value=True), \
             mock.patch.object(core, "show_premiere_date", return_value=pdate), \
             mock.patch.object(core, "mikan_feed_real_episodes", return_value=True), \
             mock.patch.object(core, "bgm_set_collection_type") as setc, \
             mock.patch.object(core, "add_notification") as note, \
             mock.patch.object(core, "save_premiere_seen"):
            core.premiere_watch_pass("u", "tok", ctx=ctx)
        return setc.called, note.called

    def test_no_air_date_on_a_borrowed_feed_never_fires(self):
        self.assertEqual(self.run_pass(None), (False, False))

    def test_with_an_air_date_the_feed_filter_decides(self):
        self.assertEqual(self.run_pass("2026-01-01"), (True, True))


class PlanGate(unittest.TestCase):
    def plan(self, pdate):
        ctx = _Ctx([SHOW], GUESS)
        with mock.patch.object(core, "is_manual_old_show", return_value=False), \
             mock.patch.object(core, "cour_still_airing", return_value=True), \
             mock.patch.object(core, "show_premiere_date", return_value=pdate), \
             mock.patch.object(core, "bgm_english_alias", return_value=""), \
             mock.patch.object(core, "GRACE_HOURS", 0), \
             mock.patch.object(core, "custom_keyword", return_value=""):
            return core.build_plan("u", "2026.10", ctx=ctx, verbose=False)[0]

    def test_waits_until_the_sequel_airs(self):
        e = self.plan(None)
        self.assertFalse(e["include"])
        self.assertTrue(e["flag"].startswith("wait (feed belongs to bgm 545008"))
        future = (datetime.date.today() + datetime.timedelta(days=30)).isoformat()
        self.assertFalse(self.plan(future)["include"])

    def test_once_aired_the_backlog_is_cut(self):
        e = self.plan("2026-01-01")
        self.assertTrue(e["include"])
        self.assertEqual(e["backlog_before"], "2026-01-01")

    def test_filed_under_the_cour_it_premieres_in(self):
        # Pass runs in 2026.10; the sequel aired 2026-01-11 -> 2026.01, not 2026.10.
        e = self.plan("2026-01-11")
        self.assertEqual(e["season"], "2026.01")
        self.assertTrue(e["feed_path"].startswith("2026.01\\"))


class PlanSeason(unittest.TestCase):
    """A new rule goes under the show's own cour, and only once the show airs."""

    def plan(self, date, pdate="same"):
        show = dict(SHOW, date=date)
        direct = dict(GUESS, confidence="high")
        ctx = _Ctx([show], direct)
        with mock.patch.object(core, "is_manual_old_show", return_value=False), \
             mock.patch.object(core, "cour_still_airing", return_value=True), \
             mock.patch.object(core, "borrowed_from", return_value=None), \
             mock.patch.object(core, "feed_released", return_value=False), \
             mock.patch.object(core, "show_premiere_date",
                               return_value=date if pdate == "same" else pdate), \
             mock.patch.object(core, "bgm_english_alias", return_value=""), \
             mock.patch.object(core, "GRACE_HOURS", 0), \
             mock.patch.object(core, "custom_keyword", return_value=""):
            return core.build_plan("u", "2026.10", ctx=ctx, verbose=False)[0]

    def test_unaired_show_gets_no_rule(self):
        future = (datetime.date.today() + datetime.timedelta(days=22)).isoformat()
        e = self.plan(future)
        self.assertFalse(e["include"])
        self.assertTrue(e["flag"].startswith("wait (premieres"))

    def test_aired_show_is_filed_under_its_own_cour(self):
        aired = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
        e = self.plan(aired)
        self.assertTrue(e["include"])
        self.assertEqual(e["season"], core.season_of(aired))
        self.assertTrue(e["feed_path"].startswith(core.season_of(aired) + "\\"))

    def test_show_from_an_earlier_cour_keeps_its_cour(self):
        self.assertEqual(self.plan("2026-07-02")["season"], "2026.07")

    def test_no_date_falls_back_to_the_pass_cour(self):
        e = self.plan(None, pdate=None)
        self.assertTrue(e["include"])
        self.assertEqual(e["season"], "2026.10")


class UnairedTeardown(unittest.TestCase):
    """A rule made before the premiere comes out of qB; mikan and files stay."""

    def test_rule_and_feed_of_an_unaired_show_are_removed(self):
        rdef = {"affectedFeeds": ["https://mikanani.me/RSS/Bangumi?bangumiId=4012&subgroupid=583"],
                "savePath": "X:\\Bangumi\\2027.01\\x"}
        ctx = mock.Mock(created_this_run=set(), season={}, span={})
        ctx.rules.return_value = {"x": rdef}
        ctx.feed_paths.return_value = {}
        ctx.rule_bgm_id_of.return_value = 705345
        future = (datetime.date.today() + datetime.timedelta(days=22)).isoformat()
        with mock.patch.object(core, "bgm_subject_season", return_value="2027.01"), \
             mock.patch.object(core, "show_premiere_date", return_value=future), \
             mock.patch.object(core, "feed_released", return_value=False), \
             mock.patch.object(core, "remove_subscription") as rm, \
             mock.patch.object(core, "prune_empty_rss_folders") as prune:
            core.reconcile_removed("u", None, False, False, ctx=ctx)
        rm.assert_called_once_with("x", rdef, {}, None, delete_files=False,
                                   unsubscribe_mikan=False)
        ctx.collection_type_of.assert_not_called()
        prune.assert_called_once()


FEED = "https://mikanani.me/RSS/Bangumi?bangumiId=4012&subgroupid=583"
H_OLD, H_NEW = "a" * 40, "b" * 40
XML = (f"<item><link>https://mikanani.me/Home/Episode/{H_OLD}</link>"
       f"<pubDate>2026-09-20T23:45:48</pubDate></item>"
       f"<item><link>https://mikanani.me/Home/Episode/{H_NEW}</link>"
       f"<pubDate>2027-01-10T23:45:48</pubDate></item>")


class BacklogCut(unittest.TestCase):
    def test_only_pre_premiere_articles_are_marked(self):
        arts = [{"id": "1", "isRead": False, "link": f"https://mikanani.me/Home/Episode/{H_OLD}"},
                {"id": "2", "isRead": False, "link": f"https://mikanani.me/Home/Episode/{H_NEW}"}]
        with mock.patch.object(core, "rss_feed_paths", return_value={FEED: "2027.01\\x"}), \
             mock.patch.object(core, "_rss_articles_by_feed", return_value={FEED: arts}), \
             mock.patch.object(core, "http_get", return_value=XML.encode()), \
             mock.patch.object(core, "qb_post") as post:
            self.assertTrue(core.mark_backlog_read(FEED, "2027-01-10"))
        post.assert_called_once_with("/api/v2/rss/markAsRead", {"itemPath": "2027.01\\x", "articleId": "1"})

    def test_an_unloaded_feed_makes_the_rule_wait(self):
        with mock.patch.object(core, "rss_feed_paths", return_value={FEED: "p"}), \
             mock.patch.object(core, "_rss_articles_by_feed", return_value={FEED: []}), \
             mock.patch.object(core, "qb_post"):
            self.assertFalse(core.mark_backlog_read(FEED, "2027-01-10"))


if __name__ == "__main__":
    unittest.main()
