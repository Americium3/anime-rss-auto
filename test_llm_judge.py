"""The local model's second opinion (llm_judge) and where the rules defer to it.

Deleting a torrent and taking down a subscription need the rules and the model
to agree. The sync pass never waits for the model: it queues a question, holds
the destructive step, and reads the answer on a later pass.
"""
from __future__ import annotations

import json
import unittest
from unittest import mock

import anime_rss as core
import llm_judge

WEEKLY = {"first": "2026-10-03", "last": "2026-12-19", "count": 12}
EMPTY = {"first": None, "last": None, "count": 0}
ONE = {"first": "2026-01-10", "last": "2026-01-10", "count": 1}


def put_verdict(key, **v):
    data = json.loads(llm_judge.VERDICTS_PATH.read_text(encoding="utf-8")) \
        if llm_judge.VERDICTS_PATH.exists() else {}
    data[key] = dict({"confidence": 0.9, "at": 0}, **v)
    llm_judge.VERDICTS_PATH.write_text(json.dumps(data), encoding="utf-8")


class Store(unittest.TestCase):
    def test_a_question_is_queued_once_and_cleared_by_its_answer(self):
        self.assertTrue(llm_judge.enqueue("show:1", {"bgm_id": 1}))
        self.assertFalse(llm_judge.enqueue("show:1", {"bgm_id": 1}))
        llm_judge._finish("show:1", {"kind": "movie", "confidence": 0.9})
        self.assertEqual(llm_judge.pending(), {})
        self.assertEqual(llm_judge.verdict("show:1")["kind"], "movie")
        self.assertFalse(llm_judge.enqueue("show:1", {"bgm_id": 1}))

    def test_a_low_confidence_answer_is_not_acted_on(self):
        put_verdict("show:2", kind="movie", confidence=0.4)
        self.assertIsNone(llm_judge.verdict("show:2", 0.7))

    def test_a_failure_is_not_retried_at_once(self):
        llm_judge._finish("show:3", {"error": "timeout", "at": __import__("time").time()})
        self.assertFalse(llm_judge.enqueue("show:3", {}))
        self.assertIsNone(llm_judge.verdict("show:3"))


class Games(unittest.TestCase):
    def proc(self, exe):
        p = mock.Mock()
        p.info = {"exe": exe}
        return p

    def test_a_steam_game_counts_and_wallpaper_engine_does_not(self):
        import psutil
        with mock.patch.object(psutil, "process_iter", return_value=[
                self.proc(r"X:\E-Games\SteamLibrary\steamapps\common\wallpaper_engine\wallpaper64.exe"),
                self.proc(r"C:\Program Files (x86)\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe")]):
            self.assertIsNone(llm_judge.running_game())
        with mock.patch.object(psutil, "process_iter", return_value=[
                self.proc(r"X:\E-Games\SteamLibrary\steamapps\common\Ace Attorney\GK12.exe")]):
            self.assertEqual(llm_judge.running_game(), "gk12.exe")

    def test_a_game_moves_the_model_to_the_cpu(self):
        llm_judge.enqueue("show:9", {"bgm_id": 9})
        with mock.patch.object(llm_judge, "running_game", return_value="gk12.exe"), \
             mock.patch.object(llm_judge, "ollama_up", return_value=True), \
             mock.patch.object(llm_judge, "ask", return_value={
                 "kind": "weekly", "confidence": 0.9, "reason": "r"}) as ask:
            self.assertEqual(llm_judge.drain_once(lambda k, i: {"x": 1}, llm_judge.settings(),
                                                  log=lambda m: None), 1)
        self.assertEqual(ask.call_args[0][0]["num_gpu"], 0)
        self.assertEqual(llm_judge.verdict("show:9")["device"], "cpu")

    def test_without_a_game_the_card_is_used(self):
        llm_judge.enqueue("show:10", {"bgm_id": 10})
        with mock.patch.object(llm_judge, "running_game", return_value=None), \
             mock.patch.object(llm_judge, "ollama_up", return_value=True), \
             mock.patch.object(llm_judge, "ask", return_value={
                 "kind": "weekly", "confidence": 0.9, "reason": "r"}) as ask:
            llm_judge.drain_once(lambda k, i: {"x": 1}, llm_judge.settings(), log=lambda m: None)
        self.assertNotIn("num_gpu", ask.call_args[0][0])

    def test_an_answer_is_stored_when_the_card_is_free(self):
        llm_judge.enqueue("release:ab", {"hash": "ab"})
        with mock.patch.object(llm_judge, "running_game", return_value=None), \
             mock.patch.object(llm_judge, "ollama_up", return_value=True), \
             mock.patch.object(llm_judge, "ask", return_value={
                 "subs": "none", "pack": "season", "confidence": 0.95, "reason": "NF 原版"}):
            n = llm_judge.drain_once(lambda k, i: {"torrent_name": "x"}, llm_judge.settings(),
                                     log=lambda m: None)
        self.assertEqual(n, 1)
        self.assertEqual(llm_judge.verdict("release:ab")["subs"], "none")


