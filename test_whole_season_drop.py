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
             mock.patch.object(core, "rules_by_savepath", return_value={}), \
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


if __name__ == "__main__":
    unittest.main()
