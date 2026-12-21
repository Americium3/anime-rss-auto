"""Autocomplete: when a show counts as watched to the end."""
import datetime
import io
import json
import unittest
from unittest import mock

import anime_rss as core

TODAY = datetime.date.today()


def day(n):
    return str(TODAY + datetime.timedelta(days=n))


def page(eps):
    data = [{"type": 2 if watched else 0, "episode": {"type": 0, "airdate": ad}}
            for ad, watched in eps]
    return io.BytesIO(json.dumps({"data": data, "total": len(data)}).encode())


def progress(eps):
    resp = mock.MagicMock()
    resp.__enter__.return_value = page(eps)
    with mock.patch.object(core.urllib.request, "urlopen", return_value=resp):
        return core.bgm_watched_progress("tok", 1)


class FinaleAired(unittest.TestCase):
    def test_a_watched_episode_has_aired_whatever_bgm_says(self):
        # 大圣女: bgm dates ep 13 a week out; the subgroup released it early and it was watched.
        self.assertEqual(progress([(day(-7), True), (day(6), True)]), (2, 2, True))

    def test_an_unwatched_future_episode_has_not(self):
        self.assertEqual(progress([(day(-7), True), (day(6), False)]), (2, 1, False))

    def test_a_blank_airdate_still_blocks(self):
        self.assertEqual(progress([(day(-7), True), ("", True)]), (2, 2, False))


class Prefilter(unittest.TestCase):
    """bgm's last airdate still ahead: check bgm only once the fansub has put it all out."""

    def run_pass(self, last, released):
        ctx = mock.MagicMock()
        ctx.collection.return_value = [{"bgm_id": 1, "date": day(-80), "name": "x",
                                        "name_cn": "x", "image": ""}]
        with mock.patch.object(core, "is_manual_old_show", return_value=False), \
             mock.patch.object(core, "cour_still_airing", return_value=True), \
             mock.patch.object(core, "bgm_episode_span", return_value={"last": last, "count": 13}), \
             mock.patch.object(core, "_released_episodes", return_value=released), \
             mock.patch.object(core, "bgm_watched_progress", return_value=(13, 13, True)) as prog, \
             mock.patch.object(core, "bgm_set_collection_type") as setc, \
             mock.patch.object(core, "add_notification"):
            core.autocomplete_watched_pass("u", "tok", ctx=ctx)
        return prog.called, setc.called

    def test_every_listed_episode_released_is_checked_whatever_the_date(self):
        self.assertEqual(self.run_pass(day(40), {1: set(range(1, 14))}), (True, True))

    def test_a_season_pack_counts_as_all_released(self):
        self.assertEqual(self.run_pass(day(40), {1: {"pack"}}), (True, True))

    def test_episodes_still_to_come_are_skipped(self):
        self.assertEqual(self.run_pass(day(6), {1: set(range(1, 13))}), (False, False))

    def test_qb_unreadable_falls_back_to_asking_bgm(self):
        self.assertEqual(self.run_pass(day(6), None), (True, True))

    def test_a_past_finale_is_checked(self):
        self.assertEqual(self.run_pass(day(-1), {}), (True, True))


if __name__ == "__main__":
    unittest.main()
