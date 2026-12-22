"""A show that puts its whole season out on one day.

愚者之夜 (bgm 661692) aired all 12 episodes on 2026-11-26. Its mikan page had
the raw bucket 202 first and [NEST] 01-12Fin [NF WEB-DL] [简繁日内封] behind it,
every release a pack over 2 GB. The premiere pass wanted a single episode, the
subgroup pick took the raw bucket, and the post-download sweep would have
deleted the pack as both a batch and an NF rip.
"""
from __future__ import annotations

import unittest
from unittest import mock

import anime_rss as core

NEST = "[NEST] 愚者之夜 / フールナイト / Fool Night [01-12Fin][NF WEB-DL 1080p AVC AAC][简繁日内封]"
BINGE = {"first": "2026-11-26", "last": "2026-11-26", "count": 12}
WEEKLY = {"first": "2026-10-03", "last": "2026-12-19", "count": 12}


class SubgroupPick(unittest.TestCase):
    def test_raw_bucket_goes_last(self):
        with mock.patch.object(core, "PRIORITY_IDS", [583]), \
             mock.patch.object(core, "RAW_SUBGROUP_IDS", {202}):
            self.assertEqual(core.pick_subgroup([202, 1252]), 1252)
            self.assertEqual(core.pick_subgroup([202]), 202)
            self.assertIsNone(core.pick_subgroup([]))


class Detection(unittest.TestCase):
    def test_binge_vs_weekly(self):
        for span, want in ((BINGE, True), (WEEKLY, False),
                           ({"first": "2026-11-26", "last": "2026-11-26", "count": 1}, False),
                           ({"first": None, "last": None, "count": 0}, False)):
            with mock.patch.object(core, "bgm_episode_span", return_value=span):
                self.assertEqual(core.whole_season_drop(661692, {}), want, span)

    def test_pack_counts_as_real_only_for_a_binge(self):
        xml = (f"<item><title>{NEST}</title><enclosure length=\"12600000000\"/>"
               f"<pubDate>2026-11-29T10:00:00</pubDate></item>").encode()
        with mock.patch.object(core, "http_get", return_value=xml):
            self.assertFalse(core.mikan_feed_real_episodes(4132, 1252, "2026-11-26"))
            self.assertTrue(core.mikan_feed_real_episodes(
                4132, 1252, "2026-11-26", packs_ok=True))


class Sweep(unittest.TestCase):
    def run_sweep(self, name, span):
        t = {"name": name, "hash": "c" * 40, "save_path": "X:\\Bangumi\\2026.10\\Fool Night"}
        with mock.patch.object(core, "qb_get_json", return_value=[t]), \
             mock.patch.object(core, "existing_rules", return_value={}), \
             mock.patch.object(core, "rules_by_savepath",
                               return_value={"x:/bangumi/2026.10/fool night": {"affectedFeeds": []}}), \
             mock.patch.object(core, "keyword_hits", return_value=({}, set())), \
             mock.patch.object(core, "load_manual_imports", return_value={}), \
             mock.patch.object(core, "_cour_of_torrent", return_value="2026.10"), \
             mock.patch.object(core, "_torrent_bgm_id", return_value=661692), \
             mock.patch.object(core, "rule_wants_raw", return_value=False), \
             mock.patch.object(core, "bgm_episode_span", return_value=span):
            return core.reject_hard_variants(dry_run=True)

    def test_binge_pack_with_chinese_subs_is_kept(self):
        self.assertEqual(self.run_sweep(NEST, BINGE), 0)

    def test_weekly_show_pack_still_goes(self):
        self.assertEqual(self.run_sweep(NEST, WEEKLY), 1)

    def test_nf_rip_without_chinese_subs_still_goes(self):
        self.assertEqual(self.run_sweep("Fool Night S01E03 1080p NF WEB-DL ENG", BINGE), 1)



