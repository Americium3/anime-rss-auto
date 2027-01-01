#!/usr/bin/env python3
"""Tests: a mikan entry that search lists before its page opens, and the
redesigned mikan pages.

Run:  python test_mikan_page_missing.py       (stdlib unittest, no network, no qB)

末世孤雄 (bgm 478555, mikan 4184) aired 2027-01-01 and ANi's episode 1 was on
mikan 34 minutes later. The watch pass had just looked, search had answered 4184,
and /Home/Bangumi/4184 had redirected to mikan's front page with status 200. The
front page names no subject and no fansub, so the show was filed as a name-match
guess with an empty roster and kept for 24 hours. It stayed 想看, and because it
had a mikan id it also left the "not found on mikan" banner.

The same week mikan changed its markup. Subscriptions came back 400, a pasted
episode link no longer led to its show, and fansubs lost their names.
"""
from __future__ import annotations

import email.message
import io
import json
import time
import unittest
import unittest.mock as mock

import anime_rss as core
import webui

BGM, MIKAN, ANI = 478555, 4184, 583
SHOW = {"bgm_id": BGM, "name": "ゾンビのあふれた世界で俺だけが襲われない",
        "name_cn": "末世孤雄", "date": "2027-01-01"}
GUESS = "low (name match, bgm id NOT confirmed)"

FRONT_PAGE = ('<title>蜜柑计划 - Mikan Project</title>'
              '<a href="/Home/Bangumi/4184">末世孤雄</a>'
              '<a href="/RSS/Bangumi?bangumiId=41840">RSS</a>')
EMPTY_PAGE = ('<title>Mikan Project - 末世孤雄</title>'
              '<a href="/RSS/Bangumi?bangumiId=4184">RSS</a>')
SHOW_PAGE = EMPTY_PAGE + ('<a href="https://bgm.tv/subject/478555">Bangumi</a>'
                          '<a href="/RSS/Bangumi?bangumiId=4184&subgroupid=615">RSS</a>'
                          '<a href="/RSS/Bangumi?bangumiId=4184&subgroupid=583">RSS</a>')
SEARCH = '<a href="/Home/Bangumi/4184">末世孤雄</a>'


def mikan(page):
    return lambda url, **_: (SEARCH if "/Home/Search" in url else page).encode()


class PageCase(unittest.TestCase):
    def info(self, page):
        with mock.patch.object(core, "http_get", mikan(page)):
            return core.mikan_bangumi_info(MIKAN)

    def test_the_front_page_is_not_a_show(self):
        with self.assertRaises(core.HttpError) as caught:
            self.info(FRONT_PAGE)
        self.assertEqual(caught.exception.code, 404)

    def test_a_page_with_no_fansub_yet_is_a_show(self):
        self.assertEqual(self.info(EMPTY_PAGE)["subgroups"], [])

    def test_the_real_page_reads_as_before(self):
        self.assertEqual(self.info(SHOW_PAGE), {
            "bgm_id": BGM, "subgroups": [ANI, 615], "title": "Mikan Project - 末世孤雄"})


