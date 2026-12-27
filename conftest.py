"""Keep tests off the network and out of the live state files.

one_shot_verdict asks bgm whether a subject is a 剧场版 and may queue a
question for the local model; a test that needs either patches it itself.
"""
from unittest import mock

import pytest

import anime_rss
import llm_judge
import episode_maps


@pytest.fixture(autouse=True)
def _isolated(tmp_path):
    with mock.patch.object(episode_maps, "DB", tmp_path / "maps.sqlite3"), \
         mock.patch.object(anime_rss, "bgm_subject_platform", return_value=""), \
         mock.patch.dict(anime_rss.LLM, {"enabled": False}), \
         mock.patch.object(llm_judge, "VERDICTS_PATH", tmp_path / "llm_verdicts.json"), \
         mock.patch.object(llm_judge, "QUEUE_PATH", tmp_path / "llm_queue.json"), \
         mock.patch.object(anime_rss, "HELD_PATH", tmp_path / "held_deletions.json"), \
         mock.patch.object(anime_rss, "RULE_OWNERS_PATH", tmp_path / "rule_owners.json"), \
         mock.patch.object(anime_rss, "SEED_STATES_PATH", tmp_path / "seed_states.json"), \
         mock.patch.object(anime_rss, "JF_PLAYED_SEEN_PATH", tmp_path / "jf_played_seen.json"), \
         mock.patch.dict(anime_rss._FEED_RELEASED, clear=True):
        yield