class OneShot(unittest.TestCase):
    """A movie or a season pack is taken once, in 简, and its rule then goes."""

    def test_movie_and_binge_are_one_shot_weekly_is_not(self):
        with mock.patch.object(core, "bgm_episode_span", return_value=BINGE):
            self.assertTrue(core.one_shot_show(661692, {}))
        with mock.patch.object(core, "bgm_episode_span",
                               return_value={"first": "2026-09-01", "last": "2026-09-01", "count": 1}):
            self.assertTrue(core.one_shot_show(1, {}))
        with mock.patch.object(core, "bgm_episode_span", return_value=WEEKLY):
            self.assertFalse(core.one_shot_show(1, {}))
        self.assertTrue(core.one_shot_show(None, {}, eps=1))

    def test_rule_retires_once_a_torrent_is_in(self):
        sp = "X:\\Bangumi\\2026.10\\Fool Night"
        rdef = {"savePath": sp, "mustContain": "简",
                "affectedFeeds": ["https://mikanani.me/RSS/Bangumi?bangumiId=4132&subgroupid=1252"]}
        ctx = mock.Mock(span={})
        ctx.rules.return_value = {"Fool Night": rdef}
        ctx.feed_paths.return_value = {}
        ctx.rule_bgm_id_of.return_value = 661692
        tor = [{"hash": "D" * 40, "save_path": sp + "\\", "name": "[NEST] Fool Night S01"}]
        saved = {}
        with mock.patch.object(core, "qb_get_json", return_value=tor), \
             mock.patch.object(core, "bgm_episode_span", return_value=BINGE), \
             mock.patch.object(core, "load_manual_imports", return_value={}), \
             mock.patch.object(core, "save_manual_imports", side_effect=saved.update), \
             mock.patch.object(core, "remove_subscription") as rm, \
             mock.patch.object(core, "prune_empty_rss_folders"):
            self.assertEqual(core.retire_one_shot_rules(ctx, "cookie"), 1)
        rm.assert_called_once_with("Fool Night", rdef, {}, "cookie",
                                   delete_files=False, unsubscribe_mikan=True)
        entry = saved["d" * 40]
        self.assertEqual((entry["bgm_id"], entry["one_shot"], entry["season"]),
                         (661692, True, "2026.10"))

    def test_nothing_in_qb_yet_keeps_the_rule(self):
        ctx = mock.Mock(span={})
        ctx.rules.return_value = {"Fool Night": {"savePath": "X:\\Bangumi\\2026.10\\Fool Night",
                                                 "mustContain": "简"}}
        ctx.rule_bgm_id_of.return_value = 661692
        with mock.patch.object(core, "qb_get_json", return_value=[]), \
             mock.patch.object(core, "bgm_episode_span", return_value=BINGE), \
             mock.patch.object(core, "remove_subscription") as rm:
            self.assertEqual(core.retire_one_shot_rules(ctx, None), 0)
        rm.assert_not_called()

    def test_a_weekly_rule_on_a_one_episode_page_is_left_alone(self):
        sp = "X:\\Bangumi\\2026.10\\SBR"
        ctx = mock.Mock(span={})
        ctx.rules.return_value = {"SBR": {"savePath": sp, "mustContain": core.CJK_SUB_REQUIRED}}
        ctx.rule_bgm_id_of.return_value = 551918
        tor = [{"hash": "f" * 40, "save_path": sp, "name": "x"}]
        with mock.patch.object(core, "qb_get_json", return_value=tor), \
             mock.patch.object(core, "bgm_episode_span",
                               return_value={"first": "2026-03-19", "last": "2026-03-19", "count": 1}), \
             mock.patch.object(core, "remove_subscription") as rm:
            self.assertEqual(core.retire_one_shot_rules(ctx, None), 0)
        rm.assert_not_called()

    def test_done_ids_come_from_the_ledger(self):
        with mock.patch.object(core, "load_manual_imports", return_value={
                "a": {"bgm_id": 661692, "one_shot": True}, "b": {"bgm_id": 5}}):
            self.assertEqual(core.one_shot_done_ids(), {661692})