class OneShotSettled(unittest.TestCase):
    def setUp(self):
        p = mock.patch.dict(core.LLM, {"enabled": True})
        p.start()
        self.addCleanup(p.stop)

    def test_a_one_episode_subject_is_a_guess_until_the_model_answers(self):
        with mock.patch.object(core, "bgm_episode_span", return_value=ONE):
            self.assertEqual(core.one_shot_verdict(551918, {}), (True, False))
        self.assertIn("show:551918", llm_judge.pending())
        put_verdict("show:551918", kind="weekly")
        with mock.patch.object(core, "bgm_episode_span", return_value=ONE):
            self.assertEqual(core.one_shot_verdict(551918, {}), (False, True))

    def test_an_unsure_answer_settles_on_the_rules_guess(self):
        # 少女与战车 第5话: movie at 0.55. Never asked again, so waiting would hold forever.
        put_verdict("show:208829", kind="movie", confidence=0.55)
        with mock.patch.object(core, "bgm_episode_span", return_value=ONE):
            self.assertEqual(core.one_shot_verdict(208829, {}), (True, True))
        put_verdict("show:7", kind="one_shot_season", confidence=0.4)
        with mock.patch.object(core, "bgm_episode_span", return_value=EMPTY):
            self.assertEqual(core.one_shot_verdict(7, {}), (False, True))
        self.assertNotIn("show:7", llm_judge.pending())

    def test_no_episode_list_asks_the_model(self):
        with mock.patch.object(core, "bgm_episode_span", return_value=EMPTY):
            self.assertEqual(core.one_shot_verdict(7, {}), (False, False))
        self.assertIn("show:7", llm_judge.pending())

    def test_a_plain_weekly_schedule_needs_no_model(self):
        with mock.patch.object(core, "bgm_episode_span", return_value=WEEKLY):
            self.assertEqual(core.one_shot_verdict(8, {}), (False, True))
        self.assertEqual(llm_judge.pending(), {})

    def test_retirement_waits_for_a_settled_answer(self):
        sp = "X:\\Bangumi\\2026.10\\SBR"
        ctx = mock.Mock(span={})
        ctx.rules.return_value = {"SBR": {"savePath": sp, "mustContain": core.ONE_SHOT_MUST_CONTAIN}}
        ctx.rule_bgm_id_of.return_value = 551918
        with mock.patch.object(core, "qb_get_json",
                               return_value=[{"hash": "f" * 40, "save_path": sp, "name": "x"}]), \
             mock.patch.object(core, "bgm_episode_span", return_value=ONE), \
             mock.patch.object(core, "remove_subscription") as rm:
            self.assertEqual(core.retire_one_shot_rules(ctx, None), 0)
        rm.assert_not_called()

    def test_the_filter_widens_back_when_the_model_says_weekly(self):
        put_verdict("show:551918", kind="weekly")
        rdef = {"savePath": "X:\\Bangumi\\2026.10\\SBR", "mustContain": core.ONE_SHOT_MUST_CONTAIN,
                "useRegex": True, "affectedFeeds": ["f"]}
        ctx = mock.Mock(span={}, rule_bgmid={})
        ctx.rules.return_value = {"SBR": rdef}
        with mock.patch.object(core, "rule_wants_raw", return_value=False), \
             mock.patch.object(core, "rule_custom_keyword", return_value=""), \
             mock.patch.object(core, "rule_bgm_id", return_value=551918), \
             mock.patch.object(core, "qb_post") as post:
            self.assertEqual(core.reconcile_rule_cjk_whitelist(ctx=ctx), 1)
        sent = json.loads(post.call_args[0][1]["ruleDef"])
        self.assertEqual((sent["mustContain"], sent["useRegex"]), (core.CJK_SUB_REQUIRED, False))


