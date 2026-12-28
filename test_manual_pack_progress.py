"""A release can name the first episode and still contain a full season."""
from unittest.mock import Mock

import pytest
import webui as w


PACK = dict(hash="abc", name="Spirit.Circle.S01E01-E07.1080p", progress=1, state="uploading")


def files():
    return [dict(name=f"Full/Spirit.Circle.S01E{i:02}.Cycle.mkv", progress=1)
            for i in range(1, 8)]


@pytest.mark.parametrize("warm", [True, False])
def test_numbered_pack(monkeypatch, warm):
    ledger = [dict(ep=i, sort=i, airdate="2026-12-27", watched=i == 1, name="")
              for i in range(1, 8)]
    monkeypatch.setattr(w, "_progress", {501: {"eps": ledger}} if warm else {})
    monkeypatch.setattr(w, "_start_progress_fill", Mock())
    monkeypatch.setattr(w, "_qb_read", lambda: ({}, [PACK], True, True))
    monkeypatch.setattr(w, "_torrent_files", lambda h: files())
    monkeypatch.setattr(w.core, "load_manual_imports", lambda: {"ABC": {"bgm_id": 501}})
    monkeypatch.setattr(w.core, "bgm_token", lambda _: "mock")
    monkeypatch.setattr(w, "bgm_watching_rich", lambda _: [{"bgm_id": 501}])
    p = w.api_progress()["shows"]["501"]
    assert p["downloaded"] == 7
    assert [e["ep"] for e in p["episodes"]] == list(range(1, 8))
    assert p["missing"] == 0
    if warm:
        assert p["ready"] == 6 and p["watched"] == 1
        assert p["episodes"][0]["state"] == "watched"
    else:
        assert p["cold"] and p["total"] is None and p["ready"] == 0


def test_partial_pack_uses_selected_video_files_only(monkeypatch):
    rows = files()[:3]
    rows[1].update(progress=.3)
    rows[2].update(priority=0)
    rows += [dict(name="Season 00/Show.S01E04.mkv", progress=1),
             dict(name="Show.S01E05.ass", progress=1),
             dict(name="Show.S01E02.mp4", progress=.1)]
    monkeypatch.setattr(w, "_torrent_files", lambda _: rows)
    have = w._manual_episodes([PACK], True)
    assert set(have) == {1, 2} and have[2]["progress"] == .3


def test_offline_pack_uses_disk_for_completed_files(tmp_path, monkeypatch):
    monkeypatch.setattr(w, "_torrent_files", Mock(side_effect=AssertionError))
    for row in files()[:2]:
        (tmp_path / row["name"].split("/")[-1]).touch()
    pack = dict(PACK, content_path=str(tmp_path))
    assert set(w._manual_episodes([pack], False)) == {1, 2}
    assert not w._manual_episodes([dict(pack, progress=.4)], False)


def test_unnumbered_movie_and_single_episode(monkeypatch):
    monkeypatch.setattr(w, "_torrent_files", lambda _: [])
    assert set(w._manual_episodes([dict(PACK, name="Movie")], True, 1)) == {1}
    assert set(w._manual_episodes([dict(PACK, name="Series.S01E04")], True)) == {4}