class SweepReadsTheTitle(unittest.TestCase):
    def test_nf_torrent_whose_mikan_title_has_chinese_subs_stays(self):
        h = "e" * 40
        t = {"name": "[NEST] Fool Night S01E01 [NF WEB-DL 1080p]", "hash": h,
             "save_path": "X:\\Bangumi\\2026.10\\x"}
        arts = {"f": [{"title": "[NEST] 愚者之夜 [01][NF WEB-DL][简繁日内封]",
                       "link": f"https://mikanani.me/Home/Episode/{h}"}]}
        with mock.patch.object(core, "qb_get_json", return_value=[t]), \
             mock.patch.object(core, "existing_rules", return_value={}), \
             mock.patch.object(core, "rules_by_savepath",
                               return_value={"x:/bangumi/2026.10/x": {"affectedFeeds": []}}), \
             mock.patch.object(core, "keyword_hits", return_value=({}, set())), \
             mock.patch.object(core, "load_manual_imports", return_value={}), \
             mock.patch.object(core, "_cour_of_torrent", return_value="2026.10"), \
             mock.patch.object(core, "_torrent_bgm_id", return_value=1), \
             mock.patch.object(core, "rule_wants_raw", return_value=False), \
             mock.patch.object(core, "bgm_episode_span", return_value=WEEKLY), \
             mock.patch.object(core, "_rss_articles_by_feed", return_value=arts):
            self.assertEqual(core.reject_hard_variants(dry_run=True), 0)


if __name__ == "__main__":
    unittest.main()


class MovieByType(unittest.TestCase):
    """bgm's type field names a movie even when the episode list says nothing."""

    def test_a_movie_is_one_shot_whatever_its_episode_list(self):
        with mock.patch.object(core, "bgm_subject_platform", return_value="剧场版"), \
             mock.patch.object(core, "bgm_episode_span", return_value=WEEKLY):
            self.assertTrue(core.one_shot_show(362577, {}))

    def test_a_tv_show_still_goes_by_its_schedule(self):
        with mock.patch.object(core, "bgm_subject_platform", return_value="TV"), \
             mock.patch.object(core, "bgm_episode_span", return_value=WEEKLY):
            self.assertFalse(core.one_shot_show(1, {}))


class SimplifiedSubs(unittest.TestCase):
    """The one-shot filter takes every way a title says simplified Chinese."""

    def test_simplified_tags_pass(self):
        for name in ("[NEST] Fool Night S01 [简繁日内封]", "X [WebRip 1080p][CHS]",
                     "Movie [1080p][SC]", "X [JPSC] 1080p", "X.zh-Hans.mkv",
                     "[GB][1080P]", "X [CHS_JP]", "X [简体]"):
            self.assertTrue(core.has_simplified_subs(name), name)

    def test_words_sizes_and_traditional_do_not(self):
        for name in ("X [1080p][DISC]", "SCENE release", "X [CHT]", "X [2.5GB][1080p]",
                     "[NF WEB-DL 1080p]", "X [繁日内封]", "X [JPTC]"):
            self.assertFalse(core.has_simplified_subs(name), name)

    def test_any_chinese_tag_keeps_a_release_from_the_raw_sweep(self):
        self.assertTrue(core._has_chinese_subs("X [JPTC]"))
        self.assertFalse(core._has_chinese_subs("X [1080p][DISC]"))

    def test_only_the_one_shot_filter_is_written_as_a_regex(self):
        mk = core.make_rule_def
        self.assertTrue(mk("n", "2026.10", "f", core.ONE_SHOT_MUST_CONTAIN)["useRegex"])
        self.assertFalse(mk("n", "2026.10", "f", core.ONE_SHOT_MUST_CONTAIN,
                            keyword="kw")["useRegex"])
        self.assertFalse(mk("n", "2026.10", "f", core.CJK_SUB_REQUIRED)["useRegex"])

    def test_a_plain_简_rule_is_upgraded_to_the_regex(self):
        rdef = {"savePath": "X:\\Bangumi\\2026.10\\Fool Night", "mustContain": "简",
                "affectedFeeds": ["f"]}
        ctx = mock.Mock(span={}, rule_bgmid={})
        ctx.rules.return_value = {"Fool Night": rdef}
        with mock.patch.object(core, "rule_wants_raw", return_value=False), \
             mock.patch.object(core, "rule_custom_keyword", return_value=""), \
             mock.patch.object(core, "rule_bgm_id", return_value=661692), \
             mock.patch.object(core, "bgm_episode_span", return_value=BINGE), \
             mock.patch.object(core, "qb_post") as post:
            self.assertEqual(core.reconcile_rule_cjk_whitelist(ctx=ctx), 1)
        sent = __import__("json").loads(post.call_args[0][1]["ruleDef"])
        self.assertEqual((sent["mustContain"], sent["useRegex"]),
                         (core.ONE_SHOT_MUST_CONTAIN, True))