class ResolveCase(unittest.TestCase):
    def resolve(self, page, cached=None):
        ctx = core.SyncContext.__new__(core.SyncContext)
        ctx.user, ctx.dirty = "1", False
        ctx.resolve_memo, ctx.collections = {}, {}
        ctx.mikan_bgm_ids, ctx.rule_bgmid, ctx.span = {}, {}, {}
        ctx._rules, ctx._feed_paths, ctx._feed_by_mikan = {}, None, None
        ctx.resolve_disk = {str(BGM): cached} if cached else {}
        with mock.patch.object(core, "http_get", side_effect=mikan(page)) as get, \
             mock.patch.object(core, "bgm_alias_names", return_value=[]), \
             mock.patch.object(core, "load_mikan_overrides", return_value={}), \
             mock.patch.object(core, "load_grace", return_value={}):
            return ctx.resolve(SHOW), ctx.resolve_disk[str(BGM)], get

    def cached(self, *, subs, confidence, age):
        return {"mikan_id": MIKAN, "available_subgroups": subs, "mikan_title": "t",
                "confidence": confidence, "resolved_at": time.time() - age}

    def test_a_missing_page_leaves_the_show_unresolved(self):
        """Unresolved is what keeps it on the banner and brings the search back."""
        got, kept, _ = self.resolve(FRONT_PAGE)
        self.assertEqual(got["confidence"], "UNRESOLVED")
        self.assertIsNone(kept["mikan_id"])

    def test_the_record_that_hid_the_show_heals_itself(self):
        got, _, _ = self.resolve(SHOW_PAGE, self.cached(
            subs=[], confidence=GUESS, age=core.NEGATIVE_TTL + 1))
        self.assertEqual((got["subgroup"], got["confidence"]), (ANI, "high"))

    def test_a_guess_or_an_empty_roster_is_looked_up_again_soon(self):
        for subs, confidence in (([], "high"), ([ANI], GUESS)):
            with self.subTest(subs=subs, confidence=confidence):
                for age, asks in ((60, False), (core.NEGATIVE_TTL + 1, True)):
                    _, _, get = self.resolve(SHOW_PAGE, self.cached(
                        subs=subs, confidence=confidence, age=age))
                    self.assertEqual(get.called, asks, age)

    def test_a_settled_answer_still_keeps_for_a_day(self):
        _, _, get = self.resolve(SHOW_PAGE, self.cached(
            subs=[ANI], confidence="high", age=core.RESOLVE_TTL - 60))
        get.assert_not_called()


class RedesignCase(unittest.TestCase):
    def test_a_subscription_carries_the_token_and_its_cookie(self):
        """mikan refuses the POST unless both came from the same answer."""
        sent = []

        def urlopen(req, timeout=15):
            sent.append(req)
            body = io.BytesIO(json.dumps({"token": "T", "success": True}).encode())
            body.headers = email.message.Message()
            body.headers["Set-Cookie"] = ".AspNetCore.Identity.Application=new; path=/"
            body.headers["Set-Cookie"] = ".AspNetCore.Antiforgery.x=G; path=/; httponly"
            return body

        with mock.patch.object(core.urllib.request, "urlopen", urlopen):
            core.mikan_post("/Home/SubscribeBangumi", {"BangumiID": MIKAN}, "me")
        ask, post = sent
        self.assertTrue(ask.full_url.endswith("/Home/AntiforgeryToken"))
        self.assertEqual(ask.get_header("Cookie"), ".AspNetCore.Identity.Application=me")
        self.assertEqual(post.get_header("Requestverificationtoken"), "T")
        self.assertEqual(post.get_header("Cookie"),
                         ".AspNetCore.Identity.Application=me; .AspNetCore.Antiforgery.x=G")

    def test_an_episode_page_still_leads_to_its_show(self):
        page = '<title>e - Mikan Project</title><a href="/Home/Bangumi/4184#583">末世孤雄</a>'
        with mock.patch.object(core, "http_get", mikan(page)):
            self.assertEqual(core.mikan_episode_info("a" * 40)["mikan_id"], MIKAN)

    def test_fansubs_are_named_from_the_page_data(self):
        data = {"subtitleGroups": [{"id": 615, "name": "Kirara Fantasia"}]}
        page = SHOW_PAGE + ('<script type="application/json" id="mikan-data">'
                            + json.dumps(data) + "</script>")
        with mock.patch.object(core, "http_get", mikan(page)), \
             mock.patch.object(webui, "_save_page_names"), \
             mock.patch.dict(webui._page_names, clear=True), \
             mock.patch.dict(webui._group_names, {ANI: "ANi"}, clear=True):
            self.assertEqual({g["id"]: g["name"] for g in webui.mikan_subgroups_named(MIKAN)},
                             {615: "Kirara Fantasia", ANI: "ANi"})


if __name__ == "__main__":
    unittest.main()
