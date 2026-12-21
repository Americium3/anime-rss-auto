"""2026-12-20: a 先行 release counts; any fansub resource means the show has aired."""
import datetime
import unittest
from unittest import mock

import anime_rss as core


def feed(*items):
    return "".join(f"<item><title>{t}</title><enclosure length=\"{n}\"/>"
                   f"<pubDate>{d}T10:00:00</pubDate></item>" for t, n, d in items).encode()


SOON = str(datetime.date.today() + datetime.timedelta(days=6))
PAST = str(datetime.date.today() - datetime.timedelta(days=30))


class FeedReleased(unittest.TestCase):
    def check(self, xml, **kw):
        core._FEED_RELEASED.clear()
        with mock.patch.object(core, "http_get", return_value=xml):
            return core.feed_released("u", **kw)

    def test_an_advance_release_counts(self):
        self.assertTrue(self.check(feed(("[ANi] 某番 - 01 先行 [1080P][CHT]", 400_000_000, PAST))))

    def test_a_trailer_does_not(self):
        self.assertFalse(self.check(feed(("[字幕组] 某番 予告 PV", 50_000_000, PAST))))

    def test_a_borrowed_feed_keeps_the_date_floor(self):
        xml = feed(("[LoliHouse] 前作 - 12 [简繁内封]", 400_000_000, PAST))
        self.assertTrue(self.check(xml))
        self.assertFalse(self.check(xml, not_before=SOON))


class Rules(unittest.TestCase):
    def test_new_rules_do_not_exclude_advance_releases(self):
        rd = core.make_rule_def("X", "2027.01", "u", core.CJK_SUB_REQUIRED)
        self.assertNotIn("先行", rd["mustNotContain"].split("|"))

    def test_old_rules_lose_the_program_added_exclusion(self):
        self.assertNotIn("先行", core._merge_must_not_contain("先行|ABEMA").split("|"))

    def test_the_user_can_still_ask_for_it(self):
        with mock.patch.dict(core.CONFIG, {"rule_must_not_contain": "先行"}):
            self.assertIn("先行", core._merge_must_not_contain("先行|ABEMA").split("|"))


class GuessedEntry(unittest.TestCase):
    """暗杀者第二季: a name-match guess landed on season 1's entry (2568), whose page
    could not be read that pass. Season 1's episodes must not read as an early release."""

    def run_premiere(self, confidence, lender):
        ctx = mock.MagicMock()
        ctx.collection.return_value = [{"bgm_id": 456077, "date": SOON, "name": "x",
                                        "name_cn": "x", "image": "", "eps": 12}]
        ctx.resolve.return_value = {"mikan_id": 2568, "subgroup": 370,
                                    "subgroup_name": "LoliHouse", "confidence": confidence}
        with mock.patch.object(core, "load_premiere_seen", return_value=set()), \
             mock.patch.object(core, "is_manual_old_show", return_value=False), \
             mock.patch.object(core, "cour_still_airing", return_value=True), \
             mock.patch.object(core, "show_premiere_date", return_value=SOON), \
             mock.patch.object(core, "borrowed_from", return_value=lender), \
             mock.patch.object(core, "one_shot_show", return_value=False), \
             mock.patch.object(core, "feed_released", return_value=True), \
             mock.patch.object(core, "bgm_set_collection_type") as setc, \
             mock.patch.object(core, "add_notification"), \
             mock.patch.object(core, "save_premiere_seen"):
            core.premiere_watch_pass("u", "tok", ctx=ctx)
        return setc.called

    def test_a_guess_waits_for_the_date_even_when_the_page_said_nothing(self):
        self.assertFalse(self.run_premiere("low (name match, bgm id NOT confirmed)", None))

    def test_an_entry_that_names_the_show_goes_early(self):
        self.assertTrue(self.run_premiere("high", None))


class Teardown(unittest.TestCase):
    """A rule ahead of bgm's premiere date stays once a fansub has put something out."""

    def run_reconcile(self, released):
        rdef = {"savePath": "X:\\Bangumi\\2027.01\\X",
                "affectedFeeds": ["https://mikan/RSS/Bangumi?bangumiId=9&subgroupid=583"]}
        ctx = mock.MagicMock()
        ctx.rules.return_value = {"X": rdef}
        ctx.created_this_run = set()
        ctx.rule_bgm_id_of.return_value = 77
        ctx.collection_type_of.return_value = 3
        with mock.patch.object(core, "bgm_subject_season", return_value="2027.01"), \
             mock.patch.object(core, "show_premiere_date", return_value=SOON), \
             mock.patch.object(core, "feed_released", return_value=released), \
             mock.patch.object(core, "qb_post") as post:
            core.reconcile_removed("u", None, dry_run=False, purge_dropped=False, ctx=ctx)
        return [c[0][0] for c in post.call_args_list]

    def test_released_early_keeps_its_rule(self):
        self.assertNotIn("/api/v2/rss/removeRule", self.run_reconcile(True))

    def test_nothing_out_yet_is_torn_down(self):
        self.assertIn("/api/v2/rss/removeRule", self.run_reconcile(False))


if __name__ == "__main__":
    unittest.main()
