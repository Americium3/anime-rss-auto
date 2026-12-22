#!/usr/bin/env python3
"""Tests: the cover route, and how the page and its scene are served.

Run:  python test_covers.py         (stdlib unittest, no network)

The route takes part of its address from the browser, so what it may ask for is
the thing to hold: a cover from bangumi's picture host and nothing else.
"""
from __future__ import annotations

import io
import mimetypes
import tempfile
import unittest
from email.message import Message
from pathlib import Path
from unittest import mock

from fastapi import HTTPException

import webui

GOOD = "26/92/467461_HFBlA.jpg"


class _Answer(io.BytesIO):
    def __init__(self, body: bytes, kind: str):
        super().__init__(body)
        self.headers = Message()
        self.headers["Content-Type"] = kind

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class CoverCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name) / "covers"
        patcher = mock.patch.object(webui, "COVER_DIR", self.dir)
        patcher.start()
        self.addCleanup(self._tmp.cleanup)
        self.addCleanup(patcher.stop)

    def test_fetches_once_then_serves_the_copy(self):
        with mock.patch("urllib.request.urlopen", return_value=_Answer(b"jpeg", "image/jpeg")) as get:
            first = webui.cover(400, GOOD)
            second = webui.cover(400, GOOD)
        self.assertEqual(get.call_count, 1)
        self.assertEqual(get.call_args[0][0].full_url, f"https://lain.bgm.tv/r/400/pic/cover/l/{GOOD}")
        self.assertEqual(Path(first.path).read_bytes(), b"jpeg")
        self.assertEqual(first.path, second.path)
        self.assertIn("max-age", first.headers["cache-control"])
        self.assertEqual([f.suffix for f in self.dir.iterdir()], [".jpg"], "a partial file was left behind")

    def test_refuses_anything_that_is_not_a_cover(self):
        bad = ["../../config.local.json", "26/92/../../x_1.jpg", "26/92/467461_HFBlA.jpg/..", "26/92/a.svg",
               "26/92/467461_a.jpg?x=1", "26/92/467461_a.jpg\n", "//evil.example/1_a.jpg", ""]
        with mock.patch("urllib.request.urlopen") as get:
            for path in bad:
                with self.subTest(path=path), self.assertRaises(HTTPException) as e:
                    webui.cover(400, path)
                self.assertEqual(e.exception.status_code, 404)
            with self.assertRaises(HTTPException):
                webui.cover(1200, GOOD)
        get.assert_not_called()

    def test_a_page_in_place_of_a_picture_is_not_kept(self):
        with mock.patch("urllib.request.urlopen", return_value=_Answer(b"<html>", "text/html")):
            with self.assertRaises(HTTPException) as e:
                webui.cover(800, GOOD)
        self.assertEqual(e.exception.status_code, 502)
        self.assertFalse(self.dir.exists())

    def test_old_copies_are_trimmed(self):
        self.dir.mkdir()
        with mock.patch.object(webui, "COVER_KEEP", 3):
            for i in range(6):
                with mock.patch("urllib.request.urlopen", return_value=_Answer(b"x", "image/jpeg")):
                    webui.cover(400, f"00/00/{i}_a.jpg")
        self.assertEqual(len(list(self.dir.iterdir())), 3)


class ShellCase(unittest.TestCase):
    def test_modules_are_served_as_javascript(self):
        self.assertEqual(mimetypes.guess_type("frame.js")[0], "text/javascript")

    def test_files_are_stamped_and_folders_are_not(self):
        html = webui.render_shell()
        self.assertRegex(html, r'import\("/static/station/frame\.js\?v=\d+"\)')
        self.assertRegex(html, r'url\("/static/station/art/ui/case\.webp\?v=\d+"\)')
        with tempfile.TemporaryDirectory() as d:
            page = Path(d) / "index.html"
            page.write_text('const base = "/static/station/art/";', encoding="utf-8")
            with mock.patch.object(webui, "_INDEX", page), mock.patch.dict(webui._shell_cache, {"stamp": None}):
                self.assertIn('"/static/station/art/"', webui.render_shell())

    def test_a_change_to_the_scene_is_a_new_build(self):
        with tempfile.TemporaryDirectory() as d:
            newer = Path(d) / "x.js"
            newer.write_text("")
            with mock.patch.object(webui, "_STATION", Path(d)), mock.patch.object(webui, "_mtime", lambda p: 9 if p == newer else 5):
                self.assertEqual(webui.build_stamp(), 9)


if __name__ == "__main__":
    unittest.main()
