"""Keep bgm's subject-type lookup off the network in every test.

one_shot_show asks bgm whether a subject is a 剧场版; a test that needs a
movie patches bgm_subject_platform itself.
"""
from unittest import mock

import pytest

import anime_rss


@pytest.fixture(autouse=True)
def _no_platform_lookup():
    with mock.patch.object(anime_rss, "bgm_subject_platform", return_value=""):
        yield