class HeldDeletion(unittest.TestCase):
    RAW = {"hash": "C" * 40, "name": "Fool Night S01 1080p NF WEB-DL DDP5.1 H 264",
           "save_path": "X:\\Bangumi\\2026.10\\Fool Night"}

    def setUp(self):
        p = mock.patch.dict(core.LLM, {"enabled": True})
        p.start()
        self.addCleanup(p.stop)

    RULES = {"x:/bangumi/2026.10/fool night": {"affectedFeeds": []}}

    def sweep(self, rules=RULES):
        with mock.patch.object(core, "qb_get_json", return_value=[self.RAW]), \
             mock.patch.object(core, "existing_rules", return_value={}), \
             mock.patch.object(core, "rules_by_savepath", return_value=rules), \
             mock.patch.object(core, "keyword_hits", return_value=({}, set())), \
             mock.patch.object(core, "load_manual_imports", return_value={}), \
             mock.patch.object(core, "_rss_articles_by_feed", return_value={}), \
             mock.patch.object(core, "_cour_of_torrent", return_value="2026.10"), \
             mock.patch.object(core, "_torrent_bgm_id", return_value=661692), \
             mock.patch.object(core, "rule_wants_raw", return_value=False), \
             mock.patch.object(core, "bgm_episode_span", return_value=WEEKLY), \
             mock.patch.object(core, "mirror_unlink"), \
             mock.patch.object(core, "qb_post") as post:
            n = core.reject_hard_variants()
        return n, [c[0][0] for c in post.call_args_list]

    def test_without_an_answer_the_torrent_is_stopped_and_held(self):
        n, calls = self.sweep()
        self.assertEqual(n, 0)
        self.assertIn("/api/v2/torrents/stop", calls)
        self.assertNotIn("/api/v2/torrents/delete", calls)
        self.assertEqual(core.load_held()["c" * 40]["state"], "waiting")
        self.assertIn("release:" + "c" * 40, llm_judge.pending())

    def test_agreement_deletes(self):
        put_verdict("release:" + "c" * 40, subs="none", pack="season")
        n, calls = self.sweep()
        self.assertEqual(n, 1)
        self.assertIn("/api/v2/torrents/delete", calls)

    def test_an_unsure_answer_goes_to_the_user(self):
        put_verdict("release:" + "c" * 40, subs="none", pack="season", confidence=0.5, reason="看不清")
        n, calls = self.sweep()
        self.assertEqual(n, 0)
        self.assertNotIn("/api/v2/torrents/delete", calls)
        entry = core.load_held()["c" * 40]
        self.assertEqual(entry["state"], "unsure")
        self.assertEqual(entry["verdict"]["reason"], "看不清")
        self.assertNotIn("release:" + "c" * 40, llm_judge.pending())

    def test_disagreement_waits_for_the_user_and_keep_is_final(self):
        put_verdict("release:" + "c" * 40, subs="both", pack="season", reason="标题写了简繁")
        n, _ = self.sweep()
        self.assertEqual(n, 0)
        self.assertEqual(core.load_held()["c" * 40]["state"], "disagree")
        held = core.load_held()
        held["c" * 40]["state"] = "kept"
        core.save_held(held)
        n, calls = self.sweep()
        self.assertEqual((n, calls), (0, []))

    def test_a_finished_show_keeps_its_files(self):
        """战车椅子, 2026-12-21: marked 看过, its raw-bucket rule removed in the same
        pass, and the eleven raws it had asked for were next in line to be deleted."""
        put_verdict("release:" + "c" * 40, subs="none", pack="season")
        for enabled in (True, False):
            with mock.patch.dict(core.LLM, {"enabled": enabled}):
                self.assertEqual(self.sweep(rules={}), (0, []))
        self.assertEqual(core.load_held(), {})

    def test_a_hold_is_undone_once_the_rule_is_gone(self):
        self.sweep()
        self.assertIn("c" * 40, core.load_held())
        n, calls = self.sweep(rules={})
        self.assertEqual((n, calls), (0, ["/api/v2/torrents/start"]))
        self.assertEqual(core.load_held(), {})

    def test_the_users_keep_outlives_the_rule(self):
        self.sweep()
        held = core.load_held()
        held["c" * 40]["state"] = "kept"
        core.save_held(held)
        self.assertEqual(self.sweep(rules={}), (0, []))
        self.assertEqual(core.load_held()["c" * 40]["state"], "kept")

    def test_with_the_model_off_the_rules_act_alone(self):
        with mock.patch.dict(core.LLM, {"enabled": False}):
            n, calls = self.sweep()
        self.assertEqual(n, 1)
        self.assertIn("/api/v2/torrents/delete", calls)


if __name__ == "__main__":
    unittest.main()
