#!/usr/bin/env python3
"""Tests: the panel stylesheet in static/index.html must parse as intended.

Run:  python test_static_css.py         (stdlib unittest, no browser)

A comment that closes early leaves its remaining prose as bare text, which the
browser folds into the next rule's selector list; one bad selector drops the
whole rule silently, so nothing in the page looks broken except the styling.
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

INDEX = Path(__file__).resolve().parent / "static" / "index.html"


def _css_without_comments() -> str:
    html = INDEX.read_text(encoding="utf-8")
    css = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", html, re.S))
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


class StylesheetCase(unittest.TestCase):
    def test_no_stray_comment_terminator(self):
        css = _css_without_comments()
        self.assertEqual(css.count("*/"), 0, "a comment closes early and leaves prose as CSS")

    def test_glass_rule_selector_is_clean(self):
        css = _css_without_comments()
        m = re.search(r"\}([^{}]*)\{[^{}]*-webkit-backdrop-filter:\s*blur\(var\(--glass-blur\)\)", css)
        self.assertIsNotNone(m)
        # The station goes out of focus by itself behind an open board; the scrim is frosted only where there is no station.
        self.assertEqual(m.group(1).strip(), ".plain.drawer-open .scrim")


class StationSignsCase(unittest.TestCase):
    def test_every_sign_on_the_pole_opens_a_panel_that_exists(self):
        """The search sign asked for "search", the panel is `find`: the page
        blurred and nothing came up (2026-12-21)."""
        html = INDEX.read_text(encoding="utf-8")
        js = (INDEX.parent / "station" / "signs.js").read_text(encoding="utf-8")
        panels = set(re.findall(r'"(\w+)"', re.search(r"const PANELS = \[(.*?)\]", html).group(1)))
        for p in panels:
            self.assertIn(f'id="{p}" data-open="0"', html)
        icons = re.findall(r"^    (\w+): \(x\) =>", js[js.index("const icons = {"):js.index("Object.keys(icons)")], re.M)
        sign, panel = re.search(r"arg: k === '(\w+)' \? '(\w+)' : k", js).groups()
        asked = [panel if k == sign else k for k in icons] + re.findall(r"\{ arg: '(\w+)' \}", js)
        self.assertEqual(sorted(asked), ["board", "desk", "find", "notices", "settings", "sort"])
        self.assertLessEqual(set(asked), panels)


class NameCase(unittest.TestCase):
    def test_the_app_goes_by_anime_autopilot_everywhere(self):
        """It was called Syzygy for five days; nothing of that is left (2026-12-26)."""
        html = INDEX.read_text(encoding="utf-8")
        self.assertIn("<title>Anime Autopilot</title>", html)
        man = json.loads((INDEX.parent / "brand" / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual((man["name"], man["short_name"]), ("Anime Autopilot", "Autopilot"))
        for page in (html, *(p.read_text(encoding="utf-8") for p in (INDEX.parent / "station").glob("*.js"))):
            self.assertNotRegex(page, r"(?i)syzygy")


if __name__ == "__main__":
    unittest.main()
