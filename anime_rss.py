#!/usr/bin/env python3
"""Seasonal bangumi.tv -> mikan -> qBittorrent RSS automation.

Workflow (two stages, review in between):

  1) plan : read your bangumi.tv "在看" anime list, resolve each show to a
            mikan bangumiId + preferred subtitle-group subgroupid, and write
            an editable plan.json. Shows that already have a qB rule (same
            mikan feed or same folder) are skipped.
  2) apply: read plan.json (after you eyeball / fix the English folder names)
            and create the RSS feed + auto-download rule in qBittorrent,
            matching your conventions:
              savePath = X:\\Bangumi\\<YYYY.MM>\\<English name>
              tags     = [<YYYY.MM>]   (no category)

Also: `list` just prints the 在看 list.

qBittorrent Web UI is assumed reachable and passwordless at `qb_url`
(config.local.json; default localhost:8080). This machine runs it on 8081:
Steam's built-in browser takes 127.0.0.1:8080 whenever qB lets go of it.
"""
from __future__ import annotations

import argparse
import base64
import html
import http.server
import queue
import json
import math
import os
import re
import sys
import threading
import time
import datetime
import traceback
import urllib.error
import urllib.parse
import urllib.request
from contextlib import suppress
from pathlib import Path

import llm_judge
import episode_maps as maps

try:  # Win11 Chinese locale -> force utf-8 stdout；行缓冲让 watch.log 即时落盘
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    sys.stderr.reconfigure(encoding="utf-8", line_buffering=True)
except Exception:
    pass

# --------------------------------------------------------------------------- #
# Config
# --------------------------------------------------------------------------- #
BGM_API = "https://api.bgm.tv"
MIKAN = "https://mikanani.me"
UA = "anime-rss-auto/0.1 (personal qbit rss helper)"

PLAN_PATH = Path(__file__).with_name("plan.json")
CONFIG_PATH = Path(__file__).with_name("config.local.json")
SEED_STATES_PATH = Path(__file__).with_name("seed_states.json")
# jf-played reconcile: Jellyfin item ids already accounted for on bgm, so the
# sweep that backstops the webhook only ever looks at what is genuinely new.
JF_PLAYED_SEEN_PATH = Path(__file__).with_name("jf_played_seen.json")
BGM_TOKEN_PATH = Path(__file__).with_name("bgm_token.json")
# premiere-watch: 想看列表开播检测的状态与面板提醒队列
NOTIFY_PATH = Path(__file__).with_name("premiere_notify.json")
PREMIERE_SEEN_PATH = Path(__file__).with_name("premiere_seen.json")
# 可选人工覆盖：bgm_id(str) -> "YYYY-MM-DD"（bgm 放送日期填错/缺失时才用；正常留空）
PREMIERE_TIMES_PATH = Path(__file__).with_name("premiere_times.json")
# 可选人工覆盖：bgm_id(str) -> mikan bangumiId（bgm 译名与 mikan 可搜索名都对不上、
# 别名搜索也救不回时的确定性兜底；正常留空，见 resolve_show）
MIKAN_OVERRIDES_PATH = Path(__file__).with_name("mikan_overrides.json")
# 面板「未匹配 mikan」横幅的状态镜像：每轮 sync 覆盖写当前所有 UNRESOLVED 的番
UNRESOLVED_PATH = Path(__file__).with_name("unresolved.json")
# 面板手动解析的一次性导入台账：infohash -> {bgm_id, name, season, …}。这类种子没有
# qB 规则可反查，mark-watched/jfhook 靠这本台账把种子认领回 bgm subject。
MANUAL_IMPORTS_PATH = Path(__file__).with_name("manual_imports.json")
# Which bgm subject each auto-created rule was made for: savePath(lower, "/") ->
# bgm_id. The mikan page of a borrowed entry names a different subject (the
# prequel whose entry a sequel is riding on), so the page alone cannot say whose
# torrents these are. See rule_owner().
RULE_OWNERS_PATH = Path(__file__).with_name("rule_owners.json")
# 性能缓存（都可安全删除，下轮自动重建）：
#   * episode_span_cache.json —— 与 webui.py 共用同一份逐集放送日程缓存（同目录同格式）。
#   * mikan_resolve_cache.json —— bgm_id -> mikan 解析结果，避免每轮重搜（见 SyncContext）。
#   * heal_pending.json —— jellyfin 空系列自愈的「本轮有镜像变动」触发旗标。
SPAN_CACHE_PATH = Path(__file__).with_name("episode_span_cache.json")
MIKAN_RESOLVE_CACHE_PATH = Path(__file__).with_name("mikan_resolve_cache.json")
SEASON_CACHE_PATH = Path(__file__).with_name("subject_season_cache.json")
HEAL_PENDING_PATH = Path(__file__).with_name("heal_pending.json")
# 自动化事件流水（每集落库、每次新番订阅…）。与 premiere_notify.json 的区别见
# 「事件日志」一节。外部消费者（Atrium 消息中心）跨进程读它，故写入必须原子。
EVENTS_PATH = Path(__file__).with_name("events.json")
BGM_AUTHORIZE = "https://bgm.tv/oauth/authorize"
BGM_OAUTH_TOKEN = "https://bgm.tv/oauth/access_token"
ILLEGAL_WIN = re.compile(r'[<>:"/\\|?*]')


def load_config() -> dict:
    if CONFIG_PATH.exists():
        # utf-8-sig: Notepad's "UTF-8 with BOM" must load, not fail.
        try:
            return json.loads(CONFIG_PATH.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError) as e:
            # The defaults are destructive (drop_deletes_files=True etc.), so a
            # file the user wrote but we can't read must stop us, never be ignored.
            raise SystemExit(f"cannot load config {CONFIG_PATH}: {e}") from e
    return {}


CONFIG = load_config()
# Local-model second opinion (llm_judge.py); config key "llm" overrides DEFAULTS.
LLM = llm_judge.settings(CONFIG)

# qBittorrent Web UI (assumed passwordless via host whitelist).
QB = str(CONFIG.get("qb_url", "http://localhost:8080")).rstrip("/")

# Root folder qB downloads into: <bangumi_library>\<YYYY.MM>\<show>\
BANGUMI_LIBRARY = str(CONFIG.get("bangumi_library", r"X:\Bangumi"))

# Preferred subtitle groups, highest priority first, as
# [mikan subgroupid, display name, default mustContain filter].
# Override with config "group_priority": [[583, "ANi", ""], ...].
GROUP_PRIORITY = [tuple(g) for g in CONFIG.get("group_priority", [
    (583,  "ANi",        ""),
    (370,  "LoliHouse",  "LoliHouse"),
    (615,  "桜都/Sakurato", ""),
    (1231, "北宇治",      ""),
    (203,  "Skymoon/天月", ""),
])]
PRIORITY_IDS = [g[0] for g in GROUP_PRIORITY]
GROUP_NAME = {g[0]: g[1] for g in GROUP_PRIORITY}
GROUP_FILTER = {g[0]: g[2] for g in GROUP_PRIORITY}

# --- 同组同集多版本取舍：黑名单进规则、优先级进下载后清理 ------------------- #
# 有些字幕组一集会并行放出多个版本，区别在文件名的标签上，两类常见维度：
#   * 来源（source）：如 Baha / CR / ABEMA，「... - 01 (Baha 1920x1080 ...)」
#   * 语言（language）：如 简日双语 / 繁日双语，「...[01][1080p][简日双语]」
# 诉求：(1) 某些源永不下载（如 ABEMA 无翻译、B-Global 机翻）；(2) 同一集若同时
# 有多个版本，只保留最优先的一个（源：Baha＞CR；语言：简＞繁）。
# qB 的 RSS 规则字段能表达 (1)——把黑名单塞进 mustNotContain，feed 层直接拒；
# 但表达不了 (2)——规则逐条匹配、彼此不知情，没有「版本排序」概念。所以：
#   * SOURCE_BLACKLIST -> 每条规则的 mustNotContain（永不下载）。
#   * SOURCE_PRIORITY / LANG_PRIORITY -> 下载后 prefer_variant_dedup() 同集去重。
# 取舍按维度顺序（先源、后语言）做字典序比较：源相同再比语言。各列表按需在
# config 覆盖；源标签按整词边界匹配（防 "CR" 命中别的词）。
SOURCE_BLACKLIST = [str(s) for s in CONFIG.get(
    "source_blacklist", ["ABEMA", "B-Global", "BGlobal"])]
SOURCE_PRIORITY = [str(s) for s in CONFIG.get("source_priority", ["Baha", "CR"])]
# 语言维度：每档是一组同义标记（简体档在前、繁体档在后），种子的语言序号 = 命中
# 的第一档下标。CJK 标记（简/繁/简日…）子串匹配；拉丁缩写（CHS/SC/GB/CHT/TC/
# BIG5）允许粘在 jp/cn 语言前缀后（故 JPSC->SC、JPTC->TC 也能认），但绝不匹配词
# 中间（故 "disc"/"watch" 不误伤）。config 传扁平旧格式 ["简","繁"] 也自动兼容。
_LANG_DEFAULT = [
    ["简", "简体", "简中", "简日", "CHS", "SC", "GB"],
    ["繁", "繁体", "繁中", "繁日", "CHT", "TC", "BIG5"],
]
LANG_PRIORITY = [
    ([g] if isinstance(g, str) else [str(m) for m in g])
    for g in CONFIG.get("lang_priority", _LANG_DEFAULT)]

# --- 防误抓：兜底组要求中文字幕标记（feed 层）+ 生肉硬删（下载后）------------- #
# 兜底组（不在 GROUP_PRIORITY、无自定义 mustContain）原本过滤词为空 = feed 里啥都
# 收，会把 mikan 上交叉发布的 Netflix 生肉（如「Sparks of Tomorrow」= 某番英文译名
# 的双语无中文字幕版）一并抓下。两道防线：
#   * A（feed 层）：这类组的 mustContain 设为 CJK_SUB_REQUIRED——要求标题含任一中文
#     字幕标记。qB 非正则里单个词内的 `|` = 或、词之间的空格 = 且，故这里必须是「无
#     空格的单个 `|` 串」才表达「含其一即可」；带空格会污染整条过滤词语义，切忌。
#     其中 `CR`（Crunchyroll）与 `Baha`（巴哈姆特动画疯）虽只标平台名、标题不写语言，
#     但都带官方中文字幕（CR 内封简繁双轨、Baha 内嵌繁中），故一并放行——否则「只有
#     搬运组、按平台命名」的番会被整条 feed 误挡（Baha 版曾因此被误拒，SOURCE_PRIORITY
#     的 Baha＞CR 在下载后取舍层根本无从生效）。同为流媒体却无中文翻译的 ABEMA/B-Global
#     已在 SOURCE_BLACKLIST 走 mustNotContain 拦截，不受此白名单影响。白名单只允许在
#     尾部追加新词——reconcile_rule_cjk_whitelist 靠前缀识别存量规则里的旧版串。
#   * B（下载后）：HARD_REJECT_TAGS 命中的种子无条件删（含文件），不参与版本排序、
#     不受「唯一版本」保护，补住 A 漏网的（如未加 A 的老规则）。多词子串在 Python 里
#     匹配没有 qB 那种空格歧义，故可放心用带空格/点的平台标记。
CJK_SUB_REQUIRED = str(CONFIG.get(
    "cjk_sub_required",
    "简|繁|简日|繁日|简中|繁中|简繁|CHS|CHT|SC|TC|GB|BIG5|中文|CR|Baha"))
# 归一化（点/空格/下划线并成单空格）后子串匹配，故 "NF.WEB-DL" 与 "NF WEB-DL" 同拒。
HARD_REJECT_TAGS = [str(t).lower() for t in CONFIG.get("hard_reject_tags", [
    "nf web-dl", "amzn web-dl", "dsnp web-dl", "atvp web-dl", "hulu web-dl",
    "max web-dl", "dsnp", "atvp",
])]
# Both defenses stand down for a show subscribed to mikan's raw bucket. mikan
# files every untagged upload under one global subgroup, id 202, and calls it
# 「生肉/不明字幕」; a rule pointed at it is a standing request for precisely the
# releases A and B exist to throw away. Unguarded, the pipeline downloads the
# asked-for episode and deletes it again every pass, forever, saying only
# "hard-reject: 删生肉" into a log nobody reads — 攻壳机动队 THE GHOST IN THE SHELL
# ran that loop for seven weeks and never held an episode of the group it was
# subscribed to. The subscribed subgroup is the user's word and outranks both.
RAW_SUBGROUP_IDS = {int(g) for g in CONFIG.get("raw_subgroup_ids", [202])}

# Shows from a cour BEFORE this one are left entirely to manual handling: the
# script never adds, removes, unsubscribes, or deletes files for them. The
# cutoff is a cour string "YYYY.MM" and comparison is lexicographic (months are
# zero-padded, so "2026.01" < "2026.04" < "2026.10" and "2025.10" < "2026.01").
SKIP_BEFORE_SEASON = str(CONFIG.get("skip_before_season", "2026.04"))

# 抛弃 (bgm type 5) tears the show off the disk too: torrents, files and mirror
# links go with the rule; the mikan subscription stays. 看过 still keeps files.
# Old cours stay hands-off either way (the season gate in reconcile_removed).
DROP_DELETES_FILES = bool(CONFIG.get("drop_deletes_files", True))

# Per-show override to the cutoff above: bgm_ids listed here are pinned as
# "current" no matter how old their air date is. A long-running show from an old
# cour (e.g. a weekly short that keeps airing) is then auto-managed exactly like
# a current show everywhere — the pipeline downloads/keeps/purges/marks it, and
# the webui treats it as current (never hidden by the season-only filter).
PIN_CURRENT_BGM_IDS = {int(x) for x in CONFIG.get("pin_current_bgm_ids", [])}

# Cross-cour (multi-season) shows: a 半年番/年番 keeps airing into later cours,
# so once its start cour drops behind SKIP_BEFORE_SEASON it must NOT be frozen as
# a manual old show while it is still broadcasting. We classify it from the actual
# broadcast schedule (first->last episode airdate span in weeks), which is the
# authoritative definition — episode count alone is unreliable (a single cour can
# run 14-15 eps, a 泡面番 packs 52 short weekly eps into a year). Thresholds are in
# weeks and deliberately generous: >= YEAR weeks is 年番, else >= HALF is 半年番.
CROSS_SEASON_HALF_MIN_WEEKS = float(CONFIG.get("cross_season_half_min_weeks", 20))
CROSS_SEASON_YEAR_MIN_WEEKS = float(CONFIG.get("cross_season_year_min_weeks", 40))

# Calendar month -> the cour (season) month it belongs to.
_COUR_MONTH = {1: 1, 2: 1, 3: 1, 4: 4, 5: 4, 6: 4,
               7: 7, 8: 7, 9: 7, 10: 10, 11: 10, 12: 10}

# ...except at the very end of a cour. A show premiering in the last days of
# March/June/September/December is a spring/summer/autumn/winter show that got a
# 先行 head start, not a show of the cour it technically falls in: it airs one or
# two episodes in the old cour and the whole rest of its run in the next one
# (JOJO SBR 2nd&3rd: premiere 2026-09-25, finale 2026-12-04 — an autumn show by
# every listing, one episode of which lands in September). So a premiere within
# COUR_ROLLOVER_DAYS of the next cour's first day is counted as the next cour.
# Days-to-next-cour, not a day-of-month cutoff, so the window is the same length
# in a 30- and a 31-day month. 0 disables the rule (pure calendar quarters).
COUR_ROLLOVER_DAYS = int(CONFIG.get("cour_rollover_days", 14))

# --- 首选组宽限期（ANi 保险丝）------------------------------------------- #
# 一部新番在 mikan 上首次解析成功时，如果首选组（GROUP_PRIORITY[0]，即 ANi）
# 还没出现在可用字幕组里，先不锁定规则，等 ani_grace_hours 小时；期间 ANi
# 出现 -> 立刻锁 ANi；到点还没来 -> 按原优先级锁次选组。经验依据：ANi 更新
# 及时，开播几小时内不见就大概率不做这番了。宽限期内漏掉的剧集不会丢——
# mikan 的 per-subgroup RSS 是全量的，规则一建 qB 会把旧条目补抓回来。
# ani_grace_hours <= 0 关闭此机制（回到旧行为：首轮见谁锁谁）。
PREFERRED_GID = PRIORITY_IDS[0]
GRACE_HOURS = float(CONFIG.get("ani_grace_hours", 3))
GRACE_PATH = Path(__file__).with_name("group_grace.json")

# 性能缓存的有效期/触发阈值（见 SyncContext / run_sync_once）：
#   * RESOLVE_TTL —— 已解析的 bgm_id->mikan_id 缓存多久后重搜（有 qB 规则的番永不重搜）。
#   * HEAL_BACKSTOP_PASSES —— jellyfin 空系列自愈的兜底周期（无镜像变动时每 N 轮扫一次）。
#     宽限期/override 的番不吃 TTL，每轮强制刷字幕组名册（防漏掉迟到的高优先组）。
RESOLVE_TTL = int(CONFIG.get("resolve_ttl_seconds", 86400))
# 未解析（UNRESOLVED）的番在此时长内不重搜。想看列表里的剧场版/特别篇 mikan 永不收录，
# 否则每轮都白搜一遍。代价：番真正被 mikan 收录后，横幅/开播自动追最多滞后这么久才反应
# （默认 30 分钟；调 0 关闭负缓存 = 每轮实时重搜）。映射只是名字猜中、或页面上还没有
# 字幕组的番，也按这个时长重查，不吃 RESOLVE_TTL 的一天。
NEGATIVE_TTL = int(CONFIG.get("resolve_negative_ttl_seconds", 1800))
HEAL_BACKSTOP_PASSES = int(CONFIG.get("heal_backstop_passes", 12))


def load_grace() -> dict[str, float]:
    """bgm_id(str) -> first-seen-on-mikan unix timestamp, for shows in grace."""
    if GRACE_PATH.exists():
        try:
            return json.loads(GRACE_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            return {}
    return {}


def save_grace(d: dict[str, float]) -> None:
    GRACE_PATH.write_text(json.dumps(d, indent=0), encoding="utf-8")

# --- Jellyfin 硬链接镜像：让新下载的番自动进 Jellyfin 库 -------------------- #
# qB 把剧集下到 X:\Bangumi\<cour>\<show>\；Jellyfin 库看的是 X:\BangumiJF 的
# 硬链接季度镜像（剧名\Season 01\）。每轮 sync 末尾增量建链：只新建、从不删除，
# 不碰原文件/做种。镜像是无害操作（只 os.link），故用独立的
# MIRROR_SKIP_BEFORE_SEASON（默认 "" = 镜像所有季度，含旧番），与破坏性的
# SKIP_BEFORE_SEASON(2026.04) 解耦——旧番照样自动镜像进 Jellyfin，但 RSS
# 删规则/删文件等破坏性逻辑仍只对 SKIP_BEFORE_SEASON 之后的番生效。
JELLYFIN_MIRROR  = str(CONFIG.get("jellyfin_mirror", r"X:\BangumiJF"))
MIRROR_SKIP_BEFORE_SEASON = str(CONFIG.get("mirror_skip_before_season", ""))
# 127.0.0.1, not localhost: on Windows the name resolves to ::1 first, and a
# Jellyfin bound only to IPv4 lets that connection sit until it times out — a
# flat ~2s tax on *every* call (measured 2.05s vs 0.016s), which is most of what
# the Jellyfin passes below ever cost. Set jellyfin_url explicitly for a remote
# server; a host that answers on IPv6 is unaffected either way.
JELLYFIN_URL     = str(CONFIG.get("jellyfin_url", "http://127.0.0.1:8096")).rstrip("/")
JELLYFIN_API_KEY = str(CONFIG.get("jellyfin_api_key", ""))  # secret: config only
MIRROR_VIDEO_EXT = (".mkv", ".mp4")
# Sidecar subtitles ride along with their video. Before 2026-10-19 only videos
# were linked, so a release that ships its Chinese track as "<video>.sc.ass"
# (Erai-raws Tempal) played fine in VLC from X:\Bangumi but had no Chinese in
# Jellyfin at all.
MIRROR_SUB_EXT = (".ass", ".ssa", ".srt", ".vtt")
# Fansub language tags Jellyfin cannot read. "sc" is ISO 639-1 for Sardinian, so
# even a linked "<video>.sc.ass" would show up as Sardinian and never match a
# Chinese subtitle preference. Each tag becomes "<title>.chi": Jellyfin takes the
# unknown segment as the track title and "chi" as the language.
_SUB_LANG_ALIASES = {
    **dict.fromkeys(("sc", "chs", "gb", "zhs", "hans", "zh-hans", "zh-cn", "zh_cn",
                     "zh-sg"), "简体中文"),
    **dict.fromkeys(("tc", "cht", "big5", "zht", "hant", "zh-hant", "zh-tw", "zh_tw",
                     "zh-hk"), "繁體中文"),
    **dict.fromkeys(("jpsc", "scjp", "sc_jp", "jp_sc", "chs_jp", "chs_jpn", "jpn_chs",
                     "chs&jpn", "jpn&chs"), "简日双语"),
    **dict.fromkeys(("jptc", "tcjp", "tc_jp", "jp_tc", "cht_jp", "cht_jpn", "jpn_cht",
                     "cht&jpn", "jpn&cht"), "繁日双语"),
}
# Folders (at any depth under the show) whose videos are extras for Season 00.
# Compared case-insensitively: DBD-Raws ships "menu" and "PV", and until
# 2026-10-19 an exact-case check sent both into Season 01, where Jellyfin listed
# the disc menus and trailers as episodes.
# "Extra" and "Menus" (H-Enc's Re:Zero 2, Nekomoe's Fairy gone) are the same
# folders spelled differently.
MIRROR_SPECIAL_DIRS = {"SPs", "Specials", "SP", "Extras", "Extra", "Scans", "CDs", "Menu",
                       "Menus", "PV", "CM", "NCOP", "NCED", "特典映像"}
# Jellyfin's filename parser reads the "10" of "HEVC-10bit" as the episode number
# and ignores the real one in "[01]", so every Sakurato, Nekomoe and DBD-Raws
# release showed up as episode 10 (2026-10-19: over 100 items across 9 shows).
_BIT_DEPTH_RE = re.compile(r"\d+\s*-?\s*bit", re.I)
# Two more layouts Jellyfin cannot number. It finds nothing in "第08話" or in
# "<title> 01【完全无修版】" (Dark Summoner, Re:Zero, Panty & Stocking came out
# unnumbered and unseasoned), and when the title carries a number of its own it
# takes that one: "2nd Season - 40" read as 2, "17-26 - 01" as 26.
_CJK_EP_RE = re.compile(r"第\s*\d{1,3}\s*[集话話]|\s\d{1,3}(?:v\d+)?\s*【")
_DASH_EP_RE = re.compile(r"^(.*?)[-–]\s*\d{1,3}(?:v\d+)?\s*(?:\[|\(|$)")
# Marks the episode NFOs the mirror writes, so pruning never touches one it did
# not write (a hand-made file, or one a Jellyfin metadata saver put there).
_MIRROR_NFO_MARK = "<!-- anime-rss-auto mirror: episode number pinned -->"
_COUR_DIR_RE = re.compile(r"^\d{4}\.\d{2}$")
# Filenames reject_hard_variants deleted this pass. qB unlinks asynchronously, so
# a file it was just told to delete can still be on disk when mirror_sync_pass
# runs later in the same pass — and the mirror only ever adds links. On
# 2026-08-25 eight raws were deleted and three of them were hardlinked out from
# under the delete in the same breath (the other five logged WinError 2/5 as they
# vanished mid-link). The source folder then went empty, which is exactly the
# state mirror_prune_orphan_files refuses to act on, so the three copies became
# permanent and Jellyfin showed episodes 1, 3 and 7 twice.
_HARD_REJECTED_NAMES: set[str] = set()

# --- Intro Skipper: analyse newly landed episodes --------------------------- #
# A third, independent cour cutoff, deliberately not reusing either of the two
# above: SKIP_BEFORE_SEASON is the destructive red line (drop rules, delete
# files, stop seeding) and MIRROR_SKIP_BEFORE_SEASON decides what gets
# hardlinked at all, while this one only decides how much of the library Intro
# Skipper spends CPU fingerprinting. Folding them together would tie "never
# delete my old shows" to "never analyse my old shows", which are unrelated.
ANALYZE_SKIP_BEFORE_SEASON = str(CONFIG.get("analyze_skip_before_season", "2026.07"))
INTRO_SKIP_ENABLED = bool(CONFIG.get("intro_skip_analyze_enabled", True))
INTRO_SKIP_PLUGIN_ID = str(CONFIG.get(
    "intro_skip_plugin_id", "c83d86bba1e04c35a113e2101cf4ee6b"))
# Minimum gap between two analysis triggers. The watcher wakes every 5 minutes
# and a busy evening lands episodes for several shows in a row, each of which
# would otherwise kick the task again while it is still chewing the last batch.
INTRO_SKIP_MIN_GAP = int(CONFIG.get("intro_skip_min_gap_minutes", 30)) * 60
# How long to wait for the library scan to finish before giving up for this round.
INTRO_SKIP_REFRESH_WAIT = int(CONFIG.get("intro_skip_refresh_wait_seconds", 600))
# How long the library scan gets to come up Running before we take "Idle" at
# face value (measured at ~2s on the reference setup; a scan with nothing to do
# can finish between our POST and our first poll).
INTRO_SKIP_START_GRACE = 30
INTRO_SKIP_STATE_PATH = Path(__file__).with_name("intro_skip_state.json")
# Scheduled tasks are matched on Key, never on Name: Name is localized by the
# server, so on a Chinese Jellyfin it is neither stable nor safely printable.
INTRO_SKIP_TASK_KEY = "IntroSkipperDetectSegmentsTask"
JF_REFRESH_TASK_KEY = "RefreshLibrary"


def year_of(date_str: str) -> int | None:
    m = re.match(r"\s*(\d{4})", date_str or "")
    return int(m.group(1)) if m else None


def _next_cour_start(year: int, month: int) -> datetime.date:
    """First day of the cour AFTER the one calendar month `month` belongs to."""
    m = _COUR_MONTH[month] + 3
    return datetime.date(year + 1, 1, 1) if m > 12 else datetime.date(year, m, 1)


def cour_of_date(d: datetime.date) -> str:
    """Cour string 'YYYY.MM' for a date, with the end-of-cour rollover applied
    (see COUR_ROLLOVER_DAYS): a premiere in the last days of a cour belongs to
    the next one."""
    nxt = _next_cour_start(d.year, d.month)
    if COUR_ROLLOVER_DAYS > 0 and (nxt - d).days <= COUR_ROLLOVER_DAYS:
        return f"{nxt.year}.{nxt.month:02d}"
    return f"{d.year}.{_COUR_MONTH[d.month]:02d}"


def _parse_air_date(date_str: str) -> tuple[int, int, int | None] | None:
    """(year, month, day|None) from a bgm date, or None if there isn't one."""
    m = re.match(r"\s*(\d{4})\D+(\d{1,2})(?:\D+(\d{1,2}))?", date_str or "")
    if not m:
        return None
    year, month = int(m.group(1)), int(m.group(2))
    if month not in _COUR_MONTH:
        return None
    return year, month, int(m.group(3)) if m.group(3) else None


def season_of(date_str: str) -> str | None:
    """Map an air date ('YYYY-MM-DD') to the cour the show is listed under —
    'YYYY.MM', with the end-of-cour rollover applied. This is the cour the user
    sees (badge, timetable) and the one a NEW subscription is filed under (save
    path + tag).

    A month-only date ('2026-09') has no day to test, so it keeps the plain
    calendar-quarter mapping.
    """
    p = _parse_air_date(date_str)
    if p is None:
        return None
    year, month, day = p
    if day is None:
        return f"{year}.{_COUR_MONTH[month]:02d}"
    try:
        d = datetime.date(year, month, day)
    except ValueError:
        return f"{year}.{_COUR_MONTH[month]:02d}"
    return cour_of_date(d)


def calendar_season_of(date_str: str) -> str | None:
    """The plain calendar-quarter cour, with NO rollover — the cour side of every
    SKIP_BEFORE_SEASON comparison.

    The hands-off cutoff is a promise about which shows this tool may delete files
    for, and that promise must not move because the display rule changed: a
    2026-03-19 premiere reads as 2026.04 on the panel, but if the cutoff saw that
    too, a show that has been hands-off since the day it was downloaded would
    suddenly become eligible for teardown. The rollover only ever moves a cour
    FORWARD, so using the calendar cour here keeps the protected set exactly as it
    was — and equally keeps a still-airing old-cour long-runner exempt (its cour
    must stay below the cutoff for cour_still_airing to even look it up).
    """
    p = _parse_air_date(date_str)
    if p is None:
        return None
    return f"{p[0]}.{_COUR_MONTH[p[1]]:02d}"


def _broadcast_weeks(first: str | None, last: str | None) -> float | None:
    """Calendar weeks from the first to the last episode airdate ('YYYY-MM-DD')."""
    try:
        a = datetime.date.fromisoformat(first)
        b = datetime.date.fromisoformat(last)
    except (TypeError, ValueError):
        return None
    return (b - a).days / 7.0


def cour_kind(first: str | None, last: str | None) -> str | None:
    """Badge class from the broadcast span: 'year' | 'half' | None (single cour).
    Weeks, not episode count, are authoritative — a 2-cour show runs ~26 weeks and
    a 年番 ~52, regardless of how many (or how short) its episodes are."""
    weeks = _broadcast_weeks(first, last)
    if weeks is None or weeks < CROSS_SEASON_HALF_MIN_WEEKS:
        return None
    return "year" if weeks >= CROSS_SEASON_YEAR_MIN_WEEKS else "half"


def still_broadcasting(last: str | None, today: datetime.date | None = None) -> bool:
    """True while the show has not finished airing — its final scheduled episode
    airdate is today or later. bgm lists future episode airdates up front, so this
    is an authoritative 'still updating' signal for a cross-cour show."""
    try:
        end = datetime.date.fromisoformat(last)
    except (TypeError, ValueError):
        return False
    return end >= (today or datetime.date.today())


def cour_still_airing(bgm_id: int, cour: str | None, span_cache: dict[int, dict]) -> bool:
    """Whether an OLD-cour show is still broadcasting (so it should keep being
    auto-managed). Only old-cour shows pay the episode-schedule fetch — current
    ones are already 'current' and short-circuit before any network call."""
    if not cour or cour >= SKIP_BEFORE_SEASON:
        return False
    return still_broadcasting(bgm_episode_span(bgm_id, span_cache)["last"])


def is_manual_old_show(date_str: str, bgm_id: int | None = None,
                       still_airing: bool = False) -> bool:
    """True for shows from a cour before SKIP_BEFORE_SEASON -> user's by hand.

    Unknown/unparseable dates are treated as NOT old (current) so brand-new shows
    whose bgm date is still missing are not accidentally ignored. A bgm_id in
    PIN_CURRENT_BGM_IDS is force-treated as current regardless of its date, and a
    cross-cour show still broadcasting (still_airing, from its episode schedule)
    stays current too — so a 半年番/年番 keeps being auto-managed until it ends.
    """
    if bgm_id is not None and int(bgm_id) in PIN_CURRENT_BGM_IDS:
        return False
    if still_airing:
        return False
    s = calendar_season_of(date_str)   # cutoff never sees the rollover
    return s is not None and s < SKIP_BEFORE_SEASON


def _old_cour_exempt(cour: str, bgm_id: int | None,
                     span_cache: dict[int, dict]) -> bool:
    """An old-cour (< SKIP_BEFORE_SEASON) show that should STILL be auto-managed
    rather than frozen as manual: either pinned as current, or a 半年番/年番 whose
    bgm schedule shows it is still broadcasting. Mirrors the exemption the active
    passes (rule-add / mark-watched / jfhook / premiere) already apply, so the
    destructive cleanup passes treat an in-flight long-runner exactly like a
    current-cour show. bgm_id None (unresolved) -> not exempt (stay hands-off)."""
    if bgm_id is not None and int(bgm_id) in PIN_CURRENT_BGM_IDS:
        return True
    return cour_still_airing(bgm_id, cour, span_cache)


# --------------------------------------------------------------------------- #
# HTTP
# --------------------------------------------------------------------------- #
class HttpError(RuntimeError):
    """A failed GET, carrying the status code when the server actually sent one.

    Subclasses RuntimeError so every existing `except Exception` / `except
    RuntimeError` caller is unaffected. `code` is None when nothing answered at all
    (DNS, refused connection, read timeout, unparseable body) — the case callers must
    never write down as a fact. See `_bgm_said_no`.
    """

    def __init__(self, msg: str, code: int | None = None):
        super().__init__(msg)
        self.code = code


# 4xx is the server's considered answer and won't change if we ask again — except
# these two, which explicitly mean "ask again later".
_RETRYABLE_4XX = {408, 429}


def http_get(url: str, *, retries: int = 3, timeout: int = 15) -> bytes:
    last: Exception | None = None
    code: int | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            last, code = e, e.code
            if 400 <= e.code < 500 and e.code not in _RETRYABLE_4XX:
                break  # a definitive "no" — retrying just burns 3.6s of sleep
        except Exception as e:  # noqa: BLE001 — network layer, no status to report
            last, code = e, None
        if attempt < retries - 1:
            time.sleep(1.2 * (attempt + 1))
    raise HttpError(f"GET failed: {url}\n  {last}", code)


# Returned by the bgm helpers when bgm never answered (outage, timeout, rate limit),
# as opposed to None/empty, which is bgm answering "there is no such thing". Callers
# may cache an answer as a fact; they must never cache a _NO_ANSWER as one, and the
# passes that gate destructive work must skip the show entirely when they see it.
_NO_ANSWER = object()


def _bgm_said_no(ex: Exception) -> bool:
    """True when bgm answered and its answer was "no such thing".

    404 is the only status that says anything about the subject: bgm returns it for a
    subject that doesn't exist and for a collection entry the user doesn't have. Every
    other failure — 5xx, 429, a timeout, a connection reset — is bgm declining to
    speak, and a caller that records it as data is inventing the answer.
    """
    return isinstance(ex, HttpError) and ex.code == 404


def qb_post(path: str, data: dict) -> str:
    body = urllib.parse.urlencode(data).encode()
    req = urllib.request.Request(
        f"{QB}{path}", data=body, headers={"User-Agent": UA}
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.read().decode("utf-8", "replace")


def qb_ensure_rss_folder(item_path: str) -> None:
    """Create the parent folder chain for an RSS item path.

    qB 5.x addFeed does NOT auto-create parent folders — it 409s with
    "父文件夹不存在" if the season folder is missing. RSS paths nest by
    backslash, so create each ancestor level, tolerating "already exists".
    """
    parts = item_path.split("\\")[:-1]  # drop the feed leaf; keep folders
    for i in range(len(parts)):
        folder = "\\".join(parts[: i + 1])
        try:
            qb_post("/api/v2/rss/addFolder", {"path": folder})
        except Exception:  # noqa: BLE001 — already-exists is the expected/benign case
            pass


def qb_add_magnet(magnet: str, save_path: str, season: str) -> None:
    """Add one magnet to qB under the library conventions the RSS rules use.

    POST /api/v2/torrents/add wants multipart/form-data (qb_post's urlencoded
    body is not accepted for this endpoint on all qB builds). Fields mirror
    make_rule_def's torrentParams: same save_path, tags=[season], no category,
    auto-TMM off, not paused. qB answers 200 "Ok." on success and 200 "Fails."
    on a rejected/duplicate add — the body, not the status, is the verdict.
    """
    fields = {
        "urls": magnet,
        "savepath": save_path,
        "tags": season,
        "category": "",
        "autoTMM": "false",
    }
    boundary = f"----anime-rss-{int(time.time() * 1000)}"
    parts = []
    for k, v in fields.items():
        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n"
        )
    body = ("".join(parts) + f"--{boundary}--\r\n").encode("utf-8")
    req = urllib.request.Request(
        f"{QB}/api/v2/torrents/add",
        data=body,
        headers={
            "User-Agent": UA,
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        text = r.read().decode("utf-8", "replace").strip()
    if text and text.lower() != "ok.":
        raise RuntimeError(f"qB torrents/add rejected the magnet: {text!r}")


def qb_get_json(path: str):
    return json.loads(http_get(f"{QB}{path}").decode("utf-8", "replace"))


# qB keeps at most this many articles per feed and silently drops anything that
# would sort past the limit. Its default is 50, and a feed of one long show
# (52 weekly episodes) hits it exactly: episodes 51 and 52 aired but the rule
# never saw them, and the log only said "0 new articles" every five minutes.
RSS_MIN_ARTICLES_PER_FEED = 500


def qb_ensure_rss_capacity() -> None:
    """Raise qB's per-feed article limit when it is below RSS_MIN_ARTICLES_PER_FEED.

    Only ever raises it: a larger value the user set by hand is left alone.
    """
    cur = qb_get_json("/api/v2/app/preferences").get("rss_max_articles_per_feed")
    if isinstance(cur, int) and cur >= RSS_MIN_ARTICLES_PER_FEED:
        return
    qb_post("/api/v2/app/setPreferences",
            {"json": json.dumps({"rss_max_articles_per_feed": RSS_MIN_ARTICLES_PER_FEED})})
    print(f"# qB RSS article limit {cur} -> {RSS_MIN_ARTICLES_PER_FEED}"
          " (a feed past the limit drops its newest episodes)")


_config_mtime = CONFIG_PATH.stat().st_mtime if CONFIG_PATH.exists() else 0.0


def config_mikan_cookie() -> str | None:
    """mikan_cookie as config.local.json has it NOW.

    watch and webui run for days, and the cookie is the one setting the owner
    replaces while they run (it expires). CONFIG is read once at import, so a
    pasted-in cookie stayed invisible to them and watch kept re-raising the
    sign-in banner with the dead one. Re-read just this key when the file changes.
    """
    global _config_mtime
    try:
        mt = CONFIG_PATH.stat().st_mtime
    except OSError:
        return CONFIG.get("mikan_cookie")
    if mt != _config_mtime:
        try:
            CONFIG["mikan_cookie"] = json.loads(
                CONFIG_PATH.read_text(encoding="utf-8-sig")).get("mikan_cookie")
            _config_mtime = mt
        except (OSError, ValueError):
            pass   # half-saved file: keep the last good value, retry next call
    return CONFIG.get("mikan_cookie")


def mikan_cookie(args) -> str | None:
    return getattr(args, "mikan_cookie", None) or config_mikan_cookie()


def _bgm_oauth_creds() -> tuple[str | None, str | None, str]:
    return (
        CONFIG.get("bgm_client_id"),
        CONFIG.get("bgm_client_secret"),
        CONFIG.get("bgm_redirect_uri", "http://localhost"),
    )


def _bgm_oauth_post(data: dict) -> dict:
    body = urllib.parse.urlencode(data).encode()
    req = urllib.request.Request(
        BGM_OAUTH_TOKEN,
        data=body,
        headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"},
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def _save_bgm_oauth_token(tok: dict) -> None:
    exp = tok.get("expires_in")
    data = {
        "access_token": tok["access_token"],
        "refresh_token": tok.get("refresh_token"),
        "expires_at": int(time.time()) + int(exp) if exp else None,
    }
    BGM_TOKEN_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def bgm_token(args=None) -> str | None:
    """Return a usable bgm access token.

    Priority: explicit --bgm-token > OAuth (auto-refreshing) > 365-day personal
    token in config. The OAuth path keeps a refresh_token in bgm_token.json and
    silently renews the short-lived access_token when <1 day remains, so a daily
    watch run never lets it lapse — no yearly manual reissue.
    """
    explicit = getattr(args, "bgm_token", None) if args is not None else None
    if explicit:
        return explicit
    cid, sec, uri = _bgm_oauth_creds()
    if BGM_TOKEN_PATH.exists() and cid and sec:
        try:
            d = json.loads(BGM_TOKEN_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            d = {}
        at, rt, exp = d.get("access_token"), d.get("refresh_token"), d.get("expires_at")
        if at and (exp is None or exp - time.time() > 86400):
            return at
        if rt:
            try:
                tok = _bgm_oauth_post({
                    "grant_type": "refresh_token", "client_id": cid,
                    "client_secret": sec, "refresh_token": rt, "redirect_uri": uri,
                })
                if tok.get("access_token"):
                    _save_bgm_oauth_token(tok)
                    print("# bgm token 已自动续期")
                    return tok["access_token"]
                print(f"# bgm token 续期返回异常：{tok}")
            except Exception as ex:  # noqa: BLE001
                print(f"# bgm token 续期失败，回退：{ex}")
        if at:
            return at  # stale-ish but try it before giving up
    return CONFIG.get("bgm_access_token")


def mikan_post(path: str, payload: dict, cookie: str) -> dict:
    """POST to mikan as the signed-in user.

    Since its redesign (between 2026-12-29 and 2027-01-01) mikan answers 400 to
    any POST without an anti-forgery token, which is good only together with the
    cookie it was handed out with and for the same signed-in user.
    """
    session = f".AspNetCore.Identity.Application={cookie}"
    ask = urllib.request.Request(f"{MIKAN}/Home/AntiforgeryToken",
                                 headers={"User-Agent": UA, "Cookie": session})
    with urllib.request.urlopen(ask, timeout=15) as r:
        token = json.loads(r.read().decode("utf-8", "replace"))["token"]
        guard = [c.split(";", 1)[0] for c in r.headers.get_all("Set-Cookie") or []
                 if c.startswith(".AspNetCore.Antiforgery.")]
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        f"{MIKAN}{path}",
        data=body,
        headers={
            "User-Agent": UA,
            "Content-Type": "application/json; charset=utf-8",
            "X-Requested-With": "XMLHttpRequest",
            "RequestVerificationToken": token,
            "Cookie": "; ".join([session, *guard]),
        },
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


# mikan answers {"success": true} to Subscribe/UnsubscribeBangumi whatever the
# cookie holds, a dead one or plain garbage, so the reply proves nothing. The
# cookie in config went stale after 2026-07 and every subscribe and unsubscribe
# since then logged "True" and did nothing. Sign-in is checked on its own, and
# a change that cannot be made yet waits in mikan_queue.json until it can.
MIKAN_QUEUE_PATH = Path(__file__).with_name("mikan_queue.json")
MIKAN_SESSION_TTL = 600
_mikan_session: dict = {"cookie": None, "ok": None, "at": 0.0}


class MikanSignedOut(RuntimeError):
    pass


def mikan_session_ok(cookie: str | None):
    """True signed in, False signed out, _NO_ANSWER when mikan is unreachable.

    /Account/Manage needs a session: without one mikan redirects to
    /Account/Login. Cached per cookie for MIKAN_SESSION_TTL seconds.
    """
    if not cookie:
        return False
    now = time.time()
    if (_mikan_session["cookie"] == cookie and _mikan_session["ok"] is not None
            and now - _mikan_session["at"] < MIKAN_SESSION_TTL):
        return _mikan_session["ok"]
    req = urllib.request.Request(
        f"{MIKAN}/Account/Manage",
        headers={"User-Agent": UA, "Cookie": f".AspNetCore.Identity.Application={cookie}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            final = r.geturl()
    except Exception:  # noqa: BLE001
        return _NO_ANSWER
    ok = "/account/login" not in final.lower()
    _mikan_session.update(cookie=cookie, ok=ok, at=now)
    return ok


def load_mikan_queue() -> dict:
    try:
        q = json.loads(MIKAN_QUEUE_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        q = {}
    q.setdefault("pending", {})
    q.setdefault("dropped_done", [])
    return q


def save_mikan_queue(q: dict) -> None:
    tmp = MIKAN_QUEUE_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(q, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, MIKAN_QUEUE_PATH)


def mikan_enqueue(q: dict, op: str, bangumi_id: int, subgroup: int | None, why: str = "") -> None:
    """Queue one change. A whole-entry change replaces everything queued for that
    entry; a per-group change replaces its own group and a whole-entry change of
    the other kind."""
    mid = int(bangumi_id)
    pend = q["pending"]
    for k in [k for k in pend if pend[k]["mikan_id"] == mid]:
        it = pend[k]
        if (subgroup is None or it["subgroup"] == subgroup
                or (it["subgroup"] is None and it["op"] != op)):
            del pend[k]
    pend[f"{mid}:{subgroup or '*'}"] = {
        "op": op, "mikan_id": mid, "subgroup": int(subgroup) if subgroup else None,
        "why": why, "queued_at": datetime.datetime.now().isoformat(timespec="seconds"),
    }


def _mikan_op(cookie: str, op: str, bangumi_id: int, subgroup: int | None) -> dict:
    path = "/Home/SubscribeBangumi" if op == "subscribe" else "/Home/UnsubscribeBangumi"
    return mikan_post(
        path,
        {"BangumiID": int(bangumi_id), "SubtitleGroupID": int(subgroup) if subgroup else None},
        cookie,
    )


def _mikan_change(cookie: str, op: str, bangumi_id: int, subgroup: int | None, why: str) -> dict:
    ok = mikan_session_ok(cookie)
    try:
        if ok is _NO_ANSWER:
            raise RuntimeError("mikan unreachable")
        if not ok:
            raise MikanSignedOut("mikan sign-in expired")
        return _mikan_op(cookie, op, bangumi_id, subgroup)
    except Exception:
        q = load_mikan_queue()
        mikan_enqueue(q, op, bangumi_id, subgroup, why)
        save_mikan_queue(q)
        raise


def mikan_subscribe(cookie: str, bangumi_id: int, subgroup: int, why: str = "") -> dict:
    """Subscribe, or queue the change and raise when it cannot be made now."""
    return _mikan_change(cookie, "subscribe", bangumi_id, subgroup, why)


def mikan_unsubscribe(cookie: str, bangumi_id: int, subgroup: int | None = None,
                      why: str = "") -> dict:
    """Unsubscribe (subgroup None = the whole entry), or queue it and raise."""
    return _mikan_change(cookie, "unsubscribe", bangumi_id, subgroup, why)


MIKAN_COOKIE_NAME = ".AspNetCore.Identity.Application"


def clean_mikan_cookie(raw: str) -> str:
    """Whatever the user pasted from DevTools -> the bare cookie value.

    Accepts the value alone, `name=value`, a whole `a=1; b=2` Cookie header, or
    the value wrapped in quotes / followed by a stray semicolon.
    """
    s = (raw or "").strip().strip('"\'').strip()
    for part in s.split(";"):
        k, sep, v = part.strip().partition("=")
        if sep and k.strip() == MIKAN_COOKIE_NAME:
            return v.strip().strip('"\'')
    s = s.rstrip(";").strip()
    if s.startswith(MIKAN_COOKIE_NAME + "="):
        s = s[len(MIKAN_COOKIE_NAME) + 1:]
    return "".join(s.split())


def write_mikan_cookie(value: str) -> None:
    """Put `value` into config.local.json's mikan_cookie, touching nothing else.

    The file is hand-edited, so the key's value is swapped in place to keep the
    owner's layout; JSON is rewritten only when the key is missing.
    """
    text = CONFIG_PATH.read_text(encoding="utf-8-sig") if CONFIG_PATH.exists() else "{}"
    lit = json.dumps(value, ensure_ascii=False)
    new, n = re.subn(r'("mikan_cookie"\s*:\s*)("(?:[^"\\]|\\.)*"|null)',
                     lambda m: m.group(1) + lit, text, count=1)
    if not n:
        data = json.loads(text)
        data["mikan_cookie"] = value
        new = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if json.loads(new).get("mikan_cookie") != value:
        raise ValueError("config.local.json did not take the new cookie")
    tmp = CONFIG_PATH.with_suffix(".tmp")
    tmp.write_text(new, encoding="utf-8")
    os.replace(tmp, CONFIG_PATH)
    CONFIG["mikan_cookie"] = value


MIKAN_LOGIN_KIND = "mikan_login"


def _mikan_login_notice(signed_in: bool, pending: int) -> None:
    """Keep one dashboard banner up while the mikan cookie is dead.

    Raised once per outage (a dismissed banner is not raised again), its count
    kept current, and removed when sign-in works again.
    """
    items = load_notifications()
    mine = [it for it in items if it.get("kind") == MIKAN_LOGIN_KIND]
    if signed_in:
        if mine:
            save_notifications([it for it in items if it.get("kind") != MIKAN_LOGIN_KIND])
            print("# mikan: 登录已恢复，横幅撤下")
        return
    if mine:
        if mine[-1].get("pending") != pending:
            mine[-1]["pending"] = pending
            save_notifications(items)
        return
    items.append({
        "kind": MIKAN_LOGIN_KIND, "bgm_id": 0, "pending": pending,
        "detected_at": datetime.datetime.now().isoformat(timespec="seconds"),
        "read": False,
    })
    save_notifications(items)
    print(f"# mikan: 登录失效，已在面板挂横幅（{pending} 个订阅变更待办）")


def mikan_queue_pass(cookie: str | None) -> None:
    """Check the mikan sign-in, keep the banner honest, drain queued changes."""
    if not cookie:
        return
    ok = mikan_session_ok(cookie)
    if ok is _NO_ANSWER:
        print("# mikan: 未响应，登录状态和待办订阅变更下轮再看")
        return
    q = load_mikan_queue()
    pend = q["pending"]
    if not ok:
        print(f"# mikan: 登录失效，{len(pend)} 个订阅变更待办")
        _mikan_login_notice(False, len(pend))
        return
    reserved = maps.ids()[1]
    for key, it in list(pend.items()):
        if int(it["mikan_id"]) in reserved:
            continue
        label = f"{it['op']} {it['mikan_id']}/{it['subgroup'] or '*'}"
        try:
            _mikan_op(cookie, it["op"], it["mikan_id"], it["subgroup"])
        except Exception as ex:  # noqa: BLE001
            print(f"   [mikan] ! {label}: {ex}")
            continue
        del pend[key]
        print(f"   [mikan] ✓ {label} ({it.get('why') or 'queued'})")
    save_mikan_queue(q)
    _mikan_login_notice(True, len(pend))


def mikan_drop_sweep_pass(ctx: "SyncContext", cookie: str | None) -> None:
    """Queue a whole-entry unsubscribe for every 抛弃 show, once per show.

    reconcile_removed only sees shows that still have a qB rule. This catches
    the rest: old-cour shows, and drops torn down while mikan sign-in was dead.
    An entry a live rule still reads (a split cour still 在看) is left alone
    and looked at again next pass; a mapping bgm has not confirmed is never
    acted on.
    """
    if not cookie:
        return
    try:
        dropped = ctx.collection(5)
    except Exception as ex:  # noqa: BLE001
        print(f"# mikan-drop: bgm 抛弃列表取不到，下轮再扫（{ex}）")
        return
    q = load_mikan_queue()
    done = set(q["dropped_done"])
    todo = [s for s in dropped if int(s["bgm_id"]) not in done]
    if not todo:
        return
    mapped, live = maps.ids()
    todo = [s for s in todo if s["bgm_id"] not in mapped]
    for r in ctx.rules().values():
        for f in r.get("affectedFeeds", []):
            m = re.search(r"bangumiId=(\d+)", f)
            if m:
                live.add(int(m.group(1)))
    for s in todo:
        bid = int(s["bgm_id"])
        title = s.get("name_cn") or s.get("name") or str(bid)
        try:
            r = ctx.resolve(s)
        except Exception as ex:  # noqa: BLE001
            print(f"   [mikan-drop] ? {title}: mikan 查不到条目，下轮再试（{ex}）")
            continue
        mid = r.get("mikan_id")
        if mid and int(mid) in live:
            print(f"   [mikan-drop] {title}: mikan {mid} 仍被在用规则读取 -> 暂不退订")
            continue
        if mid and not _is_guess(r.get("confidence")):
            mikan_enqueue(q, "unsubscribe", int(mid), None, f"抛弃 bgm {bid}")
            print(f"   [mikan-drop] {title}: 排队退订 mikan {mid}")
        else:
            print(f"   [mikan-drop] {title}: 没有 bgm 确认过的 mikan 条目 -> 不动")
        done.add(bid)
    q["dropped_done"] = sorted(done)
    save_mikan_queue(q)


# --------------------------------------------------------------------------- #
# bangumi.tv
# --------------------------------------------------------------------------- #
def bgm_collection_subjects(user: str, ctype: int) -> list[dict]:
    """Anime subjects (subject_type=2) in a user's collection of a given type.

    ctype: 1=想看 2=看过 3=在看 4=搁置 5=抛弃. The cover image url is kept — a
    harmless extra key for callers (build_plan etc.) that only read name/date.
    """
    out, offset = [], 0
    while True:
        url = (
            f"{BGM_API}/v0/users/{urllib.parse.quote(user)}/collections"
            f"?subject_type=2&type={ctype}&limit=50&offset={offset}"
        )
        d = json.loads(http_get(url).decode("utf-8", "replace"))
        data = d.get("data", [])
        for x in data:
            s = x.get("subject", {})
            img = s.get("images") or {}
            out.append(
                {
                    "bgm_id": x.get("subject_id"),
                    "name": s.get("name", ""),
                    "name_cn": s.get("name_cn", ""),
                    "date": s.get("date", ""),
                    "eps": s.get("eps") or None,  # total episodes (0/absent -> unknown)
                    "image": img.get("common") or img.get("medium") or "",
                    "score": s.get("score") or None,  # community rating, 0 = unrated
                    "updated_at": x.get("updated_at"),  # when the mark was (last) set
                }
            )
        offset += len(data)
        if offset >= d.get("total", 0) or not data:
            break
    return out


def bgm_watching(user: str) -> list[dict]:
    """Return currently-watching (type=3) anime (subject_type=2)."""
    return bgm_collection_subjects(user, 3)


def bgm_collection_type(user: str, subject_id: int):
    """Collection status of one subject for a user.

    bgm type codes: 1=想看 2=看过 3=在看 4=搁置 5=抛弃. None = not collected (bgm
    answered 404, which is exactly how it reports an entry the user doesn't have).
    _NO_ANSWER = bgm never told us.

    The two must not be conflated: reconcile_removed reads None as "未收藏" and
    responds by unsubscribing from mikan and deleting the show's files. Returning
    None for a timeout would let one bad minute delete a library.
    """
    url = (
        f"{BGM_API}/v0/users/{urllib.parse.quote(user)}"
        f"/collections/{subject_id}"
    )
    try:
        d = json.loads(http_get(url, retries=2).decode("utf-8", "replace"))
        return d.get("type")
    except Exception as ex:  # noqa: BLE001
        return None if _bgm_said_no(ex) else _NO_ANSWER


def bgm_subject_season(subject_id: int, cache: dict[int, str | None]):
    """Calendar cour 'YYYY.MM' for a bgm subject's air date, or:

    (Calendar, not display: every caller feeds this straight into the
    SKIP_BEFORE_SEASON comparison — see calendar_season_of.)

      * None       — bgm answered and has no usable date for it (an undated brand-new
                     subject, or no such subject). Cached forever, like any cour: an
                     air date is immutable, which is why this cache has no expiry.
      * _NO_ANSWER — bgm never answered. Cached NOWHERE, so the next call retries.

    Conflating the two is not cosmetic. None reads as "not an old show" at every call
    site — is_manual_old_show treats an unknown date as current on purpose, so a
    brand-new show whose date bgm hasn't filled in yet is still managed. So a cour
    memoised as None during an outage hands a genuinely old, hands-off show to
    reconcile_removed, which unsubscribes it and deletes its files. And because there
    is no expiry path for this cache, one blip used to freeze that for the life of
    subject_season_cache.json.
    """
    if subject_id in cache:
        return cache[subject_id]
    try:
        d = json.loads(
            http_get(f"{BGM_API}/v0/subjects/{subject_id}", retries=2).decode("utf-8", "replace")
        )
    except Exception as ex:  # noqa: BLE001
        if not _bgm_said_no(ex):
            return _NO_ANSWER
        d = {}  # 404 = no such subject, which is an answer and worth remembering
    cache[subject_id] = calendar_season_of(d.get("date", ""))
    return cache[subject_id]


# Marks a span entry as "bgm didn't answer", not "bgm says there are no episodes".
# Stripped before the cache is written, so it can never be mistaken for data later.
_SPAN_NO_ANSWER = "_noanswer"
# How long such a note is honoured. Long enough that one sync's several passes don't
# each re-ask (and re-sleep through the retries) for the same subject, short enough
# that the next run tries again — unlike the 24h a blank span used to be believed for.
_SPAN_FAULT_TTL = 300


_FULL_DATE = re.compile(r"\d{4}-\d{2}-\d{2}$")


def bgm_episode_span(subject_id: int, cache: dict[int, dict]) -> dict:
    """{'first','last','count'} of a subject's main-episode (type=0) airdates —
    the authoritative broadcast schedule. bgm publishes future episode airdates up
    front, so 'last' is the final scheduled airdate even mid-run. Cached per subject:
    a finished show (last airdate in the past) is kept forever; a still-airing or
    unknown one is refetched after a day so newly scheduled airdates fill in.

    A fetch bgm didn't answer still returns the empty span, because every safety
    caller reads that the conservative way — still_broadcasting(None) is False, so
    _old_cour_exempt says "not exempt" and the destructive passes leave the show
    alone. That direction is deliberate and stays. What changes is that the blank is
    no longer written down as though bgm had reported an empty schedule: it used to
    be held for 24h, which broke cour_kind, show_premiere_date and the 半年番/年番
    classification for a day after any blip, and suspended a running long-runner's
    auto-management for just as long.
    """
    if subject_id is None:
        return {"first": None, "last": None, "count": 0, "_ts": time.time()}
    today = str(datetime.date.today())
    hit = cache.get(subject_id)
    if hit is not None:
        if hit.get(_SPAN_NO_ANSWER):
            # Not a span — a note that bgm was down, kept only long enough to stop one
            # run's several passes from re-asking (and re-sleeping through the retries)
            # for the same subject. It never reaches disk; see save_span_cache.
            if time.time() - hit.get("_ts", 0) < _SPAN_FAULT_TTL:
                return hit
        elif not all(_FULL_DATE.match(hit[k]) for k in ("first", "last") if hit.get(k)):
            pass  # written while bgm held a year-only airdate: "2026" < any 2026 date
            # reads as finished-forever, so refetch instead of trusting it
        else:
            finished = hit.get("last") and hit["last"] < today
            if finished or time.time() - hit.get("_ts", 0) < 86400:
                return hit
    airs: list[str] = []
    answered = True
    try:
        d = json.loads(http_get(
            f"{BGM_API}/v0/episodes?subject_id={subject_id}&type=0&limit=100", retries=2
        ).decode("utf-8", "replace"))
        airs = sorted(e["airdate"] for e in d.get("data", [])
                      if _FULL_DATE.match(e.get("airdate") or ""))
    except Exception as ex:  # noqa: BLE001
        # 404 = no such subject = it genuinely has no episodes, a cacheable fact. An
        # outage is not: an empty span is indistinguishable from "this show has no
        # dated episodes", and 8 subjects in the live cache legitimately look like
        # that, so a blank written during a blip is unrecoverable once on disk.
        answered = _bgm_said_no(ex)
    meta = {"first": airs[0] if airs else None,
            "last": airs[-1] if airs else None,
            "count": len(airs), "_ts": time.time()}
    if not answered:
        meta[_SPAN_NO_ANSWER] = True
    cache[subject_id] = meta
    return meta


def _int_key(v) -> int | None:
    """Integral episode key, or None for missing/fractional (e.g. 5.5 specials)."""
    if v is None:
        return None
    try:
        n = int(v)
        return n if float(v) == n else None
    except (TypeError, ValueError):
        return None


def bgm_subject_episodes(subject_id: int, cache: dict[int, dict[int, int]]) -> dict[int, int]:
    """Map a subject's main-story episode numbers -> bgm episode_id.

    A single number can come at us two ways depending on the fansub's habit:
      - per-season number (bgm 'ep', 1-based)  -> e.g. Re:Zero S4 "- 05"
      - whole-series running number (bgm 'sort') -> e.g. 芙莉蓮二期 "- 33"
    So we key by BOTH. 'sort' is filled first and 'ep' overrides, so when a number
    is a valid per-season ep it wins; numbers that only exist as a running 'sort'
    (continuation seasons) still resolve. type=0 is 本篇, so SP/OP/ED never
    collide with a numeric episode. Cached per subject — but only when bgm answered,
    so a blip can't memoise an empty map and make every episode of that show
    unresolvable ("集数找不到") for the rest of the run.
    """
    if subject_id in cache:
        return cache[subject_id]
    out: dict[int, int] = {}
    answered = True
    try:
        d = json.loads(
            http_get(
                f"{BGM_API}/v0/episodes?subject_id={subject_id}&type=0&limit=100",
                retries=2,
            ).decode("utf-8", "replace")
        )
        data = d.get("data", [])
        for e in data:                       # sort first (lower priority)
            eid, n = e.get("id"), _int_key(e.get("sort"))
            if eid is not None and n is not None:
                out[n] = int(eid)
        for e in data:                       # ep overrides sort on collision
            eid, n = e.get("id"), _int_key(e.get("ep"))
            if eid is not None and n is not None:
                out[n] = int(eid)
    except Exception as ex:  # noqa: BLE001
        answered = _bgm_said_no(ex)  # 404 = no such subject = genuinely no episodes
    if answered:
        cache[subject_id] = out
    return out


_PREQUEL_CACHE: dict[int, int | None] = {}


def bgm_subject_prequel(subject_id: int) -> int | None:
    """The subject bgm files as this one's 前传 (prequel), or None.

    The authoritative link between the two halves of a split cour, and the only
    one that survives mikan giving each half its own entry — at that point the
    resolve cache maps each subject to a different feed and no longer relates
    them to each other. Cached per process, including the negative answer, so a
    show without a prequel costs one call per run rather than one per episode.
    """
    if subject_id in _PREQUEL_CACHE:
        return _PREQUEL_CACHE[subject_id]
    out = None
    try:
        d = json.loads(
            http_get(f"{BGM_API}/v0/subjects/{subject_id}/subjects", retries=2)
            .decode("utf-8", "replace")
        )
        for rel in d if isinstance(d, list) else []:
            # 前传 is bgm's own label; 2 is its type id for anime subjects.
            if rel.get("relation") == "前传" and rel.get("id"):
                out = int(rel["id"])
                break
    except Exception:  # noqa: BLE001
        return None      # a blip must not memoise "no prequel" for the whole run
    _PREQUEL_CACHE[subject_id] = out
    return out


def _bgm_put_episode_type(token: str, episode_id: int, ctype: int) -> None:
    """PUT a single episode's collection status. 204 on success.

    ctype: 0=未收藏 1=想看 2=看过 3=抛弃.
    """
    body = json.dumps({"type": ctype}).encode()
    req = urllib.request.Request(
        f"{BGM_API}/v0/users/-/collections/-/episodes/{episode_id}",
        data=body,
        method="PUT",
        headers={
            "User-Agent": UA,
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        if r.status not in (200, 202, 204):
            raise RuntimeError(f"bgm PUT episode {episode_id} -> HTTP {r.status}")


def bgm_mark_episode_watched(token: str, episode_id: int) -> None:
    """PUT a single episode's collection status to 看过 (type 2). 204 on success."""
    _bgm_put_episode_type(token, episode_id, 2)


def bgm_unmark_episode_watched(token: str, episode_id: int) -> None:
    """Undo the above: put the episode back to 未收藏 (type 0).

    Not 想看: an episode of a show you are watching has no "planned" state worth
    inventing, and 0 is what bgm itself leaves an untouched episode at.
    """
    _bgm_put_episode_type(token, episode_id, 0)


def bgm_set_collection_type(token: str, subject_id: int, ctype: int) -> None:
    """Create or modify the user's collection status for a subject. 202 on success.

    ctype: 1=想看 2=看过 3=在看 4=搁置 5=抛弃. Used to auto-promote 想看->在看 when a
    wished show premieres, so the normal 在看 pipeline starts downloading it.
    """
    body = json.dumps({"type": ctype}).encode()
    req = urllib.request.Request(
        f"{BGM_API}/v0/users/-/collections/{subject_id}",
        data=body,
        method="POST",
        headers={
            "User-Agent": UA,
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        if r.status not in (200, 202, 204):
            raise RuntimeError(f"bgm POST collection {subject_id} -> HTTP {r.status}")


def bgm_watched_progress(token: str, subject_id: int) -> tuple[int, int, bool]:
    """(main_total, main_watched, finale_aired) for a subject's 本篇 episodes.

    Reads the user's per-episode collection status in one paged call —
    GET /v0/users/-/collections/{subject_id}/episodes (needs the token; '-' = me).
    Each item carries episode.type (0 = 本篇, so SP/OP/ED are skipped), an outer
    collection `type` (2 = 看过), and episode.airdate. finale_aired is True only
    when every 本篇 airdate is today-or-earlier (a missing/blank airdate counts as
    not-yet-aired), except that an episode already marked 看过 has evidently been
    released, whatever its airdate says (advance streaming runs ahead of bgm). Together with main_watched == main_total > 0 that means the show
    is genuinely finished and fully watched: bgm publishes future airdates up front,
    so a still-airing show keeps unaired 本篇 unwatched (watched < total) or
    finale_aired False, either of which blocks a premature 看过.
    """
    today = datetime.date.today().isoformat()
    total = watched = 0
    finale_aired = True
    offset = 0
    while True:
        url = (f"{BGM_API}/v0/users/-/collections/{subject_id}/episodes"
               f"?limit=100&offset={offset}")
        req = urllib.request.Request(
            url, headers={"User-Agent": UA, "Authorization": f"Bearer {token}"}
        )
        with urllib.request.urlopen(req, timeout=15) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
        data = d.get("data", [])
        for x in data:
            ep = x.get("episode") or {}
            if ep.get("type") != 0:          # 只认本篇
                continue
            total += 1
            if x.get("type") == 2:           # 看过
                watched += 1
            ad = ep.get("airdate") or ""
            # 未播 / 无日期 -> finale 未到。但已标看过的集显然已经放出：字幕组先行配信
            # 常比 bgm 的 airdate 早（大圣女第 13 集 bgm 记 12-26，12-20 已看完）。
            if not ad or (ad > today and x.get("type") != 2):
                finale_aired = False
        offset += len(data)
        if offset >= d.get("total", 0) or not data:
            break
    return total, watched, finale_aired


_EP_RES = {360, 480, 540, 576, 720, 1080, 1440, 2160}
# A last episode often says so right behind its number: "12 END [", "[12END]",
# "[12_Fin]", "12（完结）【". Dropped before the number is read. A range such as
# "[01-12Fin]" is a pack, not episode 12, so a number behind a dash with another
# number before it keeps its word.
_FINALE_RE = re.compile(
    r"(?<!\d)(?<!\d[-~–])(\d{1,3}(?:v\d+)?)[\s_]*"
    r"(?:[\[(（]\s*(?:end|fin|final|完结?|終|最终[话集]|最終話)\s*[\])）]"
    r"|(?:end|fin|final|完结?|終)(?![a-z\u4e00-\u9fff]))", re.I)


def parse_episode(name: str) -> int | None:
    """Best-effort episode number from a torrent/file name. None if unsure.

    Handles the conventions seen under X:\\Bangumi:
      [ANi] ... - 04 [1080P]...     ->  4
      [Nekomoe] Engage Kiss [01]... ->  1
      Cyberpunk...S01E06...         ->  6
    Numbers that look like resolutions (1080, 720, ...) are never returned.
    """
    base = _FINALE_RE.sub(r"\1", name.rsplit(".", 1)[0])
    m = re.search(r"[Ss]\d{1,2}[Ee](\d{1,3})", base)
    if m:
        return int(m.group(1))
    # " - 04 " / " - 04[" / " - 04v2" : the dominant ANi/LoliHouse/Lilith layout
    m = re.search(r"[-–]\s*(\d{1,3})(?:v\d+)?\s*(?:\[|\(|$)", base)
    if m:
        n = int(m.group(1))
        if n not in _EP_RES:
            return n
    # "[04]" bracketed number (Nekomoe/VCB); exclude resolutions / large junk
    for mm in re.finditer(r"\[(\d{1,3})(?:v\d+)?\]", base):
        n = int(mm.group(1))
        if 0 < n < 200 and n not in _EP_RES:
            return n
    # Chinese web-rip layouts: "第03集" / "第3话", and "<title> 03【完全无修版】"
    # where the number stands alone before a 【】 tag. The leading space keeps
    # the "【10月】" cour prefix from ever matching.
    m = (re.search(r"第\s*(\d{1,3})\s*[集话話]", base)
         or re.search(r"\s(\d{1,3})(?:v\d+)?\s*【", base))
    if m:
        n = int(m.group(1))
        if 0 < n < 200 and n not in _EP_RES:
            return n
    return None


def bgm_english_alias(subject_id: int) -> str:
    """Best-effort English/romaji title from subject infobox (别名)."""
    try:
        d = json.loads(
            http_get(f"{BGM_API}/v0/subjects/{subject_id}").decode("utf-8", "replace")
        )
    except Exception:  # noqa: BLE001
        return ""
    for box in d.get("infobox", []):
        if box.get("key") in ("别名", "英文名", "罗马字"):
            v = box.get("value")
            cands = []
            if isinstance(v, list):
                cands = [i.get("v", "") for i in v if isinstance(i, dict)]
            elif isinstance(v, str):
                cands = [v]
            for c in cands:
                if re.search(r"[A-Za-z]", c) and not re.search(r"[一-鿿]", c):
                    return c.strip()
    return ""


def bgm_alias_names(subject_id: int) -> list[str]:
    """All alias strings from a subject's infobox (别名/英文名/罗马字), any script.

    Used as extra mikan-search queries when the bgm name_cn/name don't match
    mikan's searchable titles: mikan indexes by release/original names, so a
    romaji or alt-Chinese alias (e.g. 'Ushiro no Shoumen Kamui-san') often
    resolves a show that its display 中文名 never would. Order preserved; each
    alias still passes through resolve_show's bgm_id confirmation, so a spurious
    match can't stick.
    """
    try:
        d = json.loads(
            http_get(f"{BGM_API}/v0/subjects/{subject_id}").decode("utf-8", "replace")
        )
    except Exception:  # noqa: BLE001
        return []
    out: list[str] = []
    for box in d.get("infobox", []):
        if box.get("key") in ("别名", "英文名", "罗马字"):
            v = box.get("value")
            cands = ([i.get("v", "") for i in v if isinstance(i, dict)]
                     if isinstance(v, list) else [v] if isinstance(v, str) else [])
            for c in cands:
                c = (c or "").strip()
                if c and c not in out:
                    out.append(c)
    return out


def load_mikan_overrides() -> dict[int, int]:
    """bgm_id -> mikan bangumiId manual map (mikan_overrides.json), {} if absent.

    The deterministic escape hatch for shows whose bgm name AND aliases all miss
    mikan's search index. resolve_show consults this first; a hit skips searching
    entirely (still confirming the mikan page's bgm_id matches, warning on
    mismatch). Keys may be str or int in the file; normalized to int here.
    """
    if not MIKAN_OVERRIDES_PATH.exists():
        return {}
    try:
        raw = json.loads(MIKAN_OVERRIDES_PATH.read_text(encoding="utf-8"))
        return {int(k): int(v) for k, v in raw.items() if not str(k).startswith("_")}
    except Exception:  # noqa: BLE001
        return {}


def save_mikan_override(bgm_id: int, mikan_id: int) -> None:
    """Merge one bgm_id -> mikan bangumiId entry into mikan_overrides.json.

    Preserves every existing entry (including "_"-prefixed comment keys) and
    writes atomically — resolve_show re-reads this file from disk on every pass,
    so a torn write would break resolution for the whole roster.
    """
    raw: dict = {}
    if MIKAN_OVERRIDES_PATH.exists():
        try:
            raw = json.loads(MIKAN_OVERRIDES_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            raw = {}
    raw[str(bgm_id)] = int(mikan_id)
    tmp = MIKAN_OVERRIDES_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, MIKAN_OVERRIDES_PATH)


# --------------------------------------------------------------------------- #
# mikan
# --------------------------------------------------------------------------- #
_TILDE_RE = re.compile(r"[～〜~]")


def mikan_query_variants(q: str) -> list[str]:
    """[q, tilde-stripped q, pre-tilde main title] — deduped, empty-safe.

    Mikan's search endpoint returns NOTHING for any query containing a tilde
    (～/〜/~), and `main ～subtitle～` naming is endemic in anime titles: bgm's
    '恶女不才，请多关照 ～雏宫蝶鼠换身传～' finds zero results while the same
    string minus tildes hits its bangumi page. Variants are ordered strict →
    loose; callers stop at the first variant that returns candidates. Loose
    variants stay safe because every candidate still passes resolve_show's
    bgm_id confirmation gate.
    """
    out = [q]
    stripped = " ".join(_TILDE_RE.sub(" ", q).split())
    if stripped and stripped not in out:
        out.append(stripped)
    main = _TILDE_RE.split(q, maxsplit=1)[0].strip()
    if main and main not in out:
        out.append(main)
    return out


def mikan_search_candidates(query: str) -> list[int]:
    if not query.strip():
        return []
    url = f"{MIKAN}/Home/Search?searchstr={urllib.parse.quote(query)}"
    html_txt = http_get(url).decode("utf-8", "replace")
    ids = re.findall(r"/Home/Bangumi/(\d+)", html_txt)
    seen, out = set(), []
    for i in ids:
        n = int(i)
        if n not in seen:
            seen.add(n)
            out.append(n)
    return out


def mikan_bangumi_info(bangumi_id: int) -> dict:
    """Return {'bgm_id', 'subgroups', 'title'} for a mikan bangumi page.

    HttpError 404 when the page is not there. mikan itself never says so: it
    redirects an id it has not published to its front page, with status 200. Its
    search can list an entry before the entry's page opens, so 末世孤雄 (4184) was
    read off the front page on premiere day: no bgm id, no fansubs, and that
    answer was kept for a day while ANi's episode 1 sat on the real page.
    """
    html_txt = http_get(f"{MIKAN}/Home/Bangumi/{bangumi_id}").decode("utf-8", "replace")
    m = re.search(r"bgm\.tv/subject/(\d+)", html_txt)
    bgm_id = int(m.group(1)) if m else None
    subs = sorted({int(s) for s in re.findall(r"subgroupid=(\d+)", html_txt)})
    # Every real page links its own RSS feed, even before a fansub shows up.
    if not bgm_id and not subs and not re.search(rf"bangumiId={bangumi_id}\b", html_txt):
        raise HttpError(f"mikan has no page for bangumi {bangumi_id} yet", 404)
    t = re.search(r"<title>(.*?)</title>", html_txt, re.S)
    title = html.unescape(t.group(1).strip()) if t else f"Mikan Project - {bangumi_id}"
    return {"bgm_id": bgm_id, "subgroups": subs, "title": title}


def mikan_episode_info(ep_hash: str) -> dict:
    """Return {'magnet', 'mikan_id', 'title'} for a mikan episode page.

    /Home/Episode/<40-hex-infohash> is a single release. Its page carries a
    magnet link and — for shows mikan tracks — a /Home/Bangumi/<id> backlink.
    One-shot releases (e.g. 冷番补完 movies/specials) have NO backlink: they
    belong to no mikan bangumi and can never match an RSS rule, so mikan_id
    comes back None and the caller must treat the magnet as a one-off import.
    The magnet is rebuilt from the URL hash if the page markup ever changes:
    mikan episode ids ARE the torrent infohash.
    """
    html_txt = http_get(f"{MIKAN}/Home/Episode/{ep_hash}").decode("utf-8", "replace")
    m = re.search(r'href="(magnet:\?xt=urn:btih:[^"]+)"', html_txt)
    magnet = html.unescape(m.group(1)) if m else f"magnet:?xt=urn:btih:{ep_hash}"
    b = re.search(r'href="/Home/Bangumi/(\d+)["#]', html_txt)   # "#583" names the fansub
    t = re.search(r'<p class="episode-title">(.*?)(?:\s*\[[\d.]+\s*[GMK]B\])?</p>',
                  html_txt, re.S)
    if t is None:
        t = re.search(r"<title>(.*?)(?:\s*-\s*Mikan Project)?</title>", html_txt, re.S)
    return {
        "magnet": magnet,
        "mikan_id": int(b.group(1)) if b else None,
        "title": html.unescape(t.group(1).strip()) if t else ep_hash,
    }


def pick_subgroup(available: list[int]) -> int | None:
    for gid in PRIORITY_IDS:
        if gid in available:
            return gid
    # mikan's raw bucket (202) goes last: it was first on 愚者之夜's page, and the
    # NEST release with 简繁日 subs sat right behind it.
    cooked = [g for g in available if g not in RAW_SUBGROUP_IDS]
    return (cooked or available or [None])[0]


def _confirm_mikan_candidate(candidates: list[int], bgm_id: int) -> tuple:
    """First candidate whose mikan page's bgm_id == bgm_id -> (id, subs, title).

    (None, [], '') if none confirms. This bgm_id gate is what keeps a loose name
    match from binding the wrong show, so every search tier funnels through it.
    """
    for bid in candidates[:8]:
        try:
            info = mikan_bangumi_info(bid)
        except Exception:  # noqa: BLE001
            continue
        if info["bgm_id"] == bgm_id:
            return bid, info["subgroups"], info["title"]
    return None, [], ""


def _is_guess(confidence: str | None) -> bool:
    """Is this mapping the tier-3 name-match fallback, with no bgm id to back it?

    The one confidence level resolve_show hands out without the mikan page
    agreeing on the bgm id, so the one that can still turn out to belong to a
    different subject (and the only one that can move — a page that names the
    subject is authoritative and stays put).
    """
    return str(confidence or "").startswith("low")


def borrowed_from(resolved: dict, cache: dict[int, int | None]):
    """The other subject whose mikan entry a name-match guess landed on, or None.

    _NO_ANSWER when mikan could not be asked, so a caller can wait instead of
    guessing twice. Only guesses can borrow: every other confidence tier means
    the page itself named this subject.
    """
    mid = resolved.get("mikan_id")
    if not mid or not _is_guess(resolved.get("confidence")):
        return None
    mid = int(mid)
    if mid not in cache:
        try:
            cache[mid] = mikan_bangumi_info(mid)["bgm_id"]
        except Exception:  # noqa: BLE001
            return _NO_ANSWER
    page = cache[mid]
    if page and int(page) != int(resolved.get("bgm_id") or 0):
        return int(page)
    return None


def resolve_show(show: dict) -> dict:
    """Map a bgm show -> mikan bangumiId + subgroupid. Adds resolution keys.

    Resolution ladder — each tier gated by a bgm_id match (see
    _confirm_mikan_candidate), so a loose name never binds the wrong show:
      0. manual override (mikan_overrides.json) — deterministic, skips search;
      1. search by bgm name_cn / name (日文);
      2. search by bgm aliases (别名/罗马字) — rescues shows whose display 中文名
         differs from mikan's searchable release names (mikan indexes原名/发布名);
      3. low-confidence fallback: first name-match candidate, bgm_id NOT confirmed
         (legacy behavior, kept so nothing regresses);
      else UNRESOLVED.
    Alias search (tier 2) only fires when tiers 0/1 miss, so the happy path takes
    no extra bgm call.
    """
    bgm_id = show["bgm_id"]
    matched_mikan: int | None = None
    matched_subs: list[int] = []
    matched_title = ""
    confidence = "high"

    # 0) manual override — trust the mapping, but still confirm the page's bgm_id.
    override = load_mikan_overrides().get(int(bgm_id))
    if override is not None:
        try:
            info = mikan_bangumi_info(override)
            matched_mikan, matched_subs, matched_title = override, info["subgroups"], info["title"]
            if info["bgm_id"] != bgm_id:
                print(f"  ! mikan override {bgm_id}->{override}: page bgm_id="
                      f"{info['bgm_id']} != {bgm_id} (using anyway)")
                confidence = "override (bgm id mismatch!)"
            else:
                confidence = "override"
        except Exception:  # noqa: BLE001
            pass

    primary: list[int] = []
    alias_cands: list[int] = []
    if matched_mikan is None:
        # 1) primary search by name_cn / name (name_cn usually enough -> break).
        # Each name is tried strict → loose via mikan_query_variants (mikan's
        # search chokes on tilde subtitles); first variant with hits wins.
        for q in (show["name_cn"], show["name"]):
            if not q:
                continue
            for v in mikan_query_variants(q):
                cands = mikan_search_candidates(v)
                for c in cands:
                    if c not in primary:
                        primary.append(c)
                if cands:
                    break
            if primary:
                break
        matched_mikan, matched_subs, matched_title = _confirm_mikan_candidate(primary, bgm_id)

    if matched_mikan is None:
        # 2) alias search — extra queries from the subject's infobox aliases.
        for q in bgm_alias_names(bgm_id):
            for v in mikan_query_variants(q):
                cands = mikan_search_candidates(v)
                for c in cands:
                    if c not in alias_cands and c not in primary:
                        alias_cands.append(c)
                if cands:
                    break
        matched_mikan, matched_subs, matched_title = _confirm_mikan_candidate(alias_cands, bgm_id)

    if matched_mikan is None:
        # 3) fall back: first name-match candidate, bgm_id NOT confirmed.
        fallback = primary or alias_cands
        if fallback:
            try:
                info = mikan_bangumi_info(fallback[0])
                matched_mikan = fallback[0]
                matched_subs, matched_title = info["subgroups"], info["title"]
                confidence = "low (name match, bgm id NOT confirmed)"
            except Exception:  # noqa: BLE001
                pass

    subgroup = pick_subgroup(matched_subs)
    show = dict(show)
    show.update(
        {
            "mikan_id": matched_mikan,
            "mikan_title": matched_title,
            "subgroup": subgroup,
            "subgroup_name": GROUP_NAME.get(subgroup, f"subgroup {subgroup}")
            if subgroup
            else None,
            "available_subgroups": matched_subs,
            "confidence": confidence if matched_mikan else "UNRESOLVED",
        }
    )
    return show


# --------------------------------------------------------------------------- #
# qBittorrent helpers
# --------------------------------------------------------------------------- #
def current_season(today: datetime.date | None = None) -> str:
    """The cour new shows premiering today belong to — same rollover as season_of,
    so during the last days of a cour "current" already means the incoming one and
    an early-premiering show is not filed under (or hidden from) the outgoing cour.
    Shows from the outgoing cour that are still airing stay visible through the
    long_current/still-airing paths, which key off the broadcast schedule."""
    return cour_of_date(today or datetime.date.today())


def feed_url(mikan_id: int, subgroup: int) -> str:
    return f"{MIKAN}/RSS/Bangumi?bangumiId={mikan_id}&subgroupid={subgroup}"


def pick_one_per_episode_tag(titles: list[str]) -> str | None:
    """The one bracketed tag that carries Simplified Chinese and appears exactly once
    for (nearly) every episode in a group's feed, soft-subbed 内封 over hard-subbed
    内嵌. A group that posts 简繁内封 / 繁体内嵌 / 简体内嵌 per episode would otherwise
    hand qB three files each; filtering on this tag leaves one. None when no tag
    qualifies (the caller keeps the generic Chinese-subtitle whitelist)."""
    tag_eps: dict[str, list[str]] = {}
    all_eps: set[str] = set()
    for t in titles:
        ep = _episode_key(t)
        if ep is None:
            continue
        all_eps.add(ep)
        for tag in re.findall(r"[\[【]([^\]】]+)[\]】]", t):
            if re.search(r"简|CHS|SC|GB", tag):
                tag_eps.setdefault(tag, []).append(ep)
    best: tuple[int, int, str] | None = None
    for tag, eps in tag_eps.items():
        if len(eps) != len(set(eps)) or len(set(eps)) < 0.8 * len(all_eps):
            continue   # posted twice for an episode, or misses too many of them
        key = (len(set(eps)), 1 if "内封" in tag else 0, tag)
        if best is None or key[:2] > best[:2]:
            best = key
    return best[2] if best else None


def switch_must_contain(mikan_id: int, subgroup: int) -> str:
    """mustContain for a rule being pointed at `subgroup`: the group's configured
    filter if it has one, else the single per-episode Simplified-Chinese tag read off
    its live feed, else the generic Chinese-subtitle whitelist."""
    base = GROUP_FILTER.get(subgroup, "")
    if base:
        return base
    # 生肉桶与 build_plan 一致：不加白名单，否则生肉标题一集都匹配不上。
    if subgroup in RAW_SUBGROUP_IDS:
        return ""
    try:
        xml = http_get(feed_url(mikan_id, subgroup), retries=1).decode("utf-8", "replace")
        titles = [html.unescape(m) for m in re.findall(r"<item>.*?<title>(.*?)</title>", xml, re.S)]
    except Exception:  # noqa: BLE001
        return CJK_SUB_REQUIRED
    return pick_one_per_episode_tag(titles) or CJK_SUB_REQUIRED


# --- 自定义关键词：按番、按字幕组的最高优先级过滤 --------------------------- #
# 主人在卡片上给某部番填一个关键词，只下载当前字幕组 feed 里标题命中它的那些集
# （如桜都一集发「简体内嵌/繁体内嵌/简繁内封」三版，填「简繁内封」只要内封）。
# 它压过一切自动取舍：
#   * 规则 mustContain 直接换成关键词（顶掉组过滤词 / CJK 白名单 / 每集一标签）；
#   * mustNotContain 里与关键词冲突的项（如关键词就是 ABEMA）被摘掉；
#   * prefer_variant_dedup 同集取舍时命中关键词的版本先赢（源/语言排序只在命中者
#     之间再比）；reject_hard_variants 不删命中关键词的种子。
# 存储按 bgm_id -> {subgroup: keyword}：关键词是对某组命名习惯说的话，换组后旧词
# 不套到新组上（新组自动过滤），换回来原词自动复活。语法同 qB 非正则：空格=且、
# `|`=或、* ? 通配，大小写不敏感。
CUSTOM_KEYWORDS_PATH = Path(__file__).with_name("custom_keywords.json")
_EPISODE_HASH_RE = re.compile(r"/Episode/([0-9a-fA-F]{40})")


def load_custom_keywords() -> dict[str, dict[str, str]]:
    try:
        data = json.loads(CUSTOM_KEYWORDS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    out: dict[str, dict[str, str]] = {}
    for bid, per in data.items():
        if str(bid).startswith("_") or not isinstance(per, dict):
            continue
        clean = {str(g): str(k).strip() for g, k in per.items() if str(k).strip()}
        if clean:
            out[str(bid)] = clean
    return out


def normalize_keyword(keyword: str) -> str:
    """方括号进 qB 的通配会变成字符集（`[简繁内封]` = 四个字任一），与直觉相反；
    主人照抄标题里的 `[1080P][简繁内封]` 时把括号当分隔，等于两个词都要有。"""
    kw = re.sub(r"[\[\]【】]+", " ", str(keyword or ""))
    alts = [" ".join(a.split()) for a in kw.split("|")]
    return "|".join(a for a in alts if a)


def custom_keyword(bgm_id, subgroup) -> str:
    if bgm_id is None or subgroup is None:
        return ""
    return load_custom_keywords().get(str(bgm_id), {}).get(str(subgroup), "")


def set_custom_keyword(bgm_id: int, subgroup: int, keyword: str) -> str:
    """存/清一条关键词（空串=清），返回归一化后的词。"""
    kw = normalize_keyword(keyword)
    data = load_custom_keywords()
    per = data.setdefault(str(bgm_id), {})
    if kw:
        per[str(subgroup)] = kw
    else:
        per.pop(str(subgroup), None)
        if not per:
            data.pop(str(bgm_id), None)
    _atomic_write_json(CUSTOM_KEYWORDS_PATH, data)
    return kw


def _qb_wildcard(word: str) -> re.Pattern:
    pat = re.escape(word).replace(r"\*", ".*").replace(r"\?", ".")
    return re.compile(pat, re.I)


def qb_filter_match(expr: str, title: str) -> bool:
    """按 qB 非正则过滤词的语义判断标题是否命中：`|` 分开的任一备选整体命中即可，
    备选内空格分开的每个词都要出现（子串、大小写不敏感、* ? 通配）。空串恒命中。"""
    if not (expr or "").strip():
        return True
    for alt in expr.split("|"):
        words = alt.split()
        if not words:
            return True   # qB: "expr|" 恒命中，与正则同
        if all(_qb_wildcard(w).search(title) for w in words):
            return True
    return False


def drop_keyword_conflicts(must_not: str, keyword: str) -> str:
    """摘掉 mustNotContain 里会把关键词版本拒掉的备选：该备选的每个词都落在关键词
    某个词里（关键词 ABEMA -> 摘 ABEMA；关键词 先行 1080p -> 摘 先行）。其余照留。"""
    if not keyword:
        return must_not
    kw_words = [w.lower() for w in re.split(r"[\s|]+", keyword) if w]
    keep = []
    for alt in (must_not or "").split("|"):
        words = [w.lower() for w in alt.split()]
        if not words:
            continue
        if all(any(w in k for k in kw_words) for w in words):
            continue
        keep.append(alt.strip())
    return "|".join(keep)


def restore_must_not_contain(must_not: str) -> str:
    """关键词清掉/换组后，把默认排除词（config 的 rule_must_not_contain）和源黑名单补回来。"""
    base = str(CONFIG.get("rule_must_not_contain", ""))
    tokens = [t for t in (must_not or "").split("|") if t.strip()]
    have = {t.strip().lower() for t in tokens}
    for t in base.split("|"):
        if t.strip() and t.strip().lower() not in have:
            tokens.append(t.strip())
            have.add(t.strip().lower())
    return _merge_must_not_contain("|".join(tokens))


def rule_custom_keyword(rdef: dict | None, cache: dict[int, int | None]) -> str:
    if not rdef:
        return ""
    gid = rule_subgroup_id(rdef)
    if gid is None:
        return ""
    return custom_keyword(rule_bgm_id(rdef, cache), gid)


def _rss_articles_by_feed() -> dict[str, list[dict]]:
    """qB RSS 树里每个 feed URL 的条目（本地调用，不联网）。"""
    tree = qb_get_json("/api/v2/rss/items?withData=true")
    out: dict[str, list[dict]] = {}

    def walk(node: dict) -> None:
        for v in node.values():
            if isinstance(v, dict) and "url" in v:
                out[v["url"]] = v.get("articles") or []
            elif isinstance(v, dict):
                walk(v)

    walk(tree)
    return out


def _article_hash(a: dict) -> str | None:
    for k in ("link", "torrentURL", "torrent"):
        m = _EPISODE_HASH_RE.search(str(a.get(k) or ""))
        if m:
            return m.group(1).lower()
    m = re.search(r"/([0-9a-fA-F]{40})\.torrent", str(a.get("torrentURL") or ""))
    return m.group(1).lower() if m else None


def keyword_hits(rules: dict, cache: dict[int, int | None]) -> tuple[dict[str, str], set[str]]:
    """(savePath -> 关键词, 命中关键词的种子 hash 集)。

    种子名常与 RSS 标题写法不同（标题「简日双语」、种子里是 JPSC），只拿种子名去
    比会把关键词版本认成「没命中」而被去重删掉。所以以 feed 条目为准：标题命中
    关键词的条目，其 hash（mikan 条目链接里就是 infohash）就是关键词版本。"""
    by_path: dict[str, str] = {}
    feeds: dict[str, str] = {}
    for rdef in rules.values():
        kw = rule_custom_keyword(rdef, cache)
        if not kw:
            continue
        sp = (rdef.get("savePath") or "").replace("\\", "/").rstrip("/").lower()
        if sp:
            by_path[sp] = kw
        for f in rdef.get("affectedFeeds", []):
            feeds[f] = kw
    hashes: set[str] = set()
    if feeds:
        try:
            arts = _rss_articles_by_feed()
        except Exception:  # noqa: BLE001
            arts = {}
        for url, kw in feeds.items():
            for a in arts.get(url, []):
                if qb_filter_match(kw, str(a.get("title") or "")):
                    h = _article_hash(a)
                    if h:
                        hashes.add(h)
    return by_path, hashes


def _is_keyword_hit(t: dict, by_path: dict[str, str], hashes: set[str]) -> bool:
    if t.get("hash", "").lower() in hashes:
        return True
    sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
    kw = by_path.get(sp)
    return bool(kw) and qb_filter_match(kw, t.get("name") or "")


def mark_present_articles_read(rdef: dict) -> int:
    """把规则 feed 里「种子已在 qB」却仍未读的条目标成已读。

    qB 每次 setRule 都会把未读条目重跑一遍；种子若是别的路径进来的（换组、手动加），
    条目一直未读，重跑时 qB 再加一次、撞上已存在的种子，弹「添加 torrent 失败：
    合并 Tracker 已禁用」。没有下载也没有删除，但每改一次规则就弹一次，故改规则前先清。"""
    arts = _rss_articles_by_feed()
    have = {t["hash"].lower() for t in qb_get_json("/api/v2/torrents/info")}
    paths = rss_feed_paths()
    n = 0
    for f in rdef.get("affectedFeeds", []):
        path = paths.get(f)
        if not path:
            continue
        for a in arts.get(f, []):
            if a.get("isRead") or _article_hash(a) not in have or not a.get("id"):
                continue
            try:
                qb_post("/api/v2/rss/markAsRead", {"itemPath": path, "articleId": a["id"]})
                n += 1
            except Exception:  # noqa: BLE001
                pass
    return n


def mark_backlog_read(feed: str, before: str) -> bool:
    """Mark every article mikan posted before `before` as read in qB.

    qB runs a new rule over every unread article in its feeds. On a borrowed
    entry those are the earlier subject's whole run, so without this a sequel's
    rule downloads the prequel again from episode 1 (不才恶女 第2部分 pulled
    season one's eleven ANi episodes the moment its rule appeared). qB's own
    article date is when it fetched the feed, so the cut uses the pubDate mikan
    puts on each torrent.

    True only when the cut was made; False when qB has not loaded the feed yet
    or mikan did not answer, and the rule must wait for the next pass.
    """
    path = rss_feed_paths().get(feed)
    if not path:
        return False
    arts = _rss_articles_by_feed().get(feed) or []
    if not arts:
        try:
            qb_post("/api/v2/rss/refreshItem", {"itemPath": path})
        except Exception:  # noqa: BLE001
            pass
        return False
    try:
        x = http_get(feed).decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        return False
    old: set[str] = set()
    for m in re.finditer(r"<item>(.*?)</item>", x, re.S):
        item = m.group(1)
        hm = _EPISODE_HASH_RE.search(item)
        dm = re.search(r"<pubDate>(\d{4}-\d{2}-\d{2})", item)
        if hm and (not dm or dm.group(1) < before):
            old.add(hm.group(1).lower())       # undated counts as old: never guess forward
    n = 0
    for a in arts:
        if a.get("isRead") or not a.get("id") or _article_hash(a) not in old:
            continue
        qb_post("/api/v2/rss/markAsRead", {"itemPath": path, "articleId": a["id"]})
        n += 1
    print(f"     backlog: {n} article(s) posted before {before} marked read")
    return True


def keyword_backfill(rdef: dict, keyword: str, *, dry_run: bool = False) -> list[str]:
    """刚设关键词时补抓：qB 只重扫未读条目，而下过又被去重删掉的条目是已读的，
    关键词再指向它也不会重下（如 Baha＞CR 删掉的 CR 版，主人现在点名要 CR）。
    把 feed 里命中关键词、qB 里却没有这个种子的已读条目直接按磁力补进来。
    只在主人保存关键词那一刻跑一次——每轮都补会把主人手动删掉的集再拉回来。"""
    if not keyword:
        return []
    mnc = rdef.get("mustNotContain") or ""
    arts = _rss_articles_by_feed()
    have = {t["hash"].lower() for t in qb_get_json("/api/v2/torrents/info")}
    season = (rdef.get("torrentParams", {}).get("tags") or [current_season()])[0]
    save = (rdef.get("torrentParams", {}).get("save_path")
            or (rdef.get("savePath") or "").replace("\\", "/"))
    added: list[str] = []
    for f in rdef.get("affectedFeeds", []):
        for a in arts.get(f, []):
            title = str(a.get("title") or "")
            if not a.get("isRead") or not qb_filter_match(keyword, title):
                continue
            if mnc and qb_filter_match(mnc, title):
                continue
            if _is_batch_pack(title):
                continue
            h = _article_hash(a)
            if not h or h in have:
                continue
            if not dry_run:
                qb_add_magnet(f"magnet:?xt=urn:btih:{h}", save, season)
            have.add(h)
            added.append(title)
    return added


def reconcile_custom_keywords(*, ctx: "SyncContext | None" = None, dry_run: bool = False) -> int:
    """把 custom_keywords.json 灌进对应规则（幂等，自愈）：mustContain=关键词、
    mustNotContain 摘掉冲突项。新建的规则、被 mikan 搬家改写过的规则、面板外被
    改动的规则下轮都会回到关键词。关键词是主人亲手设的，不受旧番季度红线限制。"""
    if not load_custom_keywords():
        return 0
    if ctx:
        ctx.invalidate_rules()   # 黑名单/白名单两趟刚写过规则，别拿旧快照把它们写回去
    rules = ctx.rules() if ctx else existing_rules()
    cache = ctx.rule_bgmid if ctx else {}
    changed = 0
    reserved = maps.ids()[1]
    for rname, rdef in rules.items():
        if reserved.intersection(_feed_mikan_ids(rdef)):
            continue
        kw = rule_custom_keyword(rdef, cache)
        if not kw:
            continue
        old_mc = rdef.get("mustContain", "") or ""
        old_mnc = rdef.get("mustNotContain", "") or ""
        new_mnc = drop_keyword_conflicts(old_mnc, kw)
        if old_mc == kw and old_mnc == new_mnc and not rdef.get("useRegex"):
            continue
        print(f"  rule-keyword: {rname}  mustContain: {old_mc!r} -> {kw!r}"
              + (f"  mustNotContain: {old_mnc!r} -> {new_mnc!r}" if new_mnc != old_mnc else ""))
        if not dry_run:
            nd = dict(rdef)
            nd["mustContain"] = kw
            nd["mustNotContain"] = new_mnc
            nd["useRegex"] = False
            try:
                mark_present_articles_read(nd)
            except Exception:  # noqa: BLE001
                pass
            try:
                qb_post("/api/v2/rss/setRule",
                        {"ruleName": rname, "ruleDef": json.dumps(nd)})
            except Exception as ex:  # noqa: BLE001
                print(f"     ! setRule 失败: {ex}")
                continue
        changed += 1
    if changed:
        print(f"# rule-keyword: 更新 {changed} 条规则"
              f"{'（dry-run 未实写）' if dry_run else ''}")
        if ctx and not dry_run:
            ctx.invalidate_rules()
    return changed


def existing_rules() -> dict:
    return qb_get_json("/api/v2/rss/rules")


def rss_feed_paths() -> dict:
    """Map feed URL -> its item path in the qB RSS tree."""
    tree = qb_get_json("/api/v2/rss/items?withData=false")
    out: dict[str, str] = {}

    def walk(node: dict, prefix: str = "") -> None:
        for k, v in node.items():
            if isinstance(v, dict) and "url" in v:
                out[v["url"]] = prefix + k
            elif isinstance(v, dict):
                walk(v, prefix + k + "\\")

    walk(tree)
    return out


def clean_name(name: str) -> str:
    return ILLEGAL_WIN.sub("", name).strip().rstrip(".")


# 2026-12-20 主人：先行版放行，有字幕资源就行。旧规则里程序自己加的「先行」
# 排除词顺手摘掉（主人在 config 里写回 rule_must_not_contain 则照留）。
RETIRED_EXCLUDES = {"先行"}


def _merge_must_not_contain(base: str) -> str:
    """把 SOURCE_BLACKLIST 并进一条 mustNotContain（qB 非正则里 `|` = 逻辑或）。

    幂等：已存在的项（大小写不敏感）不重复加，保留原有顺序。空项跳过。
    退役的默认排除词（RETIRED_EXCLUDES）摘掉，除非 config 又点名要它。
    """
    wanted = {t.strip() for t in str(CONFIG.get("rule_must_not_contain", "")).split("|")}
    tokens = [t for t in base.split("|")
              if t.strip() and (t.strip() not in RETIRED_EXCLUDES or t.strip() in wanted)]
    have = {t.strip().lower() for t in tokens}
    for src in SOURCE_BLACKLIST:
        if src.strip() and src.strip().lower() not in have:
            tokens.append(src.strip())
            have.add(src.strip().lower())
    return "|".join(tokens)


def make_rule_def(name: str, season: str, feed: str, must_contain: str,
                  must_not_contain: str | None = None, keyword: str = "") -> dict:
    save_bs = f"{BANGUMI_LIBRARY}\\{season}\\{name}"
    save_fs = save_bs.replace("\\", "/")
    if must_not_contain is None:
        # 先行版放行（2026-12-20），默认不排除任何词；config 可另设。
        must_not_contain = str(CONFIG.get("rule_must_not_contain", ""))
    # 黑名单源（如 ABEMA）永不下载 -> 直接进 mustNotContain，feed 层就拦掉。
    must_not_contain = _merge_must_not_contain(must_not_contain)
    if keyword:  # 主人的自定义关键词压过一切自动过滤（见 custom_keyword）
        must_contain = keyword
        must_not_contain = drop_keyword_conflicts(must_not_contain, keyword)
    return {
        "enabled": True,
        "mustContain": must_contain,
        "mustNotContain": must_not_contain,
        # The one-shot filter is the only regex this program writes; a keyword
        # replaced it above and is plain text again.
        "useRegex": must_contain == ONE_SHOT_MUST_CONTAIN,
        "episodeFilter": "",
        "smartFilter": False,
        "previouslyMatchedEpisodes": [],
        "affectedFeeds": [feed],
        "ignoreDays": 0,
        "addPaused": None,
        "assignedCategory": "",
        "savePath": save_bs,
        "priority": 0,
        "torrentContentLayout": None,
        "torrentParams": {
            "category": "",
            "tags": [season],
            "save_path": save_fs,
            "use_auto_tmm": False,
            "operating_mode": "AutoManaged",
            "download_limit": -1,
            "upload_limit": -1,
            "ratio_limit": -2,
            "seeding_time_limit": -2,
            "inactive_seeding_time_limit": -2,
            "share_limit_action": "Default",
            "skip_checking": False,
            "download_path": "",
        },
    }


# --------------------------------------------------------------------------- #
# Commands
# --------------------------------------------------------------------------- #
def cmd_list(args):
    shows = bgm_watching(args.user)
    print(f"在看动画 ({len(shows)}):")
    for s in shows:
        print(f"  [{s['bgm_id']}] {s['name_cn'] or s['name']}  /  {s['name']}  ({s['date']})")


def build_plan(user: str, season: str, *, ctx: "SyncContext | None" = None,
               verbose: bool = True) -> list[dict]:
    ctx = ctx or SyncContext(user)
    shows = ctx.collection(3)   # 在看 (fetched lazily post-premiere so promotions show up)
    if verbose:
        print(f"# season = {season}\n# 在看动画: {len(shows)}")

    # Inclusion/skip keys off the LIVE rule snapshot (never the resolve cache), so a panel
    # subgroup-switch can't be reverted.
    rules = ctx.rules()
    existing_feeds, existing_names = set(), set()
    for rname, rdef in rules.items():
        existing_names.add(rname.strip().lower())
        for f in rdef.get("affectedFeeds", []):
            m = re.search(r"bangumiId=(\d+)", f)
            if m:
                existing_feeds.add(int(m.group(1)))

    plan = []
    span_cache = ctx.span
    mapped, reserved = maps.ids()
    existing_feeds.update(reserved)
    for s in shows:
        if s["bgm_id"] in mapped:
            continue
        still = cour_still_airing(s["bgm_id"], calendar_season_of(s["date"]), span_cache)
        if is_manual_old_show(s["date"], s["bgm_id"], still):
            sea = calendar_season_of(s["date"])
            flag = f"skip (旧番 {sea} < {SKIP_BEFORE_SEASON}, 手动管理)"
            plan.append({
                "include": False,
                "flag": flag,
                "name": clean_name(s["name_cn"] or s["name"]),
                "season": season,
                "bgm_id": s["bgm_id"],
                "bgm_name": s["name"],
                "bgm_name_cn": s["name_cn"],
                "mikan_id": None,
                "subgroup": None,
                "subgroup_name": None,
                "available_subgroups": [],
                "mustContain": "",
                "confidence": "skipped-old",
                "feed": None,
                "feed_path": None,
            })
            if verbose:
                print(f"  - {s['name_cn'] or s['name']!r:40} bgm={s['bgm_id']:<7} {flag}")
            continue
        resolved = ctx.resolve(s)
        mid = resolved["mikan_id"]
        flag = ""
        one_shot = one_shot_show(s["bgm_id"], span_cache, s.get("eps"))
        if one_shot and int(s["bgm_id"]) in one_shot_done_ids():
            flag = "skip (one-shot release already downloaded)"
        if mid is not None and mid in existing_feeds:
            flag = "skip (rule exists for this mikan feed)"
        if resolved["confidence"] == "UNRESOLVED":
            flag = "UNRESOLVED (no mikan match)"
        # A guess that landed on another subject's entry: everything already in
        # that feed belongs to the other subject. Wait for this one to air, and
        # have apply skip what was posted before it did.
        backlog_before = None
        # No rule and no feed in qB before the show premieres, borrowed entry or
        # not. A rule made early sits in qB for weeks under a cour nothing airs
        # in yet. The first pass after the premiere date makes it.
        if not flag:
            pdate = show_premiere_date(s["bgm_id"], s["date"], span_cache)
            if pdate and datetime.date.today().isoformat() < pdate and not (
                    mid and resolved.get("subgroup")
                    and _days_until(pdate) <= EARLY_RELEASE_LOOKAHEAD_DAYS
                    and not _is_guess(resolved.get("confidence"))
                    and mikan_feed_real_episodes(mid, resolved["subgroup"], packs_ok=one_shot)):
                flag = f"wait (premieres {pdate}, rule is made once a fansub releases it)"
        if not flag:
            lender = borrowed_from(resolved, ctx.rule_bgmid)
            if lender is _NO_ANSWER:
                flag = "wait (mikan page unreachable, cannot tell whose entry this is)"
            elif lender:
                pdate = show_premiere_date(s["bgm_id"], s["date"], span_cache)
                if not pdate or datetime.date.today().isoformat() < pdate:
                    flag = (f"wait (feed belongs to bgm {lender}; "
                            f"this subject has not premiered: {pdate or 'no date'})")
                else:
                    backlog_before = pdate

        # ANi 保险丝：解析成功但首选组缺席 -> 进入/继续宽限期，先不锁定。
        gkey = str(s["bgm_id"])
        aired_days = None
        pd_ = show_premiere_date(s["bgm_id"], s["date"], span_cache)
        if pd_:
            aired_days = (datetime.date.today()
                          - datetime.date.fromisoformat(pd_)).days
        # The ANi grace is for the first hours after a premiere. A show found
        # weeks after it aired (愚者之夜) has nothing to wait for.
        if (not flag and GRACE_HOURS > 0 and resolved["subgroup"] is not None
                and not (aired_days is not None and aired_days >= 2)):
            if resolved["subgroup"] != PREFERRED_GID:
                grace = load_grace()
                now = time.time()
                first = grace.get(gkey)
                if first is None:
                    grace[gkey] = first = now
                    save_grace(grace)
                left_h = (first + GRACE_HOURS * 3600 - now) / 3600
                if left_h > 0:
                    flag = (f"wait ({GROUP_NAME.get(PREFERRED_GID)} grace, "
                            f"{left_h:.1f}h left, best now: {resolved['subgroup_name']})")
                else:  # 到点 ANi 仍未出现 -> 放行锁次选组，清掉状态
                    grace.pop(gkey, None)
                    save_grace(grace)
            else:  # 首选组到位（含宽限期内赶到）-> 清状态，正常锁定
                grace = load_grace()
                if grace.pop(gkey, None) is not None:
                    save_grace(grace)

        # File the rule under the cour the show premieres in, not the cour the
        # pass happens to run in. 不才恶女 第2部分 (premieres 2027-01-10) got its
        # rule on 2026-11-30 and landed in 2026.10 because this used to be the
        # current cour. A borrowed entry's air date comes from the schedule when
        # bgm's own date is still blank. No date at all: current cour, as before.
        show_season = (season_of(backlog_before or s.get("date") or "")
                       or season)

        eng = bgm_english_alias(s["bgm_id"]) if not flag.startswith("skip") else ""
        proposed = clean_name(eng or s["name_cn"] or s["name"])
        if proposed.strip().lower() in existing_names and not flag:
            flag = "skip (folder/rule name already exists)"

        entry = {
            "include": not bool(flag),
            "flag": flag,
            "name": proposed,            # <-- EDIT this to your English folder name
            "season": show_season,
            "bgm_id": s["bgm_id"],
            "bgm_name": s["name"],
            "bgm_name_cn": s["name_cn"],
            "mikan_id": mid,
            "subgroup": resolved["subgroup"],
            "subgroup_name": resolved["subgroup_name"],
            "available_subgroups": resolved["available_subgroups"],
            # 有自定义组过滤词就用它；否则（兜底组/空过滤词）退回「要求中文字幕标记」，
            # 挡掉 mikan 交叉发布的无中文字幕生肉（见 CJK_SUB_REQUIRED）。生肉桶
            # （RAW_SUBGROUP_IDS）例外：订它就是要生肉，加白名单等于拒收全部。
            "mustContain": ONE_SHOT_MUST_CONTAIN if one_shot else (
                            GROUP_FILTER.get(resolved["subgroup"])
                            or ("" if resolved["subgroup"] in RAW_SUBGROUP_IDS
                                else CJK_SUB_REQUIRED)),
            # 主人在卡片上给这番这个组设过的关键词（换组再换回来、规则重建都认）。
            "keyword": custom_keyword(s["bgm_id"], resolved["subgroup"]),
            "confidence": resolved["confidence"],
            "feed": feed_url(mid, resolved["subgroup"])
            if mid and resolved["subgroup"]
            else None,
            # qB RSS tree nests by backslash; "/" would create a flat item.
            "feed_path": f"{show_season}\\{resolved['mikan_title']}"
            if resolved.get("mikan_title")
            else None,
        }
        if backlog_before:
            entry["backlog_before"] = backlog_before
        plan.append(entry)
        if verbose:
            tag = "+" if entry["include"] else "-"
            print(
                f"  {tag} {proposed!r:40} bgm={s['bgm_id']:<7} "
                f"mikan={mid} grp={entry['subgroup_name']} "
                f"[{resolved['confidence']}] {flag}"
            )
    # 宽限状态兜底清理：已不在在看列表的番不再计时。
    if GRACE_HOURS > 0:
        grace = load_grace()
        stale = [k for k in grace if k not in {str(s["bgm_id"]) for s in shows}]
        if stale:
            for k in stale:
                grace.pop(k, None)
            save_grace(grace)
    return plan


def cmd_plan(args):
    season = args.season or current_season()
    plan = build_plan(args.user, season)
    PLAN_PATH.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    n_inc = sum(1 for e in plan if e["include"])
    print(f"\n# wrote {PLAN_PATH}  ({n_inc} to add, {len(plan) - n_inc} skipped)")
    print("# Review/edit 'name' and 'subgroup'/'mustContain', then run: apply")


def _subscribed_event_keys() -> set[tuple]:
    """(bgm_id, group) pairs that already have a show.subscribed event on file.

    The events log itself is the dedup window (~30 days / last 500 entries, see
    _prune_events): a rebuild of the same rule — qB hiccup, a mistaken teardown —
    must not repeat the card, while a genuine re-subscribe after the log rolls
    over may fire again."""
    keys = set()
    for ev in load_events().get("events", []):
        if ev.get("kind") != "show.subscribed":
            continue
        p = ev.get("params") or {}
        if p.get("bgm_id"):
            keys.add((p["bgm_id"], p.get("group")))
    return keys


def apply_entries(to_add: list[dict], cookie: str | None, dry_run: bool,
                  *, ctx: "SyncContext | None" = None) -> None:
    print(f"applying {len(to_add)} rules...")
    seen_subs = _subscribed_event_keys() if not dry_run else set()
    promoted = ctx.promoted_this_run if ctx else set()
    for e in to_add:
        mapped, reserved = maps.ids()
        if e.get("bgm_id") in mapped or e.get("mikan_id") in reserved:
            continue
        name = e["name"]
        season = e["season"]
        feed = feed_url(e["mikan_id"], e["subgroup"])  # rebuild from possibly-edited ids
        feed_path = e.get("feed_path") or f"{season}\\Mikan Project - {name}"
        if dry_run:
            rd = make_rule_def(name, season, feed, e.get("mustContain", ""),
                                keyword=e.get("keyword", ""))
            print(f"  [dry] folder {feed_path.rsplit(chr(92), 1)[0]}")
            print(f"  [dry] feed  {feed_path}")
            print(f"  [dry] rule  {name} -> {rd['savePath']}  ({feed})")
            print(f"  [dry] mikan subscribe {e['mikan_id']}/{e['subgroup']}")
            continue
        qb_ensure_rss_folder(feed_path)  # qB 5.x won't auto-create the season folder
        try:
            qb_post("/api/v2/rss/addFeed", {"url": feed, "path": feed_path})
        except Exception as ex:  # noqa: BLE001
            # addFeed 常见 409：URL 已订阅（良性）——校验 feed 是否真的存在再决定。
            # 若确实缺失，绝不建规则：否则会留下"有规则没 feed"的空壳，且下轮
            # sync 因规则存在而永久跳过，坏状态静默固化。跳过 -> 下轮自动重试。
            if feed in rss_feed_paths():
                print(f"  ~ addFeed {name}: {ex} (feed already present, binding rule)")
            else:
                print(f"  ! addFeed {name}: {ex} — SKIP rule (feed missing, would orphan)")
                continue
        rule_def = make_rule_def(name, season, feed, e.get("mustContain", ""),
                                keyword=e.get("keyword", ""))
        if e.get("backlog_before"):
            try:
                ready = mark_backlog_read(feed, e["backlog_before"])
            except Exception as ex:  # noqa: BLE001
                print(f"     ! backlog cut failed: {ex}")
                ready = False
            if not ready:
                print(f"  ~ {name}: borrowed feed not ready, rule waits for the next pass")
                continue
        try:
            qb_post(
                "/api/v2/rss/setRule",
                {"ruleName": name, "ruleDef": json.dumps(rule_def)},
            )
            print(f"  ok  {name} -> {rule_def['savePath']}")
            if e.get("bgm_id"):
                try:
                    record_rule_owner(rule_def["savePath"], int(e["bgm_id"]))
                except Exception:  # noqa: BLE001
                    pass
            if ctx:
                ctx.created_this_run.add(name)
            # 规则真正落到 qB 才算订阅成功。此外两道闸：premiere 本轮促升的番，
            # 开播卡已带「已自动订阅」字样，不再另发一张订阅卡；events 里已有同
            # (bgm_id, 组) 的订阅事件（如误删规则后重建）也不重发。
            bid = e.get("bgm_id")
            if bid and int(bid) in promoted:
                print(f"     ~ premiere card already says auto-subscribed — no separate event")
            elif bid and (bid, e.get("subgroup_name")) in seen_subs:
                print(f"     ~ subscribed event already on file (bgm {bid}) — not repeating")
            else:
                add_event("show.subscribed", {
                    "title": name,
                    "bgm_id": bid,
                    "group": e.get("subgroup_name"),
                })
                if bid:
                    seen_subs.add((bid, e.get("subgroup_name")))
        except Exception as ex:  # noqa: BLE001
            print(f"  ! setRule {name}: {ex}")
        if cookie:
            try:
                mikan_subscribe(cookie, e["mikan_id"], e["subgroup"], why=name)
                print(f"     mikan subscribe {e['mikan_id']}/{e['subgroup']}: ok")
            except Exception as ex:  # noqa: BLE001
                print(f"     ! mikan subscribe {e['mikan_id']}/{e['subgroup']} 排队待办: {ex}")


# --------------------------------------------------------------------------- #
# Manual resolve: panel pastes a mikan link on an unmatched show's banner
# --------------------------------------------------------------------------- #
def load_manual_imports() -> dict[str, dict]:
    """infohash(lower) -> {bgm_id, name, season, url, added_at}, {} if absent."""
    if not MANUAL_IMPORTS_PATH.exists():
        return {}
    try:
        return json.loads(MANUAL_IMPORTS_PATH.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def save_manual_imports(items: dict[str, dict]) -> None:
    tmp = MANUAL_IMPORTS_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, MANUAL_IMPORTS_PATH)


_EPISODE_URL_RE = re.compile(r"mikanani\.me/Home/Episode/([0-9a-fA-F]{40})")
_BANGUMI_URL_RE = re.compile(r"mikanani\.me/Home/Bangumi/(\d+)")
_MAGNET_RE = re.compile(r"^magnet:\?xt=urn:btih:([0-9a-zA-Z]{32,40})", re.I)


def parse_manual_url(url: str) -> tuple[str, str]:
    """Classify a pasted link -> ('episode', infohash) | ('bangumi', id) | ('magnet', uri).

    Raises ValueError for anything else — the caller turns that into a 400 the
    panel can phrase, so a stray Netflix link never reaches qB.
    """
    url = url.strip()
    m = _EPISODE_URL_RE.search(url)
    if m:
        return "episode", m.group(1).lower()
    m = _BANGUMI_URL_RE.search(url)
    if m:
        return "bangumi", m.group(1)
    if _MAGNET_RE.match(url):
        return "magnet", url
    raise ValueError("not a mikan Episode/Bangumi link or magnet URI")


def drop_manual_imports(bgm_id: int, keep: str | None, notes: list[str]) -> int:
    """Delete this show's earlier one-shot imports (torrent, files, mirror links and
    ledger entry) except `keep`. Backs the panel's "replace source" box: the old
    release is thrown out only after the new one was accepted, so a bad paste can
    never leave the show with nothing. A qB failure keeps that ledger entry."""
    imports = load_manual_imports()
    old = [h for h, v in imports.items()
           if v.get("bgm_id") == bgm_id and h.lower() != (keep or "").lower()]
    dropped = 0
    for h in old:
        try:
            infos = qb_get_json(f"/api/v2/torrents/info?hashes={h}")
            if infos:
                t = infos[0]
                qb_post("/api/v2/torrents/delete", {"hashes": t["hash"], "deleteFiles": "true"})
                names = {t["name"], Path(t.get("content_path") or "").name} - {""}
                mirror_unlink(t.get("save_path") or "", names)
                notes.append(f"removed old source: {t['name']}")
        except Exception as ex:  # noqa: BLE001
            notes.append(f"could not remove old source {h[:8]}: {ex}")
            continue
        imports.pop(h, None)
        dropped += 1
    if dropped:
        save_manual_imports(imports)
        add_event("show.import_replaced", {"bgm_id": bgm_id, "dropped": dropped})
    return dropped


def manual_resolve(user: str, bgm_id: int, url: str, *,
                   token: str | None = None, cookie: str | None = None,
                   replace: bool = False) -> dict:
    """Resolve one unmatched show from a pasted link — the banner's escape hatch.

    Two legs, both ending in the SAME downstream treatment a normal new-season
    show gets (folder conventions, Jellyfin mirror, pause->mark-watched,
    autocomplete):

      * link (or its episode page's backlink) names a mikan bangumi
          -> persist the bgm->mikan override, then subscribe through the normal
             pipeline (feed + rule + mikan sub + show.subscribed event);
      * episode page has NO bangumi backlink (one-shot release: 冷番补完-style
          movie/special) -> feed the magnet straight to qB under the rule-style
          save path and record it in manual_imports.json so mark-watched/jfhook
          can claim it back to this bgm subject without a rule.

    A pasted Episode link always adds its own magnet even when a subscription is
    also created: the user picked that exact release, and the rule's group
    filter may never match it.

    With replace=True the show's earlier one-shot imports are deleted once the new
    source is in (see drop_manual_imports).
    """
    kind, val = parse_manual_url(url)
    d = json.loads(
        http_get(f"{BGM_API}/v0/subjects/{bgm_id}", retries=2).decode("utf-8", "replace")
    )
    show = {
        "bgm_id": bgm_id,
        "name": d.get("name") or "",
        "name_cn": d.get("name_cn") or "",
        "date": d.get("date") or "",
    }
    season = season_of(show["date"]) or current_season()
    # Same folder naming build_plan proposes, so a manual rule/import and a later
    # normal sync agree on the name and never fork a second folder or rule.
    name = clean_name(bgm_english_alias(bgm_id) or show["name_cn"] or show["name"])
    notes: list[str] = []

    mikan_id: int | None = None
    magnet: str | None = None
    ep_hash: str | None = None
    if kind == "bangumi":
        mikan_id = int(val)
    elif kind == "episode":
        ep_hash = val
        info = mikan_episode_info(val)
        magnet = info["magnet"]
        mikan_id = info["mikan_id"]
        if mikan_id is None:
            notes.append("episode page has no bangumi backlink, one-shot import only")
    else:
        magnet = val
        ep_hash = _MAGNET_RE.match(val).group(1)
        if len(ep_hash) == 32:
            # Base32 infohash: qB reports hashes as 40-char hex, and the ledger
            # is keyed by what qB reports — store the same alphabet or the
            # claim-back lookup never matches.
            try:
                ep_hash = base64.b32decode(ep_hash.upper()).hex()
            except Exception:  # noqa: BLE001 — malformed base32: keep verbatim
                pass
        ep_hash = ep_hash.lower()

    subscribed = False
    bound = False
    group_name = None
    if mikan_id is not None:
        info = mikan_bangumi_info(mikan_id)
        linked = info["bgm_id"]
        if linked and linked != bgm_id:
            # Same posture as the override tier in resolve_show: warn, obey.
            notes.append(f"mikan page links bgm {linked}, not {bgm_id}; proceeding as told")
        save_mikan_override(bgm_id, mikan_id)
        bound = True
        subgroup = pick_subgroup(info["subgroups"])
        rules = existing_rules()
        ruled_feeds = {
            int(m.group(1))
            for rdef in rules.values()
            for f in rdef.get("affectedFeeds", [])
            if (m := re.search(r"bangumiId=(\d+)", f))
        }
        if mikan_id in ruled_feeds or name.strip().lower() in {
            rn.strip().lower() for rn in rules
        }:
            notes.append("rule already exists; override saved, nothing to subscribe")
        elif subgroup is None:
            notes.append("mikan page lists no subgroups; override saved, next sync retries")
        else:
            entry = {
                "name": name,
                "season": season,
                "bgm_id": bgm_id,
                "mikan_id": mikan_id,
                "subgroup": subgroup,
                "subgroup_name": GROUP_NAME.get(subgroup, f"subgroup {subgroup}"),
                # Same rule as build_plan: the raw bucket must not get the CJK
                # whitelist, or qB rejects every raw release it exists to fetch.
                "mustContain": (GROUP_FILTER.get(subgroup)
                                or ("" if subgroup in RAW_SUBGROUP_IDS
                                    else CJK_SUB_REQUIRED)),
                "keyword": custom_keyword(bgm_id, subgroup),
                "feed_path": f"{season}\\{info['title']}",
            }
            apply_entries([entry], cookie, False)
            # apply_entries reports failures by printing, not raising (addFeed
            # trouble skips the rule on purpose) — so confirm the rule actually
            # landed before telling the panel "subscribed".
            if name in existing_rules():
                subscribed = True
                group_name = entry["subgroup_name"]
            else:
                notes.append("rule did not land (qB feed trouble?), next sync retries")

    imported = False
    if magnet:
        save_fs = f"{BANGUMI_LIBRARY}\\{season}\\{name}".replace("\\", "/")
        try:
            qb_add_magnet(magnet, save_fs, season)
        except Exception as ex:  # noqa: BLE001
            # qB answers "Fails." for a torrent it already has (the user added it
            # by hand earlier). Their intent — track THIS torrent as THIS show —
            # still stands, so claim it in the ledger anyway; anything else
            # (qB down, bad magnet) stays fatal.
            already = []
            try:
                already = qb_get_json(f"/api/v2/torrents/info?hashes={ep_hash}")
            except Exception:  # noqa: BLE001
                pass
            if not already:
                raise
            notes.append(f"torrent already in qB, claimed it for this show ({ex})")
        imports = load_manual_imports()
        imports[(ep_hash or "").lower()] = {
            "bgm_id": bgm_id,
            "name": name,
            "season": season,
            "url": url,
            "added_at": datetime.datetime.now().isoformat(timespec="seconds"),
        }
        save_manual_imports(imports)
        add_event("show.imported", {"title": name, "bgm_id": bgm_id, "hash": ep_hash})
        imported = True

    # An override on file IS a resolution even when there was nothing left to
    # subscribe (rule already there) — the banner's whole question is answered.
    resolved = subscribed or imported or bound
    if resolved and replace:
        drop_manual_imports(bgm_id, ep_hash if imported else None, notes)

    # 想看 -> 在看, same promotion premiere-watch does: the show is under
    # management now, so the watching pipeline (and autocomplete) owns it.
    if resolved and token:
        try:
            if bgm_collection_type(user, bgm_id) == 1:
                bgm_set_collection_type(token, bgm_id, 3)
                notes.append("promoted 想看 -> 在看")
        except Exception as ex:  # noqa: BLE001
            notes.append(f"promote failed: {ex}")

    # Clear the banner entry immediately — scan_unresolved would only do it on
    # the daemon's next pass (<=5 min), and the user is looking at the panel now.
    if resolved:
        remaining = [e for e in load_unresolved() if e.get("bgm_id") != bgm_id]
        save_unresolved(remaining)

    return {
        "ok": resolved,
        "subscribed": subscribed,
        "imported": imported,
        "group": group_name,
        "title": show["name_cn"] or show["name"],
        "season": season,
        "notes": notes,
    }


def cmd_resolve(args):
    r = manual_resolve(args.user, args.bgm_id, args.url,
                       token=bgm_token(args), cookie=mikan_cookie(args))
    print(json.dumps(r, ensure_ascii=False, indent=2))
    if not r["ok"]:
        sys.exit(1)


def cmd_apply(args):
    if not PLAN_PATH.exists():
        sys.exit("no plan.json — run `plan` first")
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    to_add = [e for e in plan if e.get("include") and e.get("feed") and e.get("name")]
    if not to_add:
        print("nothing to add (no included entries with a feed)")
        return
    apply_entries(to_add, mikan_cookie(args), args.dry_run)


def rule_mikan_id(rdef: dict) -> int | None:
    """The mikan bangumiId a rule's feed points at (None for a non-mikan rule)."""
    for f in rdef.get("affectedFeeds", []):
        m = re.search(r"bangumiId=(\d+)", f)
        if m:
            return int(m.group(1))
    return None


def rule_subgroup_id(rdef: dict) -> int | None:
    """The mikan subgroupid a rule's feed points at (None for a non-mikan rule)."""
    for f in rdef.get("affectedFeeds", []):
        m = re.search(r"subgroupid=(\d+)", f)
        if m:
            return int(m.group(1))
    return None


def rule_wants_raw(rdef: dict | None) -> bool:
    """Is this rule subscribed to mikan's raw bucket? -> raw defenses stand down."""
    return bool(rdef) and rule_subgroup_id(rdef) in RAW_SUBGROUP_IDS


def rule_bgm_id(rdef: dict, cache: dict[int, int | None]) -> int | None:
    for f in rdef.get("affectedFeeds", []):
        m = re.search(r"bangumiId=(\d+)", f)
        if not m:
            continue
        mid = int(m.group(1))
        if mid not in cache:
            try:
                cache[mid] = mikan_bangumi_info(mid)["bgm_id"]
            except Exception:  # noqa: BLE001
                continue                      # an outage is not an answer: ask again next time
        if cache[mid]:
            return cache[mid]
    return None


def qb_torrents_under(save_path_bs: str) -> list[dict]:
    """qB torrents saved under the given X:\\... folder."""
    norm = save_path_bs.replace("\\", "/").rstrip("/").lower()
    out = []
    for t in qb_get_json("/api/v2/torrents/info"):
        sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
        cp = (t.get("content_path") or "").replace("\\", "/").lower()
        if sp == norm or cp.startswith(norm + "/"):
            out.append(t)
    return out


def remove_empty_dir(save_path: str, *, retries: int = 15, delay: float = 1.0) -> None:
    """Remove a show's folder once it is empty.

    qB deletes files asynchronously, so right after a delete the folder may
    still hold files; retry until it is empty (or we give up). Logs the result
    so unattended runs leave a trace in sync.log.
    """
    if not save_path:
        return
    p = Path(save_path)
    for _ in range(retries):
        if not p.is_dir():
            return  # gone already (e.g. qB removed it with the files)
        try:
            if not any(p.iterdir()):
                p.rmdir()
                print(f"     removed empty folder {save_path}")
                return
        except Exception as ex:  # noqa: BLE001
            print(f"     ! could not remove folder {save_path}: {ex}")
            return
        time.sleep(delay)
    print(f"     ! folder still not empty after {retries}s, left in place: {save_path}")


def remove_subscription(
    rname, rdef, feed_paths, cookie, *, delete_files: bool, unsubscribe_mikan: bool = True
) -> None:
    """Tear down one show's qB rule + feed; optionally mikan sub and local files."""
    if maps.ids()[1].intersection(_feed_mikan_ids(rdef)):
        return
    if delete_files:
        save_path = rdef.get("savePath", "")
        torrents = qb_torrents_under(save_path) if save_path else []
        # The mirror holds hardlinks, so a deleted file whose link survives keeps its
        # data on disk and its episode in Jellyfin. mirror_prune_orphan_files cannot
        # catch it: it skips a show with no source videos left, which is exactly
        # what a teardown leaves. Name every file now, unlink them after.
        names = {f for _r, _d, fs in os.walk(save_path) for f in fs} if save_path else set()
        if torrents:
            hashes = "|".join(t["hash"] for t in torrents)
            try:
                qb_post(
                    "/api/v2/torrents/delete",
                    {"hashes": hashes, "deleteFiles": "true"},
                )
                print(f"     deleted {len(torrents)} torrent(s) + files under {save_path}")
            except Exception as ex:  # noqa: BLE001
                print(f"     ! torrent delete failed: {ex}")
        remove_empty_dir(save_path)
        if names and mirror_unlink(save_path, names):
            try:
                twin = Path(JELLYFIN_MIRROR) / Path(save_path).relative_to(BANGUMI_LIBRARY)
                for d in sorted((p for p in twin.rglob("*") if p.is_dir()), key=lambda p: -len(p.parts)):
                    if not any(d.iterdir()):
                        d.rmdir()
                if twin.is_dir() and not any(twin.iterdir()):
                    twin.rmdir()
            except (OSError, ValueError):
                pass
            try:
                _jellyfin_refresh()
            except Exception:  # noqa: BLE001
                pass
    try:
        qb_post("/api/v2/rss/removeRule", {"ruleName": rname})
    except Exception as ex:  # noqa: BLE001
        print(f"  ! removeRule {rname}: {ex}")
    for f in rdef.get("affectedFeeds", []):
        path = feed_paths.get(f)
        if path:
            try:
                qb_post("/api/v2/rss/removeItem", {"path": path})
            except Exception as ex:  # noqa: BLE001
                print(f"  ! removeItem {path}: {ex}")
        if cookie and unsubscribe_mikan:
            mm = re.search(r"bangumiId=(\d+)&subgroupid=(\d+)", f)
            if mm:
                try:
                    mikan_unsubscribe(cookie, int(mm.group(1)), int(mm.group(2)), why=rname)
                except Exception as ex:  # noqa: BLE001
                    print(f"     ! mikan unsubscribe 排队待办: {ex}")
    print(f"  ok removed {rname}")


def reconcile_removed(
    user: str, cookie: str | None, dry_run: bool, purge_dropped: bool,
    *, ctx: "SyncContext | None" = None,
) -> None:
    """Tear down rules whose show left 在看.

    - 看过 (type 2): remove qB rule+feed only. KEEP mikan sub + local files.
    - 抛弃 (type 5): remove qB rule+feed, unsubscribe mikan, DELETE torrents, files
      and mirror links (2026-10-11: a dropped show is not to be kept on disk;
      2026-11-30: nor kept on mikan. config drop_deletes_files=false keeps the
      files, the mikan sub goes either way).
    - 未收藏 / 取消收藏 (type none): unsubscribe mikan + DELETE files (if purge_dropped).
    - 想看 / 搁置 (type 1 / 4): conservatively KEEP everything (might resume).
    - Any status, show not premiered yet and nothing released by a fansub (先行
      counts): remove qB rule+feed only (mikan sub and files stay). build_plan
      makes the rule again once a release is out.
    """
    ctx = ctx or SyncContext(user)
    rules = ctx.rules()
    feed_paths = ctx.feed_paths()
    print(f"# checking {len(rules)} rules against bgm status (user {user})")

    rule_only, dropped, purge, unaired = [], [], [], []
    season_cache = ctx.season
    span_cache = ctx.span
    reserved = maps.ids()[1]
    for rname, rdef in rules.items():
        if reserved.intersection(_feed_mikan_ids(rdef)):
            continue
        if rname in ctx.created_this_run:
            # A rule THIS pass's apply just created is never a teardown candidate: the
            # reverse map can still answer with a sibling cour's bgm id in the same
            # round it was seeded, and acting on that would delete what we just built
            # (then next round rebuilds it and re-fires the subscribed event — a loop).
            print(f"     {rname}: 本轮新建 -> keep")
            continue
        bgm_id = ctx.rule_bgm_id_of(rdef)
        if not bgm_id:
            print(f"  ?  {rname}: could not resolve bgm id (skip)")
            continue
        sea = bgm_subject_season(bgm_id, season_cache)
        if sea is _NO_ANSWER:
            # Unknown cour reads as "current" below, which would put an old show that
            # is meant to be hands-off in front of the teardown branches. bgm being
            # unreachable is not evidence about the show — do nothing this round.
            print(f"  ?  {rname}: bgm 未响应，季度无法判定 -> 跳过（不增不删不删文件）")
            continue
        if (sea is not None and sea < SKIP_BEFORE_SEASON
                and bgm_id not in PIN_CURRENT_BGM_IDS
                and not cour_still_airing(bgm_id, sea, span_cache)):
            print(f"     {rname}: 旧番 {sea} -> 跳过（手动管理，不增不删不删文件）")
            continue
        pdate = show_premiere_date(bgm_id, "", span_cache)
        if pdate and datetime.date.today().isoformat() < pdate and not any(
                "bangumiId=" in f and feed_released(f)
                for f in rdef.get("affectedFeeds", [])):
            unaired.append((rname, rdef))
            print(f"  -  {rname}: 未开播 ({pdate}) -> 删 qB 规则 + RSS，开播后重建")
            continue
        # 收藏类型：overlay（本轮 autocomplete 刚标的看过）优先，其次在看列表命中即 3，
        # 只有真正离开在看的番才付一次逐个查询 —— 严格比原来「每条规则都查」调用更少。
        ctype = ctx.collection_type_of(bgm_id)
        if ctype is _NO_ANSWER:
            # The teardown branch below keys off "not collected", and bgm reports that
            # by 404. Anything else — 5xx, a timeout — is not bgm saying the show left
            # the collection, and acting on it would unsubscribe and delete files for a
            # show that is merely unreachable.
            print(f"  ?  {rname}: bgm 未响应，收藏状态无法确认 -> 跳过（不增不删不删文件）")
            continue
        if ctype == 3:
            print(f"     {rname}: 在看 -> keep")
        elif ctype in (2, 5) or ctype is None:
            # Teardown verdicts must clear the split-cour guard first: the reverse
            # lookup may have landed on the finished half of a split cour while the
            # airing half — same mikan entry, different bgm subject — is 在看.
            sib = ctx.watching_sibling_of(rdef, bgm_id)
            if sib is not None:
                print(f"     {rname}: 分割季同源条目 bgm={sib} 在看 -> keep")
            elif ctype == 5:
                dropped.append((rname, rdef))
                files = "种子 + 本地文件 + 镜像" if DROP_DELETES_FILES else "保留本地文件"
                print(f"  X  {rname}: 抛弃 -> 删 qB 规则 + 退订 mikan，{files}")
            elif ctype == 2:
                rule_only.append((rname, rdef))
                print(f"  -  {rname}: 看过 -> 删 qB 规则，保留 mikan 订阅 + 本地文件")
            else:
                purge.append((rname, rdef))
                act = "unsubscribe mikan + DELETE files" if purge_dropped else "unsubscribe mikan (files kept)"
                print(f"  X  {rname}: 未收藏 -> {act}")
        else:  # 1 想看, 4 搁置
            label = {1: "想看", 4: "搁置"}.get(ctype, str(ctype))
            print(f"     {rname}: {label} -> keep (may resume)")

    if not rule_only and not dropped and not purge and not unaired:
        print("\n# nothing to reconcile")
        return
    if dry_run:
        print(
            f"\n# [dry-run] rule_only(keep mikan+files)={len(rule_only)} "
            f"dropped(抛弃, unsubscribe + delete files={DROP_DELETES_FILES})={len(dropped)} "
            f"purge(未收藏)={len(purge)} (delete files={purge_dropped}) "
            f"unaired(rule+feed only)={len(unaired)}"
        )
        return
    for rname, rdef in unaired:
        remove_subscription(
            rname, rdef, feed_paths, cookie, delete_files=False, unsubscribe_mikan=False
        )
    owners = load_rule_owners()
    for rname, rdef in rule_only:
        # The rule is what says whose the files are. Without it nothing could stop
        # an episode of this show that starts seeding again.
        sp = rdef.get("savePath", "")
        if sp and _norm_save_path(sp) not in owners:
            record_rule_owner(sp, ctx.rule_bgm_id_of(rdef))
        remove_subscription(
            rname, rdef, feed_paths, cookie, delete_files=False, unsubscribe_mikan=False
        )
    for rname, rdef in dropped:
        remove_subscription(
            rname, rdef, feed_paths, cookie, delete_files=DROP_DELETES_FILES,
            unsubscribe_mikan=True,
        )
    for rname, rdef in purge:
        remove_subscription(rname, rdef, feed_paths, cookie, delete_files=purge_dropped)
    prune_empty_rss_folders()


def retire_one_shot_rules(ctx: "SyncContext", cookie: str | None, *,
                          dry_run: bool = False) -> int:
    """Take down the rule of a movie or season pack once its torrent is in qB.

    One release is all such a show needs. The torrents go into the import
    ledger, which lets mark-watched, jfhook and the sweeps claim them without a
    rule and keeps build_plan from making the rule again. Then the rule, the
    feed and the mikan subscription are removed. Files and seeding stay.
    """
    rules = ctx.rules()
    if not rules:
        return 0
    torrents = qb_get_json("/api/v2/torrents/info")
    feed_paths = ctx.feed_paths()
    n = 0
    reserved = maps.ids()[1]
    for rname, rdef in rules.items():
        if reserved.intersection(_feed_mikan_ids(rdef)):
            continue
        # Only a rule made as a one-shot asks for 简 alone. The owner check by
        # itself is not enough: STEEL BALL RUN's rule sits on 第一赛段's page,
        # a one-episode subject, and was taken down as if it were a movie.
        if not is_one_shot_filter(rdef.get("mustContain")):
            continue
        bgm_id = ctx.rule_bgm_id_of(rdef)
        if not bgm_id:
            continue
        is_one, settled = one_shot_verdict(bgm_id, ctx.span)
        if not is_one or not settled:
            continue  # taking down a subscription waits for the model when the rules only guessed
        sp = (rdef.get("savePath") or "").replace("\\", "/").rstrip("/").lower()
        got = [t for t in torrents
               if (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower() == sp]
        if not got:
            continue
        print(f"  one-shot: {rname} 已下到 {len(got)} 个种子 -> 删规则 + RSS + mikan 订阅，留文件与做种")
        if dry_run:
            n += 1
            continue
        imports = load_manual_imports()
        m = _COUR_IN_PATH_RE.search(sp + "/")
        for t in got:
            imports[t["hash"].lower()] = {
                "bgm_id": int(bgm_id),
                "name": rname,
                "season": m.group(1) if m else "",
                "url": "",
                "one_shot": True,
                "added_at": datetime.datetime.now().isoformat(timespec="seconds"),
            }
        save_manual_imports(imports)
        remove_subscription(rname, rdef, feed_paths, cookie,
                            delete_files=False, unsubscribe_mikan=True)
        n += 1
    if n and not dry_run:
        ctx.invalidate_rules()
        prune_empty_rss_folders()
    return n


def prune_empty_rss_folders() -> None:
    """Remove cour folders left empty in the qB RSS tree after a teardown."""
    try:
        tree = qb_get_json("/api/v2/rss/items?withData=false")
    except Exception:  # noqa: BLE001
        return
    for k, v in tree.items():
        if isinstance(v, dict) and "url" not in v and not v:
            try:
                qb_post("/api/v2/rss/removeItem", {"path": k})
                print(f"  ok removed empty RSS folder {k}")
            except Exception as ex:  # noqa: BLE001
                print(f"  ! removeItem {k}: {ex}")


def cmd_prune(args):
    reconcile_removed(
        args.user, mikan_cookie(args), args.dry_run, purge_dropped=args.purge_files
    )


# --------------------------------------------------------------------------- #
# mark-watched: a torrent the user pauses (seeding -> stoppedUP) => 看过 on bgm
# --------------------------------------------------------------------------- #
# qB upload states that count as "actively seeding" (i.e. NOT user-paused).
_SEEDING_STATES = {
    "uploading", "stalledUP", "forcedUP", "queuedUP", "checkingUP", "moving",
}
# Completed-and-stopped states across qB versions (5.x: stopped*, 4.x: paused*).
_STOPPED_UP_STATES = {"stoppedUP", "pausedUP"}


def load_seed_states() -> dict[str, str]:
    if SEED_STATES_PATH.exists():
        try:
            return json.loads(SEED_STATES_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            return {}
    return {}


def save_seed_states(states: dict[str, str]) -> None:
    SEED_STATES_PATH.write_text(
        json.dumps(states, ensure_ascii=False, indent=0), encoding="utf-8"
    )


def _note_stopped_by_us(hashes: list[str]) -> None:
    """Tell mark-watched that these were stopped by the program, not by the user."""
    states = load_seed_states()
    if not states:
        return                                 # no baseline yet: the first pass records it
    states.update({h: "stoppedUP" for h in hashes if h in states})
    save_seed_states(states)


def rules_by_savepath(rules: dict) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for rdef in rules.values():
        sp = (rdef.get("savePath") or "").replace("\\", "/").rstrip("/").lower()
        if sp:
            out[sp] = rdef
    return out


def _subjects_resolved_onto(mikan_id: int) -> list[int]:
    """bgm subjects the pipeline itself resolved onto this mikan entry.

    The resolve cache is written from the *user's* 在看 list outwards ("this
    subject subscribes to that feed"), which is the opposite direction from
    rule_bgm_id, which reads the bgm id the mikan page declares. For an ordinary
    show the two agree. For a split cour they cannot: one mikan entry carries
    the whole run, its page names the first subject, and the half being watched
    now is a second subject bgm created separately.
    """
    out: list[int] = []
    try:
        for key, val in load_resolve_cache().items():
            mid = val.get("mikan_id")
            if mid and int(mid) == int(mikan_id):
                out.append(int(key))
    except Exception:  # noqa: BLE001
        pass
    return out


def _feed_mikan_ids(rdef: dict) -> list[int]:
    """Every mikan entry a rule's feeds point at, in order, deduplicated.

    A split cour puts two on one rule — the earlier half's, which names the
    subject rule_bgm_id answers with, and the later half's, which is where new
    episodes actually appear. Looking only at the first would miss the subject
    the continuation is trying to reach; looking only at the last would lose the
    offset. Both are needed, so both are returned.
    """
    out: list[int] = []
    for f in rdef.get("affectedFeeds", []):
        m = re.search(r"bangumiId=(\d+)", f)
        if m and int(m.group(1)) not in out:
            out.append(int(m.group(1)))
    return out


def split_cour_continuation(rdef: dict | None, head_id: int, ep: int,
                            ep_cache: dict, span_cache: dict | None):
    """(subject, episode_id) for an episode number that runs on past a split cour.

    A fansub numbers a season straight through. bgm splits that season into two
    subjects, and the second one starts again at episode 1 — so "第四季 - 13"
    exists under neither: not in the first subject, which stopped at 11, and not
    in the second, whose own numbering calls it 2 and whose whole-series `sort`
    calls it 79. Nothing in the filename matches anything in either subject, and
    the episode silently never reaches bangumi.

    The missing quantity is the offset, and it is simply how many main episodes
    the earlier subject had. Applied only when every one of these holds:

      · both subjects resolved onto a mikan entry this rule subscribes to, so
        they really are two halves of one fansub run rather than two shows with
        similar numbering (mikan may file the halves under one entry or two —
        when it opens a second one mid-cour the rule ends up carrying both, and
        the later half is then only reachable through the second feed);
      · the number is not already valid in the later subject (nothing to fix);
      · it *is* valid there once the offset is taken off, and lands at 1 or above;
      · the earlier subject finished broadcasting before the later one began.

    The last one also settles direction. When the mikan page names the *later*
    half instead, no sibling can answer — the resolve cache maps that entry to
    the later subject and nothing else — and the offset has to come from the
    other side: bgm's own 前传 relation names the earlier half, and the episode
    then belongs to this very subject, shifted down by however long that half
    ran. That is the shape mikan leaves behind once it gives a split cour two
    entries (Re:Zero 4th: 3951 「丧失篇」 and 4052 「奪還編」), which is also the
    only shape a show resolved after the split ever has.
    """
    if rdef is None or ep is None:
        return None
    mikan_ids = _feed_mikan_ids(rdef)
    if not mikan_ids:
        return None
    head_eps = bgm_subject_episodes(head_id, ep_cache)
    if ep in head_eps:
        # The earlier subject answers for this number under one of its own two
        # numberings, so it is not a continuation of anything. resolve_torrent_
        # target only calls this once that lookup has already missed, but the
        # rule enforces its own precondition rather than trusting its caller:
        # the halves overlap (both have an episode 5), so a reuse that skipped
        # the check would quietly file episodes against the wrong subject.
        return None
    offset = len(set(head_eps.values()))
    if offset <= 0:
        return None
    span = span_cache if span_cache is not None else {}
    head_span = bgm_episode_span(head_id, span)
    seen: set[int] = {head_id}
    for tail_id in (s for mid in mikan_ids for s in _subjects_resolved_onto(mid)):
        if tail_id in seen:
            continue
        seen.add(tail_id)
        tail_eps = bgm_subject_episodes(tail_id, ep_cache)
        if ep in tail_eps:
            return tail_id, tail_eps[ep]      # numbering already lines up
        shifted = ep - offset
        if shifted < 1 or shifted not in tail_eps:
            continue
        tail_span = bgm_episode_span(tail_id, span)
        head_last, tail_first = head_span.get("last"), tail_span.get("first")
        if not (head_last and tail_first and head_last < tail_first):
            continue                          # not consecutive, or the wrong way round
        print(f"     [split-cour] 第 {ep} 集接到 subject {tail_id} 的第 {shifted} 集"
              f"（前半 subject {head_id} 共 {offset} 集）")
        return tail_id, tail_eps[shifted]

    # No sibling answered: this subject IS the later half, and the offset has to
    # come from its 前传 rather than from another subject on the same feed.
    prev_id = bgm_subject_prequel(head_id)
    if not prev_id:
        return None
    prev_eps = bgm_subject_episodes(prev_id, ep_cache)
    prev_offset = len(set(prev_eps.values()))
    shifted = ep - prev_offset
    if prev_offset <= 0 or shifted < 1 or shifted not in head_eps:
        return None
    prev_span = bgm_episode_span(prev_id, span)
    prev_last, this_first = prev_span.get("last"), head_span.get("first")
    if not (prev_last and this_first and prev_last < this_first):
        return None                           # not consecutive, or the wrong way round
    print(f"     [split-cour] 第 {ep} 集接到 subject {head_id} 自己的第 {shifted} 集"
          f"（前传 subject {prev_id} 共 {prev_offset} 集）")
    return head_id, head_eps[shifted]


def _norm_save_path(p: str | None) -> str:
    return (p or "").replace("\\", "/").rstrip("/").lower()


def load_rule_owners() -> dict[str, int]:
    try:
        d = json.loads(RULE_OWNERS_PATH.read_text(encoding="utf-8"))
        return {str(k): int(v) for k, v in d.items()} if isinstance(d, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def record_rule_owner(save_path: str, bgm_id: int) -> None:
    owners = load_rule_owners()
    key = _norm_save_path(save_path)
    if owners.get(key) == int(bgm_id):
        return
    owners[key] = int(bgm_id)
    tmp = RULE_OWNERS_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(owners, ensure_ascii=False, indent=0), encoding="utf-8")
    os.replace(tmp, RULE_OWNERS_PATH)


def _old_cour_reason(bgm_id: int, season_cache: dict, spans: dict) -> str | None:
    """Why this subject is off-limits (old cour, or bgm not answering), or None."""
    sea = bgm_subject_season(bgm_id, season_cache)
    if sea is _NO_ANSWER:
        return "bgm 未响应，季度无法判定（本轮跳过，下轮重试）"
    if (sea is not None and sea < SKIP_BEFORE_SEASON
            and bgm_id not in PIN_CURRENT_BGM_IDS
            and not cour_still_airing(bgm_id, sea, spans)):
        # A blank span reads as "finished"; when bgm simply didn't answer, the show
        # may still be airing, so this is not yet an old-cour verdict.
        if (spans.get(bgm_id) or {}).get(_SPAN_NO_ANSWER):
            return "bgm 未响应，放送表无法判定（本轮跳过，下轮重试）"
        return f"旧番 {sea} < {SKIP_BEFORE_SEASON}（手动管理）"
    return None


def rule_owner(sp: str, rdef: dict | None, page_id: int | None,
               season_cache: dict, spans: dict) -> int | None:
    """The subject a rule downloads for, when that is not the one its feed names.

    A sequel that mikan files under its prequel's entry (JoJo SBR 2nd & 3rd
    STAGE on 3887, whose page says 第一赛段 551918) gets a rule of its own, in its
    own cour folder, on the prequel's feed. Asking the page who the torrents
    belong to then answers with the prequel, an old cour, and every episode the
    sequel ever downloads is skipped: never stopped after Jellyfin plays it,
    never marked on bgm.

    Rules made from now on are recorded when they are created. For rules that
    predate the ledger the evidence is the resolve cache: when the subject the
    page names is one the red line forbids, and another subject the pipeline
    itself resolved onto the same entry is not, the rule is that one's. An
    ordinary split cour where both halves are current never reaches the
    fallback and keeps going through split_cour_continuation as before.
    """
    owner = load_rule_owners().get(sp)
    if owner:
        return owner
    if rdef is None or not page_id:
        return None
    # A hand-made rule for the old show itself lives in an old cour folder; only a
    # rule filed under a current cour can be the sequel's.
    m = re.search(r"/(\d{4}\.\d{2})/", sp + "/")
    if not m or m.group(1) < SKIP_BEFORE_SEASON:
        return None
    if not _old_cour_reason(page_id, season_cache, spans):
        return None
    folder = m.group(1)
    for mid in _feed_mikan_ids(rdef):
        for sid in _subjects_resolved_onto(mid):
            if sid == page_id or _old_cour_reason(sid, season_cache, spans):
                continue
            # A rule is filed under the cour it was made in, never before the
            # subject it serves began.
            sea = bgm_subject_season(sid, season_cache)
            if isinstance(sea, str) and folder < sea:
                continue
            try:
                record_rule_owner(sp, sid)     # settle it once; no lookup next time
            except Exception:  # noqa: BLE001
                pass
            return sid
    return None


def borrowed_entry_episode(owner: int, page_id: int | None, ep: int | None,
                           ep_cache: dict, spans: dict) -> int | None:
    """bgm episode id of a torrent on a borrowed entry, read as the owner's episode.

    A fansub posting a sequel under the prequel's entry usually keeps that
    entry's count going: Sakurato's SBR 2nd stage starts at [02] because the
    first stage was one long episode, ANi's second cour of a show starts at
    "- 12". Read as the owner's own number that is off by the prequel's length
    and, because the two ranges overlap, it still lands on a real (wrong)
    episode. So the continued count is tried first, provided the prequel had
    finished before the owner began; a group that restarts at 1 falls through
    to the owner's own numbering, and so does a whole-series `sort` number.
    """
    owner_eps = bgm_subject_episodes(owner, ep_cache)
    if ep is None:
        uniq = set(owner_eps.values())
        return uniq.pop() if len(uniq) == 1 else None
    if page_id:
        page_eps = bgm_subject_episodes(page_id, ep_cache)
        offset = len(set(page_eps.values()))
        page_last = bgm_episode_span(page_id, spans).get("last")
        owner_first = bgm_episode_span(owner, spans).get("first")
        shifted = ep - offset
        if (offset > 0 and shifted >= 1 and shifted in owner_eps
                and page_last and owner_first and page_last < owner_first):
            return owner_eps[shifted]
    return owner_eps.get(ep)


_NO_EPISODE_NUMBER = "集数解析失败"


def resolve_torrent_target(
    t: dict,
    rule_by_path: dict[str, dict],
    mikan_cache: dict[int, int | None],
    season_cache: dict[int, str | None],
    ep_cache: dict[int, dict[int, int]],
    span_cache: dict[int, dict] | None = None,
) -> tuple[int | None, int | None, str]:
    """For a paused torrent, find (bgm_subject_id, episode_id, reason).

    reason is a short human string explaining a skip (or 'ok'). Either both ids
    are present (reason 'ok') or both are None.
    """
    mapped = maps.target(sys.modules[__name__], t)
    if mapped is not None:
        return (mapped[0], mapped[2], "ok") if mapped else (None, None, "outside episode map")
    sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
    rdef = rule_by_path.get(sp)
    if rdef is None:
        # Panel-imported one-shots (manual_resolve) have no rule to answer for
        # them — the import ledger claims the hash back to its bgm subject.
        # A finished show's rule is gone too; the owners ledger remembers it.
        mi = load_manual_imports().get((t.get("hash") or "").lower()) or {}
        bgm_id = int(mi.get("bgm_id") or load_rule_owners().get(sp) or 0)
        if not bgm_id:
            return None, None, "无对应 qB 规则（非自动下载的种子）"
    else:
        bgm_id = rule_bgm_id(rdef, mikan_cache)
    if not bgm_id:
        # rule_bgm_id leaves a mikan id it could not fetch out of the cache, so a
        # feed still missing from it means mikan was down, not that it had no answer.
        if rdef is not None and any(
                int(m) not in mikan_cache
                for f in rdef.get("affectedFeeds", [])
                for m in re.findall(r"bangumiId=(\d+)", f)):
            return None, None, "mikan 未响应，bgm id 无法解析（本轮跳过，下轮重试）"
        return None, None, "无法解析 bgm id"
    spans = span_cache if span_cache is not None else {}
    owner = rule_owner(sp, rdef, bgm_id, season_cache, spans)
    if owner and owner != bgm_id:
        # The rule rides on another subject's mikan entry, so the page answered
        # with that subject. The torrents are the owner's, and the red line is
        # the owner's to cross or not.
        why = _old_cour_reason(owner, season_cache, spans)
        if why:
            return None, None, why
        ep = parse_episode(t.get("name", ""))
        eid = borrowed_entry_episode(owner, bgm_id, ep, ep_cache, spans)
        if eid:
            return owner, eid, "ok"
        if ep is None:
            return None, None, _NO_EPISODE_NUMBER
        return None, None, f"集数 {ep} 在 subject {owner} 找不到对应集(ep/sort 都无)"
    why = _old_cour_reason(bgm_id, season_cache, spans)
    if why:
        return None, None, why
    ep = parse_episode(t.get("name", ""))
    eps = bgm_subject_episodes(bgm_id, ep_cache)
    if ep is None:
        # Movie/special names carry no episode number, but a subject with exactly
        # one main-story episode is unambiguous — that episode is the torrent.
        uniq = set(eps.values())
        if len(uniq) == 1:
            return bgm_id, uniq.pop(), "ok"
        return None, None, _NO_EPISODE_NUMBER
    eid = eps.get(ep)
    if not eid:
        # A number that fits neither the subject's own episodes nor its
        # whole-series sort is the signature of a split cour the fansub keeps
        # numbering straight through.
        cont = split_cour_continuation(rdef, bgm_id, ep, ep_cache, span_cache)
        if cont:
            return cont[0], cont[1], "ok"
        return None, None, f"集数 {ep} 在 subject {bgm_id} 找不到对应集(ep/sort 都无)"
    return bgm_id, eid, "ok"


# Skip reasons that can clear up on a later pass (bgm/mikan down or slow). The
# seed state is only one transition deep, so for these the old seeding state is
# saved back instead of the new stopped one, or the mark would never fire again.
_MARK_RETRY_REASONS = ("bgm 未响应", "无法解析 bgm id", "找不到对应集")


def mark_watched_pass(token: str | None, *, ctx: "SyncContext | None" = None,
                      dry_run: bool = False) -> None:
    """Detect torrents the user just paused and mark that episode 看过 on bgm.

    Strictly transition-based: a torrent only fires when it moves from an
    actively-seeding state to stoppedUP/pausedUP *between two passes*. The very
    first pass (no prior state file) only records a baseline and marks nothing,
    so the many torrents already sitting at stoppedUP are never bulk-marked.
    """
    if not token:
        print("# mark-watched: 未配置 bgm_access_token，跳过")
        return
    ctx = ctx or SyncContext("", token)
    try:
        torrents = qb_get_json("/api/v2/torrents/info")
    except Exception as ex:  # noqa: BLE001
        print(f"# mark-watched: 读取 qB 种子失败，跳过：{ex}")
        return
    states_new = {t["hash"]: t.get("state") for t in torrents}
    states_old = load_seed_states()

    if not states_old and not dry_run:
        save_seed_states(states_new)
        print(f"# mark-watched: 首轮建立基线（{len(states_new)} 个种子），本轮不标记")
        return

    rule_by_path = rules_by_savepath(ctx.rules())
    mikan_cache = ctx.rule_bgmid
    season_cache = ctx.season
    span_cache = ctx.span
    ep_cache = ctx.eps

    marked = 0
    for t in torrents:
        h, st = t["hash"], t.get("state")
        prev = states_old.get(h)
        if dry_run:
            # Report on everything currently stopped+complete, ignore transition.
            fired = st in _STOPPED_UP_STATES and t.get("progress", 0) >= 1
        else:
            # Real run: only the seeding -> stopped transition fires.
            fired = (
                st in _STOPPED_UP_STATES
                and prev in _SEEDING_STATES
                and t.get("progress", 0) >= 1
            )
        if not fired:
            continue
        bgm_id, eid, reason = resolve_torrent_target(
            t, rule_by_path, mikan_cache, season_cache, ep_cache, span_cache
        )
        nm = t.get("name", "")[:55]
        if reason != "ok":
            print(f"   [mark] 跳过（{reason}）: {nm}")
            if any(r in reason for r in _MARK_RETRY_REASONS):
                states_new[h] = prev           # keep the transition pending
            continue
        ep = parse_episode(t.get("name", ""))
        if dry_run:
            print(f"   [mark][dry] 会标记 ep{ep} 看过 (subject {bgm_id}): {nm}")
            marked += 1
            continue
        try:
            bgm_mark_episode_watched(token, eid)
            marked += 1
            print(f"   [mark] ✓ ep{ep} 看过 (subject {bgm_id}): {nm}")
        except Exception as ex:  # noqa: BLE001
            print(f"   [mark] ! 标记失败 ep{ep} (subject {bgm_id}): {ex}")
            states_new[h] = prev               # retried next pass

    if dry_run:
        print(f"# mark-watched [dry-run]: 命中 {marked} 个已暂停种子（未写入 bgm，未更新基线）")
    else:
        save_seed_states(states_new)
        print(f"# mark-watched: 标记 {marked} 集看过")


# --------------------------------------------------------------------------- #
# jfhook: Jellyfin「看完一集」-> ① 停该集做种  ② bgm 标该集看过
#         Jellyfin「取消看过」-> ① 恢复该集做种  ② bgm 撤销该集看过
# --------------------------------------------------------------------------- #
# 与 mark-watched 互补、反向：mark 由「用户在 qB 手动暂停」驱动，jfhook 由
# 「Jellyfin 播完/勾选看过」驱动。两者经同一 resolve_torrent_target 收口，
# 因此旧番(< SKIP_BEFORE_SEASON)与 Ancient 在两条链路里都不会被动到。
#
# The undo direction closes the loop: unticking "played" in Jellyfin/Findroid
# used to leave the torrent stopped and bgm still marked watched, with no way
# back except doing both by hand. It is the gentler of the two directions —
# resuming a torrent costs some upload traffic and a bgm mark can be re-applied
# at any time, neither of which is destructive the way deleting a torrent is.
JFHOOK_PORT_DEFAULT = int(CONFIG.get("jfhook_port", 8766))
JFHOOK_REVERSE_ENABLED = bool(CONFIG.get("jfhook_reverse_enabled", True))
# Marking a whole Series played/unplayed in Jellyfin cascades to every episode
# and pushes one webhook per episode. 0 disables the brake (the default: the
# undo direction is recoverable, so a burst is an inconvenience, not damage).
JFHOOK_REVERSE_RATE_LIMIT = int(CONFIG.get("jfhook_reverse_rate_limit_per_min", 0))


def qb_stop(hashes: str) -> None:
    """停止做种：qB 5.x 用 torrents/stop，4.x 回退 torrents/pause。"""
    last = None
    for path in ("/api/v2/torrents/stop", "/api/v2/torrents/pause"):
        try:
            qb_post(path, {"hashes": hashes})
            return
        except Exception as ex:  # noqa: BLE001
            last = ex
    raise RuntimeError(f"stop/pause 均失败：{last}")


def qb_start(hashes: str) -> None:
    """恢复做种：qB 5.x 用 torrents/start，4.x 回退 torrents/resume。"""
    last = None
    for path in ("/api/v2/torrents/start", "/api/v2/torrents/resume"):
        try:
            qb_post(path, {"hashes": hashes})
            return
        except Exception as ex:  # noqa: BLE001
            last = ex
    raise RuntimeError(f"start/resume 均失败：{last}")


def _truthy(v) -> bool:
    return str(v).strip().lower() in ("true", "1", "yes")


def _falsy(v) -> bool:
    """Explicitly false, as opposed to absent.

    The webhook template renders every field, so a key that does not apply to
    this event arrives as "" rather than going missing. Treating that as false
    would make an unrelated UserDataSaved read as "the user unticked watched",
    so only a real negative counts.
    """
    return str(v).strip().lower() in ("false", "0", "no")


def _jf_is_watched_event(p: dict) -> bool:
    """判断这是不是一个「看完一集」事件。

    - PlaybackStop 且 PlayedToCompletion 为真（默认看到 >=90% 算完成）
    - UserDataSaved 且 SaveReason=TogglePlayed 且 Played 为真（在 Jellyfin 里手动勾选看过）
    - UserDataSaved 且 SaveReason=PlaybackFinished 且 Played 为真：Jellyfin 自己判定
      播完、把这集记成已看。它和 PlaybackStop 各发一条，PlaybackStop 丢了（11-30
      第 9 集）时这条是唯一的信号，以前却被当成「忽略」。
    """
    nt = (p.get("NotificationType") or "").strip()
    if nt == "PlaybackStop":
        return _truthy(p.get("PlayedToCompletion"))
    if nt == "UserDataSaved":
        return ((p.get("SaveReason") or "").strip() in ("TogglePlayed", "PlaybackFinished")
                and _truthy(p.get("Played")))
    return False


def _jf_is_unwatched_event(p: dict) -> bool:
    """判断这是不是一个「取消看过」事件（在 Jellyfin/Findroid 里取消勾选）。

    Verified end-to-end against Jellyfin 10.11.11 + Webhook 21.0.0.0: unticking
    an episode delivers NotificationType=UserDataSaved, SaveReason=TogglePlayed,
    Played="False" — a capitalised string, hence the case-folded compare. Only
    UserDataSaved counts; a PlaybackStop that merely fell short of completion is
    someone stopping halfway, not an instruction to undo anything.
    """
    if (p.get("NotificationType") or "").strip() != "UserDataSaved":
        return False
    return ((p.get("SaveReason") or "").strip() == "TogglePlayed"
            and _falsy(p.get("Played")))


_JF_REVERSE_LOCK = threading.Lock()
_JF_REVERSE_HITS: list[float] = []


def _jf_reverse_rate_limited() -> bool:
    """Sliding one-minute window over undo actions; False when the brake is off.

    Served from a ThreadingHTTPServer, so a Series-wide cascade arrives on
    several threads at once and the window needs a lock.
    """
    if JFHOOK_REVERSE_RATE_LIMIT <= 0:
        return False
    now = time.time()
    with _JF_REVERSE_LOCK:
        _JF_REVERSE_HITS[:] = [t for t in _JF_REVERSE_HITS if now - t < 60]
        if len(_JF_REVERSE_HITS) >= JFHOOK_REVERSE_RATE_LIMIT:
            return True
        _JF_REVERSE_HITS.append(now)
    return False


def _jf_path_is_protected(file_path: str) -> bool:
    """Ancient 路径硬闸：路径里出现 Ancient 这一层就整体放行不碰（最优先）。"""
    parts = [seg.strip().lower() for seg in file_path.replace("\\", "/").split("/")]
    return "ancient" in parts


def _base(p: str) -> str:
    return os.path.basename((p or "").replace("\\", "/")).strip().lower()


def _jf_torrent_index(torrents: list[dict]) -> dict[str, dict]:
    """File name (lower case, with extension) -> the torrent that holds it.

    A single-file torrent holds its content_path. A folder torrent holds every
    file under its content_path folder: a pack like "[TV版&完全无修版] … - 08"
    carries "… 08【完全无修版】.mp4" and "… 08【TV版】.mp4", and neither name
    appears anywhere in the torrent's own name.
    """
    idx: dict[str, dict] = {}
    for t in torrents:
        cp = (t.get("content_path") or "").replace("\\", "/")
        if cp and os.path.isdir(cp):
            for root, _dirs, files in os.walk(cp):
                for f in files:
                    idx.setdefault(f.strip().lower(), t)
        elif cp:
            idx.setdefault(_base(cp), t)
    return idx


def _jf_find_torrent(file_path: str, torrents: list[dict],
                     index: dict[str, dict] | None = None) -> dict | None:
    """按文件名把 Jellyfin 播放的那一集对应到 qB 里的种子。

    锚点是文件名：JF 镜像与源是硬链接、文件名一致。完整文件名（含扩展名）先在
    单文件种子和文件夹种子里的文件中找；都没有才退到不比扩展名。旧版先比去掉
    扩展名的名字，包里的「08【完全无修版】.mp4」就被认成了另一个早已停掉的种子
    「08【完全无修版】.mkv」，真正在做种的那个包没人碰。
    """
    target = _base(file_path)
    if not target:
        return None
    if index is None:
        index = _jf_torrent_index(torrents)
    if target in index:
        return index[target]
    tstem = target.rsplit(".", 1)[0]
    for t in torrents:
        nm = (t.get("name") or "").strip().lower()
        if nm == target:
            return t
    for name, t in index.items():
        if name.rsplit(".", 1)[0] == tstem:
            return t
    for t in torrents:
        nm = (t.get("name") or "").strip().lower()
        if nm and nm.rsplit(".", 1)[0] == tstem:
            return t
    return None


# Openings, trailers and the like that a season pack carries beside the episodes.
# Their numbers ("[NCOP][01]") are not episode numbers.
_PACK_EXTRA_RE = re.compile(
    r"(?<![a-z])(?:NCOP|NCED|PV|CM|SP|OVA|OAD|Menu|Trailer|Preview|Creditless)(?![a-z])", re.I)


def _is_pack_extra(file_path: str, t: dict) -> bool:
    """True for a file of a pack that is not one of the show's own episodes.

    A word the torrent's own name carries too ("Show OVA [01-04]") names the
    show, not an extra.
    """
    if "season 00" in file_path.replace("\\", "/").lower().split("/"):
        return True
    of_show = {w.lower() for w in _PACK_EXTRA_RE.findall(t.get("name") or "")}
    return any(w.lower() not in of_show for w in _PACK_EXTRA_RE.findall(_base(file_path)))


def _pack_episodes(t: dict) -> dict[str, int]:
    """File name (lower case) -> episode number, for a torrent that holds
    several episodes. Empty for any other torrent, a folder with two cuts of one
    episode included.
    """
    cp = (t.get("content_path") or "").replace("\\", "/")
    if not (cp and os.path.isdir(cp)):
        return {}
    out: dict[str, int] = {}
    for root, _dirs, files in os.walk(cp):
        parents = tuple(Path(root).relative_to(cp).parts)
        for f in files:
            if not f.lower().endswith(MIRROR_VIDEO_EXT):
                continue
            ep = parse_episode(f)
            if ep is not None and not _is_pack_extra(f"{_mirror_season(parents)}/{f}", t):
                out[f.strip().lower()] = ep
    return out if len(set(out.values())) > 1 else {}


def _jf_resolve_torrent(t: dict, file_path: str, pack: dict[str, int], *caches,
                        ) -> tuple[int | None, int | None, int | None, str]:
    """(episode number, bgm subject, bgm episode, reason) for a played file.

    A torrent normally says which episode it is. A season pack does not: "[NEST]
    Fool Night S01" is twelve episodes, so all twelve were played and not one of
    them reached bgm (2026-12-21). There the played file's own name says it.
    """
    if not pack:
        bgm_id, eid, reason = resolve_torrent_target(t, *caches)
        if reason != _NO_EPISODE_NUMBER:
            return parse_episode(t.get("name", "")), bgm_id, eid, reason
    if _is_pack_extra(file_path, t):
        return None, None, None, "特典，不是本篇"
    own = os.path.basename(file_path.replace("\\", "/"))
    bgm_id, eid, reason = resolve_torrent_target(dict(t, name=own), *caches)
    return parse_episode(own), bgm_id, eid, reason


def _same_episode_torrents(t: dict, torrents: list[dict], ep: int | None = None) -> list[dict]:
    """`t` and every other copy of the same episode in the same save folder.

    A show can carry two releases of one episode (a keyword pick plus the
    group's plain release, or a pack with a TV cut beside the uncut one).
    Watching any copy means the episode is watched, so all of them stop seeding.
    `ep` is the episode where the torrent's own name does not say it.
    """
    if ep is None:
        ep = parse_episode(t.get("name", ""))
    sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
    out = [t]
    if ep is None or not sp:
        return out
    for o in torrents:
        if o.get("hash") == t.get("hash"):
            continue
        osp = (o.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
        if osp == sp and parse_episode(o.get("name", "")) == ep:
            out.append(o)
    return out


def _stop_seeding(torrents: list[dict], tag: str, ep, done: set | None = None) -> None:
    """Stop the seeding ones. `done` collects hashes already stopped this pass:
    several Jellyfin items can point at one torrent (a pack with two cuts)."""
    for o in torrents:
        if o.get("state") not in _SEEDING_STATES or (done is not None and o["hash"] in done):
            continue
        try:
            qb_stop(o["hash"])
            if done is not None:
                done.add(o["hash"])
            print(f"   [{tag}] ✓ 已停做种 ep{ep}: {(o.get('name') or '')[:55]}")
        except Exception as ex:  # noqa: BLE001
            print(f"   [{tag}] ! 停做种失败 ep{ep}: {ex}")


def _jf_item_path(item_id: str) -> str:
    """用 ItemId 反查该项的物理路径——webhook 模板没给 Path 时的兜底。"""
    if not (item_id and JELLYFIN_API_KEY):
        return ""
    try:
        _, dto = _jf_req("GET", f"/Items/{item_id}", params={"fields": "Path"})
        if isinstance(dto, dict) and dto.get("Path"):
            return dto["Path"]
    except Exception:  # noqa: BLE001
        pass
    try:
        uid = _jf_user_id()
        if uid:
            _, dto = _jf_req("GET", f"/Users/{uid}/Items/{item_id}")
            if isinstance(dto, dict) and dto.get("Path"):
                return dto["Path"]
    except Exception:  # noqa: BLE001
        pass
    return ""


def _jf_item_played_now(item_id: str) -> bool | None:
    """Jellyfin's current Played flag for an item; None when it cannot say."""
    uid = _jf_user_id() if item_id and JELLYFIN_API_KEY else None
    if not uid:
        return None
    try:
        _, dto = _jf_req("GET", f"/Users/{uid}/Items/{item_id}")
        return bool(((dto or {}).get("UserData") or {}).get("Played"))
    except Exception:  # noqa: BLE001
        return None


# The hook's threads and the sweep both write the ledger. `_JF_FORGOTTEN` holds what
# the hook dropped while a sweep was running, so the sweep does not put it back.
_JF_SEEN_LOCK = threading.Lock()
_JF_FORGOTTEN: set[str] = set()


def _jf_forget_played(item_id: str) -> None:
    """Drop an item from the jf-played ledger so the next sweep judges it again."""
    if not item_id:
        return
    with _JF_SEEN_LOCK:
        _JF_FORGOTTEN.add(item_id)
        seen = load_jf_played_seen()
        if seen.pop(item_id, None) is not None:
            save_jf_played_seen(seen)


def _jf_resolve_event(payload: dict, *, allow_unmapped: bool = False
                      ) -> tuple[dict, int | None, int | None, int | None, list[dict]] | None:
    """Map a webhook event to what it means: (torrent, episode number, bgm
    subject, bgm episode, every torrent in qB).

    Both directions funnel through here, so the Ancient hard gate and the
    old-cour red line inside resolve_torrent_target are inherited by the undo
    path rather than reimplemented next to it. Returns None — having said why —
    whenever the event cannot be pinned to something safe to act on.
    """
    file_path = payload.get("Path") or ""
    if not file_path:  # 模板没给 Path -> 用 ItemId 反查
        file_path = _jf_item_path(str(payload.get("ItemId") or "").strip())
    label = payload.get("SeriesName") or os.path.basename(file_path.replace("\\", "/")) or "?"
    if not file_path:
        print(f"   [jfhook] 事件无文件路径（且 ItemId 反查失败），跳过: {label}")
        return None
    if _jf_path_is_protected(file_path):
        print(f"   [jfhook] 跳过（Ancient 保护）: {label}")
        return None
    try:
        torrents = qb_get_json("/api/v2/torrents/info")
    except Exception as ex:  # noqa: BLE001
        print(f"   [jfhook] 读取 qB 失败，跳过：{ex}")
        return None
    t = _jf_find_torrent(file_path, torrents)
    if t is None:
        print(f"   [jfhook] 未找到对应种子（可能已删/非自动下载）: {os.path.basename(file_path)}")
        return None
    # 经 resolve_torrent_target 收口：它内置「无规则 / 无 bgm id / 旧番 < cutoff /
    # 集数解析失败」全部判为非 ok。只有 ok 时我们才动手，足够保守。
    # Seasons never change and finished shows' spans are kept forever, so the
    # disk caches let the red line be judged while bgm is down: without them a
    # bgm outage reads as "cannot tell", and a played episode keeps seeding.
    ep, bgm_id, eid, reason = _jf_resolve_torrent(
        t, file_path, _pack_episodes(t),
        rules_by_savepath(existing_rules()), {}, load_season_cache(), {}, load_span_cache(),
    )
    if reason != "ok":
        # "No such episode" is only ever said about a subject that already passed
        # the rule and old-cour checks, so the torrent is ours to stop; it is the
        # bgm side that cannot be pinned yet (bgm down, a numbering this code does
        # not read). Stopping must not wait on bgm: jf-played marks it later.
        if allow_unmapped and _UNMAPPED_EPISODE in reason:
            print(f"   [jfhook] bgm 这集暂时对不上（{reason}），先停做种，标记交给 jf-played")
            return t, ep, None, None, torrents
        print(f"   [jfhook] 跳过（{reason}）: {os.path.basename(file_path)[:55]}")
        return None
    return t, ep, bgm_id, eid, torrents


def _jf_log_ignored(payload: dict, why: str) -> None:
    """Say that an event arrived and was not acted on, and say what it was.

    Every *failure* path below already logs. The three paths that decided an
    event was simply not for us did not, and that turns out to be the difference
    between a diagnosable report and an unfalsifiable one: when episodes stop
    reaching bangumi, "there is no line in the log" is equally consistent with
    "Jellyfin never sent anything" and with "Jellyfin sent something this
    classifier does not recognise", and there is no way to tell which from here.
    A webhook that is enabled for two notification types on one library is a few
    events an hour, so logging the ones we drop costs nothing and is the only
    record that the other explanation was ever ruled out.
    """
    print(f"   [jfhook] 忽略（{why}）: "
          f"type={payload.get('NotificationType')!r} "
          f"reason={payload.get('SaveReason')!r} "
          f"played={payload.get('Played')!r} "
          f"complete={payload.get('PlayedToCompletion')!r} "
          f"item={payload.get('ItemType')!r} "
          f"name={(payload.get('SeriesName') or payload.get('ItemId') or '?')}")


def handle_jellyfin_event(payload: dict, token_provider, *, dry_run: bool = False) -> None:
    """处理一个 Jellyfin webhook 事件。

    看完一集   -> ① 停该集做种  ② bgm 标该集看过
    取消看过   -> ① 恢复该集做种  ② bgm 撤销该集看过（type 0）

    全程 best-effort：任何一步失败都只打日志、绝不抛出（不能拖垮监听）。
    """
    watched = _jf_is_watched_event(payload)
    undo = not watched and _jf_is_unwatched_event(payload)
    if not (watched or undo):
        _jf_log_ignored(payload, "既不是看完也不是取消看过")
        return
    if undo and not JFHOOK_REVERSE_ENABLED:
        _jf_log_ignored(payload, "取消看过已在配置里关闭")
        return
    item_type = (payload.get("ItemType") or "").strip()
    if item_type and item_type != "Episode":
        _jf_log_ignored(payload, f"不是剧集（ItemType={item_type}）")
        return  # 只处理剧集，电影/合集等忽略
    # The brake is checked before the lookups so a Series-wide cascade is cheap
    # to shed, and only against the undo direction — the forward one is unchanged.
    if undo and _jf_reverse_rate_limited():
        print(f"   [jfhook] 取消看过速率闸触发（>{JFHOOK_REVERSE_RATE_LIMIT}/分钟），"
              f"只记日志: {payload.get('SeriesName') or payload.get('ItemId')}")
        return
    item_id = str(payload.get("ItemId") or "").strip()
    if undo and _jf_item_played_now(item_id):
        # Jellyfin is the truth, and by the time this runs it may already say
        # played again. Findroid replaying its offline state sends a stale
        # "unwatched" next to the real "watched" (11-30, ep 9), and acting on it
        # restarted the seed and took the bgm mark back.
        _jf_log_ignored(payload, "取消看过，但 Jellyfin 现在仍记为已看")
        return
    resolved = _jf_resolve_event(payload, allow_unmapped=not undo)
    if resolved is None:
        return
    t, ep, bgm_id, eid, torrents = resolved
    nm = t.get("name", "")[:55]
    copies = _same_episode_torrents(t, torrents, ep)
    if not undo and _pack_episodes(t):
        # One episode of a pack is not the pack. The sweep stops it once Jellyfin
        # has played every episode in it.
        copies = copies[1:]
    if dry_run:
        verb = "恢复做种 + 撤销 ep%s 看过" % ep if undo else "停做种 + 标 ep%s 看过" % ep
        print(f"   [jfhook][dry] 会{verb} (subject {bgm_id}, {len(copies)} 个种子): {nm}")
        return
    if undo:
        try:
            qb_start(t["hash"])
            print(f"   [jfhook] ✓ 已恢复做种 ep{ep}: {nm}")
        except Exception as ex:  # noqa: BLE001
            print(f"   [jfhook] ! 恢复做种失败 ep{ep}: {ex}")
        _jf_forget_played(item_id)   # if it is ticked again, the sweep acts on it
    else:
        _stop_seeding(copies, "jfhook", ep)
    if eid is None:
        # Stopped; the bgm mark waits for jf-played, which skips what its ledger
        # calls done. An episode watched a second time can still be in there.
        _jf_forget_played(item_id)
        return
    token = token_provider() if callable(token_provider) else token_provider
    if not token:
        print("   [jfhook] 未配置 bgm token，跳过标记")
        return
    try:
        if undo:
            bgm_unmark_episode_watched(token, eid)
            print(f"   [jfhook] ✓ ep{ep} 已撤销看过 (subject {bgm_id}): {nm}")
        else:
            bgm_mark_episode_watched(token, eid)
            print(f"   [jfhook] ✓ ep{ep} 看过 (subject {bgm_id}): {nm}")
    except Exception as ex:  # noqa: BLE001
        print(f"   [jfhook] ! {'撤销' if undo else ''}标记失败 ep{ep} (subject {bgm_id}): {ex}")
        if not undo:
            _jf_forget_played(item_id)         # jf-played marks it instead


# --------------------------------------------------------------------------- #
# jf-played reconcile: the pull half of the Jellyfin link
# --------------------------------------------------------------------------- #
JF_PLAYED_RECONCILE_ENABLED = bool(CONFIG.get("jellyfin_played_reconcile_enabled", True))
# How far back each sweep looks, newest-played first. Only has to cover what can
# accumulate between two passes; the ledger answers for everything older.
JF_PLAYED_SCAN_LIMIT = int(CONFIG.get("jellyfin_played_scan_limit", 100))
JF_PLAYED_LEDGER_KEEP = 5000
# Verdicts that could change once something is fixed, and so are never written to
# the ledger — the sweep must be able to come back for them.
_JF_PLAYED_RETRY_REASONS = ("bgm 未响应", "mikan 未响应", "集数")
# The one skip resolve_torrent_target reports after the torrent has already been
# matched to a current-cour rule: only the bgm episode is missing.
_UNMAPPED_EPISODE = "找不到对应集"


def _jf_pack_played(pack: dict[str, int], item: dict, uid: str) -> bool:
    """Whether Jellyfin has played every episode of the pack `item` belongs to."""
    q = {"userId": uid, "recursive": "true", "includeItemTypes": "Episode",
         "isPlayed": "true", "fields": "Path", "enableTotalRecordCount": "false"}
    if not item.get("SeriesId"):
        return False
    try:
        _, d = _jf_req("GET", "/Items", dict(q, parentId=str(item["SeriesId"])))
    except Exception:  # noqa: BLE001
        return False                           # cannot tell: keep seeding, ask again next pass
    played = {pack.get(_base(it.get("Path") or "")) for it in ((d or {}).get("Items") or [])}
    return set(pack.values()) <= played


def load_jf_played_seen() -> dict[str, str]:
    if JF_PLAYED_SEEN_PATH.exists():
        try:
            d = json.loads(JF_PLAYED_SEEN_PATH.read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {}
        except Exception:  # noqa: BLE001
            return {}
    return {}


def save_jf_played_seen(seen: dict[str, str]) -> None:
    if len(seen) > JF_PLAYED_LEDGER_KEEP:      # keep the newest, drop the tail
        seen = dict(list(seen.items())[-JF_PLAYED_LEDGER_KEEP:])
    tmp = JF_PLAYED_SEEN_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(seen, ensure_ascii=False, indent=0), encoding="utf-8")
    os.replace(tmp, JF_PLAYED_SEEN_PATH)


def jellyfin_played_reconcile_pass(token: str | None, *, ctx: "SyncContext | None" = None,
                                   dry_run: bool = False) -> int:
    """Mark episodes Jellyfin has played that bgm never heard about.

    jfhook is at-most-once. Jellyfin fires a webhook once and never replays it,
    so an episode watched during any window where the hook could not act on it —
    a resolver bug, a daemon restart, the plugin failing to deliver — is lost for
    good. The qB side cannot cover for it either: mark_watched_pass waits on a
    seeding -> stopped transition, and a hook that failed never stopped the
    torrent, so the transition it waits for is exactly the one that never comes.
    Both halves of the design turn out to depend on the same delivery. (Re:Zero
    奪還編 ep3, watched 2026-08-28 00:57 and still unmarked days after the
    split-cour fix landed at 03:20 the same morning — the code was right by then,
    the episode had simply already been spent.)

    So this is the pull half: Jellyfin's Played flag is the truth and gets swept
    every pass, which makes the link self-healing rather than delivery-dependent.
    Marking is idempotent, and a failure deliberately leaves the item out of the
    ledger so the next pass tries again — the one property a webhook cannot have.
    """
    if not JELLYFIN_API_KEY:
        return 0
    if not token:
        print("# jf-played: 未配置 bgm token，跳过")
        return 0
    ctx = ctx or SyncContext("", token)
    with _JF_SEEN_LOCK:
        _JF_FORGOTTEN.clear()
        seen = load_jf_played_seen()
    before = set(seen)
    baseline = not seen
    uid = _jf_user_id()
    if not uid:
        print("# jf-played: Jellyfin 用户 id 取不到，跳过")
        return 0
    try:
        _, d = _jf_req("GET", "/Items", {
            "userId": uid, "recursive": "true", "includeItemTypes": "Episode",
            "isPlayed": "true", "fields": "Path", "enableTotalRecordCount": "false",
            "sortBy": "DatePlayed", "sortOrder": "Descending",
            "limit": str(5000 if baseline else JF_PLAYED_SCAN_LIMIT),
        })
    except Exception as ex:  # noqa: BLE001
        print(f"# jf-played: 读取 Jellyfin 已播列表失败，跳过：{ex}")
        return 0
    items = [it for it in ((d or {}).get("Items") or []) if it.get("Id")]
    fresh = [it for it in items if str(it["Id"]) not in seen]

    if baseline:
        # A first run records the backlog without acting on it. Everything in it
        # was watched long before this pass existed, and bgm's own state for it
        # was settled by whatever ran at the time; re-deciding all of that at
        # once, off a single flag, is not a backfill but a bulk write.
        for it in items:
            seen[str(it["Id"])] = ""
        if not dry_run:
            save_jf_played_seen(seen)
        print(f"# jf-played: 首轮建立基线（{len(items)} 集已播），本轮不标记")
        return 0

    try:
        torrents = qb_get_json("/api/v2/torrents/info")
    except Exception as ex:  # noqa: BLE001
        print(f"# jf-played: 读取 qB 种子失败，跳过：{ex}")
        return 0
    rule_by_path = rules_by_savepath(ctx.rules())
    index = _jf_torrent_index(torrents)
    stopped: set[str] = set()
    marked = 0
    fresh_ids = {str(it["Id"]) for it in fresh}
    packs: dict[str, dict[str, int]] = {}      # hash -> its episodes ({}: not a pack)
    pack_played: dict[str, bool] = {}
    # Every recently played item is looked at, not only new ones. The ledger
    # says bgm was told; it never said every copy stopped seeding, and a seed
    # restarted later (an undo, a second release landing) was never seen again.
    for it in items:
        iid, path = str(it["Id"]), (it.get("Path") or "")
        is_fresh = iid in fresh_ids
        if not path or _jf_path_is_protected(path):
            if is_fresh:
                seen[iid] = ""                 # settled: Ancient, or no file
            continue
        t = _jf_find_torrent(path, torrents, index)
        if t is None:
            if is_fresh:
                seen[iid] = ""                 # settled: nothing left to act on
            continue
        h = t["hash"]
        if h not in packs:
            packs[h] = _pack_episodes(t)
        pack = packs[h]
        copies = _same_episode_torrents(t, torrents, pack.get(_base(path)))
        seeding = [c for c in copies
                   if c.get("state") in _SEEDING_STATES and c["hash"] not in stopped]
        if pack and t in seeding:
            if h not in pack_played:
                pack_played[h] = _jf_pack_played(pack, it, uid)
            if not pack_played[h]:
                seeding.remove(t)              # the rest of the pack is still to be watched
        if not is_fresh and not seeding:
            continue                           # ledgered and quiet: nothing to do
        ep, bgm_id, eid, reason = _jf_resolve_torrent(
            t, path, pack, rule_by_path, ctx.rule_bgmid, ctx.season, ctx.eps, ctx.span
        )
        nm = (t.get("name") or "")[:55]
        if not is_fresh:
            # Same red lines as marking: only a torrent of a current-cour rule.
            if (reason == "ok" or _UNMAPPED_EPISODE in reason) and not dry_run:
                _stop_seeding(seeding, "jf-played", ep, stopped)
            continue
        if reason != "ok":
            if not any(r in reason for r in _JF_PLAYED_RETRY_REASONS):
                seen[iid] = ""                 # settled: no rule, or an old cour
            elif _UNMAPPED_EPISODE in reason and not dry_run and seeding:
                # Ours, played, and still seeding: stop now, mark once bgm can say
                # which episode it is. Not ledgered, so the mark is retried.
                _stop_seeding(seeding, "jf-played", ep, stopped)
            continue
        if dry_run:
            print(f"   [jf-played][dry] 会补标 ep{ep} 看过 (subject {bgm_id}): {nm}")
            marked += 1
            continue
        try:
            bgm_mark_episode_watched(token, eid)
        except Exception as ex:  # noqa: BLE001
            print(f"   [jf-played] ! 补标失败 ep{ep} (subject {bgm_id}): {ex}")
            continue                           # no ledger entry -> retried next pass
        marked += 1
        seen[iid] = ""
        print(f"   [jf-played] ✓ 补标 ep{ep} 看过 (subject {bgm_id}): {nm}")
        # The hook stops seeding as part of marking, so a backfill means that
        # never happened either — and a torrent left seeding is also what keeps
        # mark_watched_pass from ever firing on it.
        _stop_seeding(seeding, "jf-played", ep, stopped)
    if not dry_run:
        # Add to the file as it is now: this pass can take minutes, and writing back
        # the copy read at its start undid what the hook forgot in the meantime
        # (Fool Night ep 9, unticked and watched again, 2026-12-22).
        with _JF_SEEN_LOCK:
            now = load_jf_played_seen()
            now.update({i: "" for i in seen if i not in before and i not in _JF_FORGOTTEN})
            save_jf_played_seen(now)
    if marked:
        print(f"# jf-played: 补标 {marked} 集（webhook 当时没送到/没认出）")
    return marked


def stop_finished_shows_pass(ctx: "SyncContext", *, dry_run: bool = False) -> int:
    """Stop whatever still seeds of a show that is marked 看过 as a whole.

    The hook and the sweep go episode by episode and only as far back as the last
    JF_PLAYED_SCAN_LIMIT plays, so a finished show that started seeding again
    stayed that way (战车椅子, 2026-12-21: eleven episodes, half of them watched
    too long ago). Only shows whose rule is gone are looked at; the import and
    owners ledgers say whose the files are, and the old-cour red line holds.
    """
    rule_by_path = rules_by_savepath(ctx.rules())
    owners, imports = load_rule_owners(), load_manual_imports()
    mapped_items = maps.load()
    done: list[str] = []
    for t in qb_get_json("/api/v2/torrents/info"):
        sp = _norm_save_path(t.get("save_path"))
        if (t.get("state") not in _SEEDING_STATES or sp in rule_by_path
                or _jf_path_is_protected(sp)):
            continue
        bgm_id = int((imports.get((t.get("hash") or "").lower()) or {}).get("bgm_id")
                     or owners.get(sp) or 0)
        mapped = maps.target(sys.modules[__name__], t, mapped_items)
        if mapped is not None:
            if not mapped or ctx.collection_type_of(mapped[0]) != 2:
                continue
            bgm_id = mapped[0]
        elif (not bgm_id or _old_cour_reason(bgm_id, ctx.season, ctx.span)
                or ctx.collection_type_of(bgm_id) != 2):
            continue
        nm = (t.get("name") or "")[:55]
        if dry_run:
            print(f"   [finished][dry] 会停做种 (subject {bgm_id} 已看过): {nm}")
            done.append(t["hash"])
            continue
        try:
            qb_stop(t["hash"])
        except Exception as ex:  # noqa: BLE001
            print(f"   [finished] ! 停做种失败: {nm}：{ex}")
            continue
        done.append(t["hash"])
        print(f"   [finished] ✓ 已停做种 (subject {bgm_id} 已看过): {nm}")
    if done and not dry_run:
        _note_stopped_by_us(done)
    return len(done)


def run_jfhook_server(port: int, token_provider, *,
                      dry_run: bool = False) -> http.server.ThreadingHTTPServer:
    """起一个常驻 HTTP 监听，接 Jellyfin Webhook 插件 POST 来的事件。

    立刻 200 应答，事件进队列由一个后台线程按到达顺序处理。GET / 作健康检查。
    dry_run 时只报告会做什么，不碰 qB 也不写 bgm。

    The ack says `Connection: close` and the socket is closed with it. The old
    handler acked, then spent seconds on qB/bgm on the same connection before
    closing it; Jellyfin's .NET client took the complete response as reusable,
    pooled the connection, and sent the next event into a socket we were about
    to close ("The response ended prematurely" in the Jellyfin log, seven on
    2026-11-30). Those events were lost, and a watched episode kept seeding.
    One worker also keeps events in order: concurrent handler threads let an
    older "unwatched" land after a newer "watched".
    """
    events: "queue.Queue[dict]" = queue.Queue()

    def worker():
        while True:
            payload = events.get()
            try:
                handle_jellyfin_event(payload, token_provider, dry_run=dry_run)
            except Exception:  # noqa: BLE001
                print("   [jfhook] 处理事件出错：")
                traceback.print_exc()

    threading.Thread(target=worker, name="jfhook-worker", daemon=True).start()

    class _Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):  # 静音默认访问日志
            pass

        def _ack(self, code: int = 200):
            self.send_response(code)
            self.send_header("Content-Length", "0")
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True

        def do_GET(self):
            self._ack(200)

        def do_POST(self):
            try:
                n = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(n) if n > 0 else b""
                self._ack(200)
            except Exception:  # noqa: BLE001
                try:
                    self._ack(400)
                except Exception:  # noqa: BLE001
                    pass
                return
            try:
                payload = json.loads(raw.decode("utf-8", "replace")) if raw.strip() else {}
            except Exception as ex:  # noqa: BLE001
                print(f"   [jfhook] JSON 解析失败：{ex}")
                return
            if isinstance(payload, dict):
                events.put(payload)

    class _Server(http.server.ThreadingHTTPServer):
        daemon_threads = True
        request_queue_size = 64   # a Findroid sync replays a dozen events at once

    return _Server(("0.0.0.0", port), _Handler)


def _jellyfin_refresh() -> None:
    """触发 Jellyfin 全库扫描，让新硬链接立刻可见（失败不影响 sync）。"""
    if not JELLYFIN_API_KEY:
        return
    try:
        req = urllib.request.Request(
            f"{JELLYFIN_URL}/Library/Refresh", data=b"",
            headers={"X-Emby-Token": JELLYFIN_API_KEY}, method="POST",
        )
        urllib.request.urlopen(req, timeout=15).read()
        print("# mirror: 已触发 Jellyfin 库扫描")
    except Exception as ex:  # noqa: BLE001
        print(f"# mirror: 触发扫描失败（不影响）：{ex}")


def _events_backfill_first_run() -> None:
    """首次建账时，用镜像里最近 48h 的剧集补一批 episode.landed。

    mirror_sync_pass 幂等（已链接的跳过），所以没有这一步，事件日志上线后要等下
    一集落库才有内容——用户看到的会是一个空消息中心。

    一次性靠账本里的 backfilled 标记，而不是「文件存在与否」：apply_entries 排在
    本轮 mirror 之前，它记一条 show.subscribed 就会把 events.json 先建出来，那样
    按文件存在判断会让首轮回填被静默跳过。
    """
    data = load_events()
    if data.get("backfilled"):
        return
    dst_root = Path(JELLYFIN_MIRROR)
    cutoff = time.time() - EVENTS_BACKFILL_WINDOW_S
    found: list[tuple[float, dict]] = []
    if dst_root.exists():
        for cour_dir in dst_root.iterdir():
            if not cour_dir.is_dir() or not _COUR_DIR_RE.match(cour_dir.name):
                continue
            for f in cour_dir.rglob("*"):
                if not f.is_file() or f.suffix.lower() not in MIRROR_VIDEO_EXT:
                    continue
                try:
                    mtime = f.stat().st_mtime
                except OSError:
                    continue
                if mtime < cutoff:
                    continue
                # 镜像布局固定为 <cour>/<show>/Season NN/<file>
                rel = f.relative_to(cour_dir).parts
                found.append((mtime, {
                    "kind": "episode.landed",
                    "ts": int(mtime),
                    "params": {
                        "show": rel[0] if len(rel) > 1 else cour_dir.name,
                        "cour": cour_dir.name,
                        "season": rel[1] if len(rel) > 2 else "Season 01",
                        "file": f.name,
                        "ep": parse_episode(f.name),
                        "backfill": True,
                    },
                }))
    found.sort(key=lambda x: x[0])
    items = [ev for _, ev in found[-EVENTS_BACKFILL_CAP:]]
    # 补到 0 条也要落标记，否则每轮都要重扫一遍整个镜像找历史
    add_events(items, mark_backfilled=True)
    print(f"# events: 建账，回填最近 48h 的 {len(items)} 集落库记录")


def mirror_unlink(save_path: str, names: set[str]) -> int:
    """Drop mirror hardlinks by filename under the mirror twin of a source folder.

    For callers that delete a source file and must not leave the library holding
    the only remaining copy of it. Only ever unlinks inside JELLYFIN_MIRROR, and
    only the names it was given — the source is never touched.
    """
    if not names:
        return 0
    src_root, dst_root = Path(BANGUMI_LIBRARY), Path(JELLYFIN_MIRROR)
    try:
        rel = Path(save_path).relative_to(src_root)
    except ValueError:
        return 0  # outside the library (hand-placed torrent) -> no mirror twin
    show_dir = dst_root / rel
    if not show_dir.is_dir():
        return 0
    dst_prefix = str(dst_root).rstrip("\\").lower() + "\\"
    dropped = 0
    for link in show_dir.rglob("*"):
        if not link.is_file() or link.name not in names:
            continue
        if not str(link).lower().startswith(dst_prefix):   # 双重断言：只删镜像内
            continue
        try:
            link.unlink()
            dropped += 1
            print(f"# mirror: 连带删镜像硬链接 {link}")
        except OSError as ex:
            print(f"# mirror: 删除失败 {link}：{ex}")
            continue
        _mirror_drop_nfo(link)
    if dropped:
        # Subtitles the mirror made itself (the AI translations) are not in the
        # source, so they are not in `names` either. Left behind, they keep the
        # show folder alive and Jellyfin shows an empty series. A subtitle goes
        # once no video in its folder owns its name, as in mirror_prune_orphan_files.
        for sub in show_dir.rglob("*"):
            if not sub.is_file() or sub.suffix.lower() not in MIRROR_SUB_EXT:
                continue
            if any(v.is_file() and v.suffix.lower() in MIRROR_VIDEO_EXT
                   and sub.name.startswith(v.stem + ".")
                   for v in sub.parent.iterdir()):
                continue
            if not str(sub).lower().startswith(dst_prefix):   # 双重断言：只删镜像内
                continue
            try:
                sub.unlink()
                dropped += 1
                print(f"# mirror: 连带删孤儿字幕 {sub}")
            except OSError as ex:
                print(f"# mirror: 删除失败 {sub}：{ex}")
    return dropped


def _mirror_season(parents: tuple[str, ...]) -> str:
    """Mirror season folder for a video whose folders under the show are parents."""
    special = {d.casefold() for d in MIRROR_SPECIAL_DIRS}
    return "Season 00" if any(p.casefold() in special for p in parents) else "Season 01"


def _jellyfin_misreads(name: str) -> bool:
    """True for a name in a layout Jellyfin's filename parser numbers wrongly."""
    base = name.rsplit(".", 1)[0]
    if _BIT_DEPTH_RE.search(base) or _CJK_EP_RE.search(base):
        return True
    m = _DASH_EP_RE.search(base)
    if not m:
        return False
    title = re.sub(r"^\s*(?:\[[^\]]*\]\s*)+", "", m.group(1))  # drop "[Group]" tags
    return bool(re.search(r"\d", title))


def _mirror_episode_nfo(link: Path) -> bool:
    """Pin the episode number of a mirrored video whose name Jellyfin misreads.

    Writes "<stem>.nfo" beside the link when _jellyfin_misreads flags the name
    and parse_episode finds the number. Jellyfin's NFO reader overrides its own
    filename guess and online metadata still fills in the title. An existing
    NFO is left alone. Returns True when a file was written.
    """
    if not _jellyfin_misreads(link.name):
        return False
    ep = parse_episode(link.name)
    nfo = link.with_suffix(".nfo")
    if ep is None or nfo.exists():
        return False
    season = 0 if link.parent.name == "Season 00" else 1
    try:
        nfo.write_text(
            '<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n'
            f"{_MIRROR_NFO_MARK}\n"
            f"<episodedetails>\n  <season>{season}</season>\n"
            f"  <episode>{ep}</episode>\n</episodedetails>\n",
            encoding="utf-8")
    except OSError as ex:
        print(f"# mirror: NFO 写入失败 {nfo}：{ex}")
        return False
    return True


def _mirror_numbers_collide(folder: Path) -> bool:
    """True when two videos in a mirror season folder parse to the same number.

    In a hand-assembled folder that means a second series or a pile of extras is
    mixed in with the episodes (Re:Zero's DMG pack holds the show, Break Time and
    Petit side by side). Pinning numbers there would only make the mix-up look
    settled, so such a folder is left alone until it is sorted.
    """
    seen: set[int] = set()
    for v in folder.iterdir():
        if not v.is_file() or v.suffix.lower() not in MIRROR_VIDEO_EXT:
            continue
        ep = parse_episode(v.name)
        if ep is None:
            continue
        if ep in seen:
            return True
        seen.add(ep)
    return False


def _mirror_manual_nfo_pass(dst_root: Path) -> int:
    """Episode NFOs for the hand-built parts of the mirror (Ancient).

    build_mirror.ps1 links those folders and the watcher never adds or removes a
    link there, but Jellyfin misreads their names just the same. This only writes
    the mirror's own NFOs beside links that already exist, skipping any season
    folder where _mirror_numbers_collide, and drops a marked NFO whose video is
    gone. Returns NFOs written.
    """
    written = 0
    if not dst_root.is_dir():
        return 0
    for top in dst_root.iterdir():
        if not top.is_dir() or _COUR_DIR_RE.match(top.name):
            continue
        for show_dir in top.iterdir():
            if not show_dir.is_dir():
                continue
            for season_dir in (show_dir / "Season 00", show_dir / "Season 01"):
                if not season_dir.is_dir():
                    continue
                videos = {v.stem for v in season_dir.iterdir()
                          if v.is_file() and v.suffix.lower() in MIRROR_VIDEO_EXT}
                for nfo in season_dir.glob("*.nfo"):
                    if nfo.stem not in videos:
                        _mirror_drop_nfo(nfo)  # same stem, so this is the NFO itself
                if _mirror_numbers_collide(season_dir):
                    continue
                for v in season_dir.iterdir():
                    if v.is_file() and v.suffix.lower() in MIRROR_VIDEO_EXT:
                        written += _mirror_episode_nfo(v)
    return written


def _mirror_drop_nfo(video_link: Path) -> None:
    """Remove the episode NFO the mirror wrote beside video_link, if any."""
    nfo = video_link.with_suffix(".nfo")
    try:
        if nfo.is_file() and _MIRROR_NFO_MARK in nfo.read_text(encoding="utf-8",
                                                                 errors="replace"):
            nfo.unlink()
    except OSError as ex:
        print(f"# mirror: NFO 删除失败 {nfo}：{ex}")


def _mirror_sub_name(sub_name: str, video_stem: str) -> str:
    """Mirror filename for a sidecar subtitle of the video whose stem is video_stem.

    Keeps every tag between the stem and the extension (Jellyfin reads title,
    language and flags from them) and rewrites the fansub language tags in
    _SUB_LANG_ALIASES into "<title>.chi".
    """
    ext = Path(sub_name).suffix
    middle = sub_name[len(video_stem):len(sub_name) - len(ext)]
    tags = [f"{_SUB_LANG_ALIASES[t.lower()]}.chi" if t.lower() in _SUB_LANG_ALIASES else t
            for t in middle.split(".") if t]
    return ".".join([video_stem, *tags]) + ext


def _mirror_show_subs(show_dir: Path, mirror_show: Path) -> int:
    """Hardlink sidecar subtitles in show_dir next to their videos' mirror links.

    A subtitle belongs to the video in the same folder whose stem plus "." starts
    its name (longest stem wins). It is linked only once that video's own link
    exists, so it never lands ahead of the episode. Returns links made.
    """
    linked = 0
    for sub in show_dir.rglob("*"):
        if not sub.is_file() or sub.suffix.lower() not in MIRROR_SUB_EXT:
            continue
        videos = {v.stem: v.name for v in sub.parent.iterdir()
                  if v.is_file() and v.suffix.lower() in MIRROR_VIDEO_EXT
                  and v.name not in _HARD_REJECTED_NAMES
                  and sub.name.startswith(v.stem + ".")}
        if not videos:
            continue
        stem = max(videos, key=len)
        parents = sub.relative_to(show_dir).parts[:-1]
        season = _mirror_season(parents)
        if not (mirror_show / season / videos[stem]).exists():
            continue
        link = mirror_show / season / _mirror_sub_name(sub.name, stem)
        if link.exists():
            continue
        # Already linked under another name (hand-titled, or by build_mirror.ps1):
        # a second link would list the same track twice.
        if any(m.is_file() and m.suffix.lower() in MIRROR_SUB_EXT and m.samefile(sub)
               for m in link.parent.iterdir()):
            continue
        try:
            os.link(str(sub), str(link))
        except OSError as ex:
            print(f"# mirror: 字幕链接失败 {link}：{ex}")
            continue
        linked += 1
    return linked


def mirror_sync_pass() -> int:
    """把 X:\\Bangumi\\<cour>\\<show>\\… 的新剧集硬链接到 X:\\BangumiJF\\<cour>\\<show>\\Season NN\\。

    只新建硬链接、从不删除（同 NTFS 盘，~0 额外占空间，不碰原文件/做种）。
    处理 >= MIRROR_SKIP_BEFORE_SEASON 的季度文件夹（默认 "" = 含旧番全镜像），
    只跳过 Ancient 等非 YYYY.MM 目录。幂等：已存在的跳过。
    返回本轮新建链接数；>0 时触发一次 Jellyfin 扫描。

    链接成功的那一刻就是「这一集进库了」的权威时点（幂等 => 天然一集一次），
    故 episode.landed 事件挂在这里，而不是挂在加种或下载完成上。
    """
    _events_backfill_first_run()
    src_root = Path(BANGUMI_LIBRARY)
    dst_root = Path(JELLYFIN_MIRROR)
    if not src_root.exists():
        return 0
    linked = 0
    subs_linked = 0
    nfos_written = 0
    landed: list[dict] = []
    for cour_dir in src_root.iterdir():
        if not cour_dir.is_dir():
            continue
        cour = cour_dir.name
        if not _COUR_DIR_RE.match(cour) or cour < MIRROR_SKIP_BEFORE_SEASON:
            continue  # 非 YYYY.MM（如 Ancient）：不碰；旧番默认仍镜像（MIRROR_SKIP_BEFORE_SEASON 默认 ""）
        for show_dir in cour_dir.iterdir():
            if not show_dir.is_dir():
                continue
            for f in show_dir.rglob("*"):
                if not f.is_file() or f.suffix.lower() not in MIRROR_VIDEO_EXT:
                    continue
                if f.name in _HARD_REJECTED_NAMES:
                    continue  # deleted this pass, qB just hasn't unlinked it yet
                parents = f.relative_to(show_dir).parts[:-1]
                season = _mirror_season(parents)
                link = dst_root / cour / show_dir.name / season / f.name
                if link.exists():
                    try:
                        same = os.path.samefile(link, f)
                    except OSError:
                        same = True  # cannot tell: leave the link alone
                    if same:
                        # Also backfills episodes mirrored before NFOs existed.
                        nfos_written += _mirror_episode_nfo(link)
                        continue
                    # Same name, other data: a link left by a torrent that was
                    # deleted and added again (愚者之夜, 2026-12-19). Jellyfin
                    # would keep playing the half-downloaded old copy.
                    try:
                        link.unlink()
                    except OSError as ex:
                        print(f"# mirror: 旧链接删不掉 {link}：{ex}")
                        continue
                try:
                    link.parent.mkdir(parents=True, exist_ok=True)
                    os.link(str(f), str(link))  # NTFS 硬链接
                except OSError as ex:
                    print(f"# mirror: 链接失败 {link}：{ex}")
                    continue
                # 链接与记账同生共死。若链接留下而账没记上，下一轮会因 link.exists()
                # 跳过这个文件，这一集就永远不会被播报（漏报比晚报严重得多）。所以
                # 记账失败就撤掉链接让下一轮重来——删硬链接不碰源文件，也不影响做种。
                try:
                    add_event("episode.landed", {
                        "show": show_dir.name,
                        "cour": cour,
                        "season": season,
                        "file": f.name,
                        # 合集/BD 批量种解析不出集号是常态，绝不因此丢事件
                        "ep": parse_episode(f.name),
                    })
                except Exception as ex:  # noqa: BLE001
                    print(f"# mirror: 记账失败，撤回链接 {link}：{ex}")
                    with suppress(OSError):
                        link.unlink()
                    continue
                linked += 1
                nfos_written += _mirror_episode_nfo(link)
            subs_linked += _mirror_show_subs(show_dir, dst_root / cour / show_dir.name)
    nfos_written += _mirror_manual_nfo_pass(dst_root)
    if nfos_written:
        print(f"# mirror: 写入 {nfos_written} 个集号 NFO")
    if subs_linked:
        print(f"# mirror: 新建 {subs_linked} 个外挂字幕硬链接")
    if (subs_linked or nfos_written) and not linked:
        _jellyfin_refresh()  # a scan picks up new sidecars and NFOs on existing episodes
    if linked:
        print(f"# mirror: 新建 {linked} 个硬链接 -> Jellyfin")
        _jellyfin_refresh()
        # New files are in the library: analyse them for intro/credits segments
        # once the scan above settles. Off-thread — see the function's docstring.
        intro_skipper_analyze_async()
    return linked


# --- Jellyfin 自动建库：让库镜像 X:\BangumiJF 的季度文件夹 -------------------- #
# 本地新增一个季度（如 2026.07）-> mirror_sync_pass 先把它硬链接进 BangumiJF，
# 然后这里检测到「有文件夹却没对应 Jellyfin 库」，自动建库 + 季节封面 + 倒序重排 +
# 触发扫描。只新建、从不删库（本地删了也不动 Jellyfin，符合破坏性操作要谨慎原则）。

def _jf_req(method: str, path: str, params: dict | None = None,
            body: dict | None = None, timeout: int = 30):
    """Jellyfin REST 调用（X-Emby-Token）。返回 (status, json_or_None)。"""
    url = f"{JELLYFIN_URL}{path}"
    if params:
        url += ("&" if "?" in path else "?") + urllib.parse.urlencode(params, doseq=True)
    data = None
    headers = {"X-Emby-Token": JELLYFIN_API_KEY}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read().decode("utf-8")
        return r.status, (json.loads(raw) if raw.strip() else None)


_JF_UID_CACHE: dict[str, float | str | None] = {}  # {'uid':..., '_ts':...}
_JF_UID_TTL = 6 * 3600  # 管理员 uid 实际不变；缓存 6h，跨轮复用，省掉每轮 /Users 调用


def _jf_user_id() -> str | None:
    """取一个用户 id（优先管理员）用于设置 My Media 库顺序 / 空系列计数。

    uid 基本不变，故进程内缓存 6h：把每轮 sync 的 /Users 调用（~2s）降为首轮一次。
    """
    hit = _JF_UID_CACHE.get("uid")
    if hit is not None and time.time() - float(_JF_UID_CACHE.get("_ts", 0)) < _JF_UID_TTL:
        return hit or None
    try:
        _, users = _jf_req("GET", "/Users")
    except Exception:  # noqa: BLE001
        return _JF_UID_CACHE.get("uid") or None  # 网络抖动时回退到旧值
    uid = None
    if users:
        uid = next((u["Id"] for u in users if (u.get("Policy") or {}).get("IsAdministrator")),
                   users[0]["Id"])
    _JF_UID_CACHE["uid"] = uid
    _JF_UID_CACHE["_ts"] = time.time()
    return uid


def _jf_make_cover_png(name: str) -> bytes | None:
    """复用 jellyfin-setup/season_covers.py 生成季节封面 PNG（缺模块/字体则返回 None）。"""
    tools = str(CONFIG.get("jellyfin_tools_dir", r"X:\A-Code\Github\jellyfin-setup"))
    try:
        if tools not in sys.path:
            sys.path.insert(0, tools)
        import io
        import season_covers  # noqa: PLC0415
        buf = io.BytesIO()
        season_covers.make_cover(name).save(buf, "PNG")
        return buf.getvalue()
    except Exception as ex:  # noqa: BLE001
        print(f"# jellyfin: 封面生成跳过（{name}）：{ex}")
        return None


def _jf_upload_primary(item_id: str, png_bytes: bytes) -> None:
    """给库（CollectionFolder）上传 Primary 封面（body = base64 PNG）。"""
    req = urllib.request.Request(
        f"{JELLYFIN_URL}/Items/{item_id}/Images/Primary",
        data=base64.b64encode(png_bytes), method="POST",
        headers={"X-Emby-Token": JELLYFIN_API_KEY, "Content-Type": "image/png"},
    )
    urllib.request.urlopen(req, timeout=30).read()


def _jf_reorder_views() -> None:
    """My Media 库顺序：季度倒序（新番最前）+ Ancient 压底，写 UserConfiguration.OrderedViews。"""
    uid = _jf_user_id()
    if not uid:
        return
    try:
        _, vfs = _jf_req("GET", "/Library/VirtualFolders")
        idmap = {v["Name"]: v["ItemId"] for v in (vfs or [])}
        seasons = sorted((n for n in idmap if n.lower() != "ancient"), reverse=True)
        ordered = seasons + (["Ancient"] if "Ancient" in idmap else [])
        _, user = _jf_req("GET", f"/Users/{uid}")
        conf = user["Configuration"]
        conf["OrderedViews"] = [idmap[n] for n in ordered]
        _jf_req("POST", f"/Users/{uid}/Configuration", body=conf)
    except Exception as ex:  # noqa: BLE001
        print(f"# jellyfin: 重排库顺序失败（不影响）：{ex}")


def jellyfin_ensure_libraries() -> int:
    """让 Jellyfin 库镜像 X:\\BangumiJF 顶层文件夹：缺哪个季度库就建哪个。

    每个季度文件夹 -> 一个单路径 tvshows 库；新建后上季节封面、倒序重排、触发扫描。
    只新建、从不删库。返回本轮新建库数（无新增则 0，几乎零开销）。
    """
    if not JELLYFIN_API_KEY:
        return 0
    dst_root = Path(JELLYFIN_MIRROR)
    if not dst_root.exists():
        return 0
    try:
        _, vfs = _jf_req("GET", "/Library/VirtualFolders")
    except Exception as ex:  # noqa: BLE001
        print(f"# jellyfin: 取库列表失败（不影响）：{ex}")
        return 0
    have = {v["Name"] for v in (vfs or [])}
    folders = sorted(d.name for d in dst_root.iterdir() if d.is_dir())
    # Same cour-folder listing drives both the libraries and what Intro Skipper
    # is allowed to analyse, so the two are maintained from one place. Ahead of
    # the early return below: the exclusion list has to track a new cour even on
    # a pass where every library already exists.
    intro_skipper_sync_exclusions()
    missing = [n for n in folders if n not in have]
    if not missing:
        return 0
    created: list[str] = []
    for name in missing:
        path = str(dst_root / name)
        params = {"name": name, "collectionType": "tvshows",
                  "paths": path, "refreshLibrary": "false"}
        body = {"LibraryOptions": {"PathInfos": [{"Path": path}],
                                   "EnableRealtimeMonitor": True}}
        try:
            _jf_req("POST", "/Library/VirtualFolders", params=params, body=body)
            created.append(name)
            print(f"# jellyfin: 新建分类库 {name}")
        except Exception as ex:  # noqa: BLE001
            print(f"# jellyfin: 建库失败 {name}：{ex}")
    if not created:
        return 0
    # 上封面（best-effort：拿新库 ItemId 再逐个上传）
    try:
        _, vfs2 = _jf_req("GET", "/Library/VirtualFolders")
        idmap = {v["Name"]: v["ItemId"] for v in (vfs2 or [])}
        for name in created:
            png = _jf_make_cover_png(name)
            if png and name in idmap:
                try:
                    _jf_upload_primary(idmap[name], png)
                    print(f"# jellyfin: 已上封面 {name}")
                except Exception as ex:  # noqa: BLE001
                    print(f"# jellyfin: 上封面失败 {name}：{ex}")
    except Exception as ex:  # noqa: BLE001
        print(f"# jellyfin: 封面阶段出错（不影响）：{ex}")
    _jf_reorder_views()
    _jellyfin_refresh()
    print(f"# jellyfin: 自动新增 {len(created)} 个分类库：{', '.join(created)}")
    return len(created)


# --- Intro Skipper: analyse an episode as soon as it lands ------------------ #
# The plugin only fingerprints when its scheduled task runs, which by default is
# a nightly sweep — so an episode that lands at 21:00 has no skip button until
# the next morning. Hardlinking a new file into the mirror is the authoritative
# "there is something new to analyse" moment, so we kick the task from there.
#
# Cost is bounded by the plugin itself: ReanalyzeSettledSeasons gates re-running
# finished seasons, and a season whose config hash still matches is marked
# already-analysed and skipped, so a triggered run only does the new episodes.

def _jf_task_by_key(key: str) -> dict | None:
    """Look up a Jellyfin scheduled task by its stable Key (never its Name)."""
    _, tasks = _jf_req("GET", "/ScheduledTasks")
    for t in (tasks or []):
        if (t.get("Key") or "") == key:
            return t
    return None


def _norm_path(p: str) -> str:
    """Fold a path for comparison the way Intro Skipper folds its own entries."""
    return p.replace("\\", "/").rstrip("/").lower()


def analyze_excluded_dirs() -> list[str]:
    """Mirror folders Intro Skipper should not waste CPU fingerprinting.

    A blacklist, so it is the cours BEFORE the cutoff that are listed and any
    cour created later is analysed by default without needing maintenance here.
    Non-cour folders (Ancient) are excluded too: they are the user's manual
    archive and are never part of what this script keeps current.
    """
    root = Path(JELLYFIN_MIRROR)
    if not root.exists():
        return []
    out = []
    for name in sorted(d.name for d in root.iterdir() if d.is_dir()):
        if not _COUR_DIR_RE.match(name) or name < ANALYZE_SKIP_BEFORE_SEASON:
            out.append(str(root / name))
    return out


def intro_skipper_sync_exclusions(*, dry_run: bool = False) -> bool:
    """Keep the plugin's PathExclusions in step with the mirror's cour folders.

    PathExclusions is a list of path roots: the plugin normalizes separators and
    excludes an item when its path equals a root or sits under `root + '/'`, so
    listing a cour folder takes its whole subtree out of analysis.

    Only entries under our own mirror are managed — anything the user added
    elsewhere is left exactly as it is. Writes only when the set actually
    changes, so the common case is one cheap GET and no POST.
    """
    if not (INTRO_SKIP_ENABLED and JELLYFIN_API_KEY):
        return False
    root = _norm_path(str(Path(JELLYFIN_MIRROR)))
    try:
        _, conf = _jf_req("GET", f"/Plugins/{INTRO_SKIP_PLUGIN_ID}/Configuration")
    except Exception as ex:  # noqa: BLE001
        print(f"# intro-skip: 读插件配置失败（不影响）：{ex}")
        return False
    if not isinstance(conf, dict):
        return False
    current = [str(p) for p in (conf.get("PathExclusions") or [])]
    foreign = [p for p in current
               if not (_norm_path(p) == root or _norm_path(p).startswith(root + "/"))]
    wanted = foreign + analyze_excluded_dirs()
    if sorted(map(_norm_path, current)) == sorted(map(_norm_path, wanted)):
        print(f"# intro-skip: 排除列表已是最新（{len(current)} 项）")
        return False
    if dry_run:
        added = [p for p in wanted if _norm_path(p) not in set(map(_norm_path, current))]
        dropped = [p for p in current if _norm_path(p) not in set(map(_norm_path, wanted))]
        print(f"# intro-skip [dry-run]: 会写入 {len(wanted)} 项排除"
              f"（+{len(added)} / -{len(dropped)}），保留 {len(foreign)} 项非本脚本管理的")
        for p in added:
            print(f"     + {p}")
        for p in dropped:
            print(f"     - {p}")
        return False
    conf["PathExclusions"] = wanted
    try:
        _jf_req("POST", f"/Plugins/{INTRO_SKIP_PLUGIN_ID}/Configuration", body=conf)
    except Exception as ex:  # noqa: BLE001
        print(f"# intro-skip: 写排除列表失败（不影响）：{ex}")
        return False
    print(f"# intro-skip: 排除列表已更新（{len(wanted)} 项，只分析 "
          f">= {ANALYZE_SKIP_BEFORE_SEASON} 的季度）")
    return True


def _jf_wait_refresh_idle(timeout: int) -> bool:
    """Block until the library scan finishes, bounded by `timeout` seconds.

    Analysing before the scan settles is the whole trap this guards: the refresh
    kicked off by _jellyfin_refresh() is asynchronous, so triggering straight
    after it would fingerprint a library that does not contain the new episode
    yet — a long run that does nothing. The scan is also not instantaneous to
    start, so we first give it a moment to come up Running, then wait it out.
    Returns True when the library is idle, False on timeout/error.
    """
    t0 = time.time()
    deadline = t0 + max(0, timeout)
    started = False
    while time.time() < deadline:
        try:
            task = _jf_task_by_key(JF_REFRESH_TASK_KEY)
        except Exception as ex:  # noqa: BLE001
            print(f"# intro-skip: 查库扫描状态失败（不影响）：{ex}")
            return False
        if task is None:
            return True  # no such task on this server: nothing to wait for
        if (task.get("State") or "") != "Idle":
            started = True
        elif started or time.time() - t0 > INTRO_SKIP_START_GRACE:
            # Idle after we watched it run, or it never came up Running within
            # the grace window (a scan with nothing to do can finish between
            # our POST and our first poll).
            return True
        time.sleep(3)
    print(f"# intro-skip: 等库扫描超时（{timeout}s），本轮不触发分析")
    return False


def intro_skipper_trigger_analysis(*, dry_run: bool = False) -> bool:
    """Run the Intro Skipper detection task once the library scan has settled."""
    if not (INTRO_SKIP_ENABLED and JELLYFIN_API_KEY):
        print("# intro-skip: 未启用或缺 Jellyfin api key，跳过")
        return False
    state = {}
    if INTRO_SKIP_STATE_PATH.exists():
        try:
            state = json.loads(INTRO_SKIP_STATE_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            state = {}
    last = float(state.get("last_trigger") or 0)
    waited = time.time() - last
    throttled = waited < INTRO_SKIP_MIN_GAP
    if throttled:
        print(f"# intro-skip{' [dry-run]' if dry_run else ''}: 距上次触发 "
              f"{waited / 60:.0f} 分钟 (< {INTRO_SKIP_MIN_GAP // 60})，本轮跳过")
        # A dry run writes nothing, so it reports the rest of the picture anyway
        # rather than stopping here and telling the user almost nothing.
        if not dry_run:
            return False
    # Refresh the exclusion list first: a brand-new cour folder must be analysed
    # from its first episode, and the list is what decides that.
    intro_skipper_sync_exclusions(dry_run=dry_run)
    if not dry_run and not _jf_wait_refresh_idle(INTRO_SKIP_REFRESH_WAIT):
        return False
    try:
        task = _jf_task_by_key(INTRO_SKIP_TASK_KEY)
    except Exception as ex:  # noqa: BLE001
        print(f"# intro-skip: 查任务失败（不影响）：{ex}")
        return False
    if task is None:
        print(f"# intro-skip: 未找到任务 {INTRO_SKIP_TASK_KEY}（插件未装？），跳过")
        return False
    if (task.get("State") or "") != "Idle":
        print(f"# intro-skip: 分析任务正在跑（{task.get('State')}），不重复触发")
        return False
    if dry_run:
        refresh = _jf_task_by_key(JF_REFRESH_TASK_KEY)
        print(f"# intro-skip [dry-run]: 会等库扫描（现 "
              f"{(refresh or {}).get('State', 'n/a')}）后触发 {INTRO_SKIP_TASK_KEY} "
              f"id={task['Id']}")
        return False
    try:
        _jf_req("POST", f"/ScheduledTasks/Running/{task['Id']}")
    except Exception as ex:  # noqa: BLE001
        print(f"# intro-skip: 触发分析失败（不影响）：{ex}")
        return False
    state["last_trigger"] = time.time()
    try:
        INTRO_SKIP_STATE_PATH.write_text(
            json.dumps(state, indent=0), encoding="utf-8")
    except Exception as ex:  # noqa: BLE001
        # Losing the stamp only costs an extra trigger next round, never data.
        print(f"# intro-skip: 写节流台账失败（不影响）：{ex}")
    print("# intro-skip: 已触发片头/片尾分析")
    return True


_INTRO_SKIP_LOCK = threading.Lock()
_INTRO_SKIP_INFLIGHT = False


def intro_skipper_analyze_async() -> None:
    """Kick off the trigger on a worker thread so the sync pass never stalls.

    The wait for the library scan can run into minutes, and the rest of the pass
    (prune, autolib, unresolved-scan) still has to happen this round — so this
    must not be inline. One flight at a time: a second pass that lands while the
    first is still waiting would only queue a duplicate trigger.
    """
    global _INTRO_SKIP_INFLIGHT
    if not (INTRO_SKIP_ENABLED and JELLYFIN_API_KEY):
        return
    with _INTRO_SKIP_LOCK:
        if _INTRO_SKIP_INFLIGHT:
            print("# intro-skip: 上一次触发还在等库扫描，本轮不再排队")
            return
        _INTRO_SKIP_INFLIGHT = True

    def _run() -> None:
        global _INTRO_SKIP_INFLIGHT
        try:
            intro_skipper_trigger_analysis()
        except Exception:  # noqa: BLE001
            print("# intro-skip: 触发线程出错（不影响 sync）：")
            traceback.print_exc()
        finally:
            with _INTRO_SKIP_LOCK:
                _INTRO_SKIP_INFLIGHT = False

    threading.Thread(target=_run, name="intro-skip", daemon=True).start()


def _dir_has_video(path: str) -> bool:
    """磁盘上该系列文件夹里是否确有视频文件（命中首个即返回，不全量遍历）。"""
    try:
        root = Path(path)
        if not root.exists():
            return False
        for f in root.rglob("*"):
            if f.is_file() and f.suffix.lower() in MIRROR_VIDEO_EXT:
                return True
    except Exception:  # noqa: BLE001
        pass
    return False


def jellyfin_heal_empty_series(max_fix: int = 10) -> int:
    """修复「空系列」竞态：build_mirror 重建镜像时剧集比系列元数据先入库，导致 Series 的
    PresentationUniqueKey 与子项的 SeriesPresentationUniqueKey 不匹配，Jellyfin 把系列当空壳
    → 前端显示空系列、点播报「Unable to find a valid media source」（文件其实都在）。

    对策：**一次** API 列出所有系列 + 用户态递归集数，挑出「Jellyfin 认为 0 集但磁盘上确有
    视频」的系列，对其递归 FullRefresh（重写子项 SeriesPUK）。正常番 count>0 直接跳过，
    几乎零开销；只在真命中时才刷。返回本轮修复数。
    """
    if not JELLYFIN_API_KEY:
        return 0
    uid = _jf_user_id()  # RecursiveItemCount 需用户态才会被计算，无 uid 则拿不到计数
    if not uid:
        return 0
    try:
        _, res = _jf_req("GET", "/Items", params={
            "userId": uid, "recursive": "true", "includeItemTypes": "Series",
            "fields": "Path,RecursiveItemCount",
        })
    except Exception as ex:  # noqa: BLE001
        print(f"# jellyfin-heal: 取系列列表失败（不影响）：{ex}")
        return 0
    series = (res or {}).get("Items") or []
    empty = [s for s in series if (s.get("RecursiveItemCount") or 0) == 0]
    if not empty:
        return 0  # 绝大多数轮走这里：全程只 1 次列表调用
    # 安全闸：一大片系列同时为空多半是扫描进行中/API 抖动，别批量刷，等下轮
    if series and len(empty) > max(5, len(series) // 4):
        print(f"# jellyfin-heal: {len(empty)}/{len(series)} 系列同时为空，"
              f"疑似扫描进行中，本轮跳过（安全）")
        return 0
    fixed = 0
    for s in empty:
        if fixed >= max_fix:
            break
        path = s.get("Path")
        if not path or not _dir_has_video(path):
            continue  # 磁盘上本就没视频 = 真空系列，不管
        try:
            _jf_req("POST", f"/Items/{s['Id']}/Refresh", params={
                "metadataRefreshMode": "FullRefresh", "imageRefreshMode": "Default",
                "replaceAllMetadata": "false", "replaceAllImages": "false",
                "Recursive": "true",
            })
            fixed += 1
            print(f"# jellyfin-heal: 修复空系列 {s.get('Name')}（递归刷新重写 SeriesPUK）")
        except Exception as ex:  # noqa: BLE001
            print(f"# jellyfin-heal: 刷新失败 {s.get('Name')}：{ex}")
    if fixed:
        print(f"# jellyfin-heal: 本轮修复 {fixed} 个空系列")
    return fixed


def jellyfin_prune_deleted() -> int:
    """让 Jellyfin/BangumiJF 完全镜像 X:\\Bangumi：源里删掉的季度 -> 删 BangumiJF 硬链接 + Jellyfin 库。

    以 `X:\\Bangumi`（用户实际操作的源）为真相，对**所有季度**（含旧番/Ancient）生效。
    **只删 BangumiJF 镜像（硬链接）与库定义，绝不碰 X:\\Bangumi 源文件/做种。**
    多重安全闸：源不存在/为空（疑似盘未挂载）一律中止；一次要删超过半数也中止。
    返回删除的季度数。
    """
    src_root = Path(BANGUMI_LIBRARY)   # X:\Bangumi 真相源
    dst_root = Path(JELLYFIN_MIRROR)   # X:\BangumiJF 镜像
    # —— 安全闸 1/2：源不可用绝不删 ——
    if not src_root.exists():
        print("# jellyfin-prune: 源 X:\\Bangumi 不存在，跳过删除（安全）")
        return 0
    src = {d.name for d in src_root.iterdir() if d.is_dir()}
    if not src:
        print("# jellyfin-prune: 源 X:\\Bangumi 为空，跳过删除（安全，疑似盘未挂载）")
        return 0
    if not dst_root.exists():
        return 0
    mirror_folders = {d.name for d in dst_root.iterdir() if d.is_dir()}
    orphans = sorted(mirror_folders - src)
    if not orphans:
        return 0
    # —— 安全闸 3：一次删太多疑似异常，中止 ——
    if len(orphans) > max(3, len(mirror_folders) // 2):
        print(f"# jellyfin-prune: 异常！将删 {len(orphans)}/{len(mirror_folders)} 个季度，"
              f"疑似源异常，中止（{', '.join(orphans)}）")
        return 0
    import shutil
    try:
        _, vfs = _jf_req("GET", "/Library/VirtualFolders")
    except Exception as ex:  # noqa: BLE001
        print(f"# jellyfin-prune: 取库失败，跳过：{ex}")
        return 0
    libmap = {v["Name"]: v["ItemId"] for v in (vfs or [])}
    # 前缀带尾分隔符，按目录边界比较（避免 "Bangumi" 误判为 "BangumiJF" 的前缀）
    dst_prefix = str(dst_root).rstrip("\\").lower() + "\\"
    src_prefix = str(src_root).rstrip("\\").lower() + "\\"
    deleted = 0
    for name in orphans:
        # 1) 删 Jellyfin 库（只删库定义）
        if name in libmap:
            try:
                _jf_req("DELETE", "/Library/VirtualFolders",
                        params={"name": name, "refreshLibrary": "false"})
                print(f"# jellyfin-prune: 删除 Jellyfin 库 {name}")
            except Exception as ex:  # noqa: BLE001
                print(f"# jellyfin-prune: 删库失败 {name}：{ex}")
        # 2) 删 BangumiJF 硬链接文件夹（双重断言：必须在 BangumiJF 下、绝不在源下）
        target = dst_root / name
        tpath = str(target).rstrip("\\").lower() + "\\"
        if not tpath.startswith(dst_prefix) or tpath.startswith(src_prefix):
            print(f"# jellyfin-prune: 路径安全检查未过，跳过 {target}")
            continue
        try:
            shutil.rmtree(target)
            print(f"# jellyfin-prune: 删除镜像硬链接 {target}")
            deleted += 1
        except Exception as ex:  # noqa: BLE001
            print(f"# jellyfin-prune: 删镜像失败 {target}：{ex}")
    if deleted:
        _jf_reorder_views()
        _jellyfin_refresh()
        print(f"# jellyfin-prune: 联动删除 {deleted} 个季度：{', '.join(orphans)}")
    return deleted


def mirror_prune_orphan_files() -> int:
    """删掉 BangumiJF 里源已不存在的孤儿视频硬链接（dedup/换组删了源文件后的残留）。

    jellyfin_prune_deleted 只在**季度文件夹**层剪枝；本函数补**季度内单个文件**层：
    以 X:\\Bangumi 为真相，镜像里某集视频若在源对应 <cour>/<show>/ 下已无同名文件，
    就删该硬链接（只删镜像、绝不碰源）。这正是「换组/去重后 Jellyfin 还显示旧版本」
    的根因。安全闸：源根不存在/为空（疑似盘未挂载）一律中止；某番在源里一个视频都
    没有时整番跳过（避免下载搬运中的瞬时空态误删）；只删 dst_root 下的视频文件，
    以及同目录已没有对应视频的外挂字幕链接。
    """
    src_root = Path(BANGUMI_LIBRARY)
    dst_root = Path(JELLYFIN_MIRROR)
    if not src_root.exists() or not dst_root.exists():
        return 0
    if not any(d.is_dir() for d in src_root.iterdir()):
        print("# mirror-prune: 源 X:\\Bangumi 为空，跳过（安全，疑似盘未挂载）")
        return 0
    dst_prefix = str(dst_root).rstrip("\\").lower() + "\\"
    pruned = 0
    for cour_dir in dst_root.iterdir():
        if not cour_dir.is_dir() or not _COUR_DIR_RE.match(cour_dir.name):
            continue
        src_cour = src_root / cour_dir.name
        if not src_cour.is_dir():
            continue  # 整个季度不在源 -> 交给 jellyfin_prune_deleted 季度级处理
        for show_dir in cour_dir.iterdir():
            if not show_dir.is_dir():
                continue
            src_show = src_cour / show_dir.name
            if not src_show.is_dir():
                continue  # 整番不在源（改名等）-> 保守跳过
            # name -> the season folders mirror_sync_pass would put it in
            have: dict[str, set[str]] = {}
            for f in src_show.rglob("*"):
                if f.is_file() and f.suffix.lower() in MIRROR_VIDEO_EXT:
                    have.setdefault(f.name, set()).add(
                        _mirror_season(f.relative_to(src_show).parts[:-1]))
            if not have:
                continue  # 源里该番一个视频都没有 -> 疑似瞬时空态，整番跳过
            for link in show_dir.rglob("*"):
                if not link.is_file() or link.suffix.lower() not in MIRROR_VIDEO_EXT:
                    continue
                # A link in the wrong season folder is stale too: extras linked
                # into Season 01 before their folder counted as special.
                season = link.parent.name
                misplaced = (link.name in have and link.parent.parent == show_dir
                             and season in ("Season 00", "Season 01")
                             and season not in have[link.name])
                if link.name in have and not misplaced:
                    continue
                lp = str(link).rstrip("\\").lower()
                if not lp.startswith(dst_prefix):  # 双重断言：只删镜像内
                    continue
                try:
                    link.unlink()
                    pruned += 1
                    print(f"# mirror-prune: 删{'错季' if misplaced else '孤儿'}硬链接 {link}")
                except OSError as ex:
                    print(f"# mirror-prune: 删除失败 {link}：{ex}")
                    continue
                _mirror_drop_nfo(link)
            # Subtitle links go with their video: once no video in the same mirror
            # folder owns the name (pruned just above, or earlier), drop it too.
            for link in show_dir.rglob("*"):
                if not link.is_file() or link.suffix.lower() not in MIRROR_SUB_EXT:
                    continue
                if any(v.is_file() and v.suffix.lower() in MIRROR_VIDEO_EXT
                       and link.name.startswith(v.stem + ".")
                       for v in link.parent.iterdir()):
                    continue
                if not str(link).lower().startswith(dst_prefix):  # 双重断言：只删镜像内
                    continue
                try:
                    link.unlink()
                    pruned += 1
                    print(f"# mirror-prune: 删孤儿字幕硬链接 {link}")
                except OSError as ex:
                    print(f"# mirror-prune: 删除失败 {link}：{ex}")
    if pruned:
        _jellyfin_refresh()
        print(f"# mirror-prune: 清理 {pruned} 个孤儿硬链接")
    return pruned


# --------------------------------------------------------------------------- #
# premiere-watch: 想看列表里的番一开播（首集资源上 mikan）-> 面板提醒 + 自动标在看
# --------------------------------------------------------------------------- #
# 衔接现有下载管线：把「想看」提升为「在看」后，同一轮的 build_plan 读到的就是
# 最新在看列表，于是自动建规则开抓——用户零操作。旧番(< SKIP_BEFORE_SEASON)一律
# 不碰。premiere_seen.json 记已触发过的 bgm_id，防每 5 分钟重复提醒/重复写 bgm。
# 提醒落到 premiere_notify.json，webui 面板读它展示（用户选的「在 autopilot 里发消息」）。


def load_notifications() -> list[dict]:
    if NOTIFY_PATH.exists():
        try:
            return json.loads(NOTIFY_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            return []
    return []


def save_notifications(items: list[dict]) -> None:
    NOTIFY_PATH.write_text(
        json.dumps(items[-200:], ensure_ascii=False, indent=2), encoding="utf-8"
    )


def add_notification(item: dict) -> None:
    items = load_notifications()
    items.append(item)
    save_notifications(items)


# --- 事件日志 --------------------------------------------------------------- #
# premiere_notify.json 是「面板横幅」：一番一条、有 read 状态、被消费后就该消失。
# events.json 是「流水账」：每一集落库、每一次新番订阅各追加一条，只增不改，
# seq 单调递增。消费者（Atrium 消息中心）用 seq 游标增量拉，故：
#   * seq 必须单调，且落盘后才算数（进程重启后从文件续号）；
#   * 写入必须原子——消费者会在本进程重写文件的同一瞬间读同一个路径。

EVENTS_VERSION = 1
EVENTS_MIN_KEEP = 500            # 至少留最新这么多条
EVENTS_MAX_AGE_S = 30 * 86400    # 超出 MIN_KEEP 的部分再按 30 天裁
EVENTS_BACKFILL_WINDOW_S = 48 * 3600
EVENTS_BACKFILL_CAP = 50


def load_events() -> dict:
    """{"version":1,"seq":int,"events":[...]}；缺失/损坏一律返回空壳。

    seq 取文件里的 seq 与实际最大 seq 的较大者：万一文件被手工改过、或某次写入
    只落了一半，也绝不把已发过的号再发一次（重号会让消费者丢事件）。
    """
    if EVENTS_PATH.exists():
        try:
            data = json.loads(EVENTS_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("events"), list):
                events = [e for e in data["events"] if isinstance(e, dict)]
                top = max((int(e.get("seq") or 0) for e in events), default=0)
                return {
                    "version": EVENTS_VERSION,
                    "seq": max(int(data.get("seq") or 0), top),
                    "backfilled": data.get("backfilled") is True,
                    "events": events,
                }
        except Exception:  # noqa: BLE001
            pass
    return {"version": EVENTS_VERSION, "seq": 0, "backfilled": False, "events": []}


def _prune_events(events: list[dict], now: float) -> list[dict]:
    """保留 max(最新 EVENTS_MIN_KEEP 条, 最近 EVENTS_MAX_AGE_S 内的)。"""
    if len(events) <= EVENTS_MIN_KEEP:
        return events
    cutoff = now - EVENTS_MAX_AGE_S
    keep_from = len(events) - EVENTS_MIN_KEEP
    return [e for i, e in enumerate(events)
            if i >= keep_from or float(e.get("ts") or 0) >= cutoff]


def save_events(data: dict) -> None:
    """原子写：消费者随时可能在读，绝不能让它读到半截 JSON。"""
    tmp = EVENTS_PATH.with_name(EVENTS_PATH.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, EVENTS_PATH)


def add_events(items: list[dict], *, mark_backfilled: bool = False) -> int:
    """批量追加事件，返回新增条数。

    每项 {"kind": str, "params": dict, "ts": int|None}；ts 缺省为当前时刻（回填
    历史时显式给文件 mtime）。

    mark_backfilled 必须与事件同一次落盘：先写事件、再写标记的话，中间崩一次
    就会在下一轮把同一批历史重新回填一遍。
    """
    if not items and not mark_backfilled:
        return 0
    data = load_events()
    seq = int(data.get("seq") or 0)
    now = time.time()
    for it in items:
        seq += 1
        ts = it.get("ts")
        data["events"].append({
            "seq": seq,
            "kind": it["kind"],
            # `or now` would silently rewrite a legitimate ts of 0
            "ts": int(now if ts is None else ts),
            "params": it.get("params") or {},
        })
    data["seq"] = seq
    data["events"] = _prune_events(data["events"], now)
    if mark_backfilled:
        data["backfilled"] = True
    save_events(data)
    return len(items)


def add_event(kind: str, params: dict) -> None:
    add_events([{"kind": kind, "params": params}])


def load_premiere_seen() -> set[str]:
    if PREMIERE_SEEN_PATH.exists():
        try:
            return set(json.loads(PREMIERE_SEEN_PATH.read_text(encoding="utf-8")))
        except Exception:  # noqa: BLE001
            return set()
    return set()


def save_premiere_seen(seen: set[str]) -> None:
    PREMIERE_SEEN_PATH.write_text(json.dumps(sorted(seen)), encoding="utf-8")


# --- 未匹配 mikan 的番：面板横幅的状态镜像 --------------------------------- #
# 与开播提醒（一次性事件、一周过期）不同，「解析不到 mikan」是持续状态：番没修好
# 就一直在。所以这里不是事件队列，而是每轮 sync 覆盖写的当前快照——番一旦解析成功
# （别名搜索命中 / 填了 mikan_overrides.json），下轮自动从快照消失、横幅自清。
# dismissed 让用户压住不关心的番，但它仍在快照里（状态还在），只是不再弹横幅。


def load_unresolved() -> list[dict]:
    if UNRESOLVED_PATH.exists():
        try:
            return json.loads(UNRESOLVED_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            return []
    return []


def save_unresolved(items: list[dict]) -> None:
    # Atomic: both the daemon's scan and the panel's manual resolve write this
    # file from separate processes — a torn write must never be readable.
    tmp = UNRESOLVED_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, UNRESOLVED_PATH)


def scan_unresolved(user: str, *, ctx: "SyncContext | None" = None) -> list[dict]:
    """Refresh unresolved.json to mirror shows that currently miss mikan.

    Scans 想看+在看 (new-season only; old shows are manual and never touched),
    resolves each, and keeps the ones that come back UNRESOLVED. Prior dismissed
    flags and first-seen timestamps are carried over by bgm_id; entries that now
    resolve (or are no longer collected) simply drop out -> the panel banner
    clears itself. Returns the (non-dismissed) list actually worth surfacing.

    Resolution here uses force_search=True: the whole point is to clear the banner
    the instant mikan indexes a show, so a cached negative must never suppress a
    fresh search (negatives are never persisted anyway).
    """
    ctx = ctx or SyncContext(user)
    prev = {str(it.get("bgm_id")): it for it in load_unresolved()}
    now = datetime.datetime.now().isoformat(timespec="seconds")
    today = datetime.date.today().isoformat()
    span_cache = ctx.span
    air_cache = ctx.span   # show_premiere_date now reads the span cache
    # Hand-resolved one-shots (manual_resolve imports) map to NO mikan bangumi —
    # there is nothing left to find, so warning about them forever is noise.
    manual_ids = {int(v["bgm_id"]) for v in load_manual_imports().values()
                  if v.get("bgm_id")}
    seen_ids: set[str] = set()
    out: list[dict] = []
    shows: list[tuple[int, dict]] = []
    for ctype in (3, 1):  # 在看, 想看
        try:
            shows.extend((ctype, s) for s in ctx.collection(ctype))
        except Exception as ex:  # noqa: BLE001
            print(f"# unresolved-scan: 读取收藏({ctype})失败，跳过：{ex}")
    manual_ids.update(maps.ids()[0])
    for ctype, s in shows:
        gkey = str(s["bgm_id"])
        if gkey in seen_ids:
            continue
        seen_ids.add(gkey)
        if s["bgm_id"] in manual_ids:
            continue  # 已手动导入认领 -> 不再上榜
        still = cour_still_airing(s["bgm_id"], calendar_season_of(s["date"]), span_cache)
        if is_manual_old_show(s["date"], s["bgm_id"], still):
            continue
        # 只报「已开播却解析不到」的真故障——未开播的想看番 mikan 本就没条目，
        # 不是名字对不上，列出来只会是噪音。开播日未知的在看番按已开播处理。
        pdate = show_premiere_date(s["bgm_id"], s["date"], air_cache)
        aired = (pdate is not None and today >= pdate) or (pdate is None and ctype == 3)
        if not aired:
            continue
        try:
            # Normal cached resolve: a resolved show is a 0-network cache hit (drops off
            # the banner); an unresolved show is a cache MISS (negatives are never
            # persisted) -> a fresh search runs every pass, so the banner clears the
            # instant mikan indexes it. No force_search needed — it would only re-search
            # the already-resolved shows for nothing.
            r = ctx.resolve(s)
        except Exception:  # noqa: BLE001
            continue
        if r.get("mikan_id"):
            continue  # 解析成功 -> 不上榜
        old = prev.get(gkey, {})
        out.append({
            "bgm_id": s["bgm_id"],
            "title": s["name_cn"] or s["name"],
            "title_jp": s["name"],
            "date": s["date"],
            "season": season_of(s["date"]),
            "image": s.get("image", ""),
            "detected_at": old.get("detected_at") or now,
            "dismissed": bool(old.get("dismissed", False)),
        })
    save_unresolved(out)
    surfaced = [e for e in out if not e["dismissed"]]
    if surfaced:
        names = "、".join(f"{e['title']}({e['bgm_id']})" for e in surfaced)
        print(f"# ⚠ 未匹配 mikan {len(surfaced)} 部：{names}")
    return out


def _premiere_overrides() -> dict:
    """Optional manual override map bgm_id(str) -> 'YYYY-MM-DD'. Empty when unused."""
    if PREMIERE_TIMES_PATH.exists():
        try:
            return json.loads(PREMIERE_TIMES_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            return {}
    return {}


def bgm_first_airdate(subject_id: int, cache: dict[int, dict]) -> str | None:
    """Earliest 本篇 episode airdate 'YYYY-MM-DD' from bgm (= premiere), None if unknown.

    This is the self-maintaining premiere signal: bgm's community fills per-episode
    airdates weeks ahead. Now a thin view over bgm_episode_span (same /v0/episodes
    fetch), so first-airdate shares the persistent span cache and its finished-forever
    / 24h-TTL logic — the episodes endpoint is hit at most once per subject per pass
    instead of separately by the span and premiere paths. NOTE: `cache` is now a
    span cache (bgm_id -> {'first','last','count','_ts'}), not the old date-only dict.
    """
    return bgm_episode_span(subject_id, cache)["first"]


def show_premiere_date(bgm_id: int, subject_date: str, cache: dict[int, str | None]) -> str | None:
    """Date (YYYY-MM-DD) before which the show must NOT be auto-marked 在看.

    Priority: manual premiere_times.json override > bgm first-episode airdate > bgm
    subject date. None only when bgm has no date at all (brand-new show); then there is
    no date gate and the 先行 name/size/pubDate filters are the only guard.
    """
    ov = _premiere_overrides().get(str(bgm_id))
    if ov:
        return str(ov)[:10]
    ad = bgm_first_airdate(bgm_id, cache)
    sd = (subject_date or "").strip()
    bgm_date = ad or (sd[:10] if re.match(r"\d{4}-\d{2}-\d{2}", sd) else None)
    # bgm often files the TV-station date, a few days after the web simulcast has
    # already aired (Romelia Senki: bgm 10-05, AniList + the mikan CR rip 10-03).
    # Whichever source says the show aired first wins; the 先行 name/size/pubDate
    # filters still guard against pre-air releases.
    al = _anilist_airdate(bgm_id)
    if al and (not bgm_date or al < bgm_date):
        return al
    return bgm_date


def _anilist_airdate(bgm_id: int) -> str | None:
    """JST calendar date of the show's first broadcast per AniList, read from the
    airing_cache.json the panel fills (webui.show_air_info). None when unknown."""
    path = Path(__file__).with_name("airing_cache.json")
    try:
        ent = json.loads(path.read_text(encoding="utf-8")).get(str(bgm_id)) or {}
    except Exception:  # noqa: BLE001
        return None
    at = ent.get("at")
    if isinstance(at, (int, float)) and at > 0:
        jst = datetime.timezone(datetime.timedelta(hours=9))
        return datetime.datetime.fromtimestamp(at, jst).date().isoformat()
    d = ent.get("date")
    return d if isinstance(d, str) and re.match(r"\d{4}-\d{2}-\d{2}$", d) else None


def whole_season_drop(bgm_id: int | None, span_cache: dict) -> bool:
    """Did every episode air on one day (a Netflix-style release)?

    Such a show only ever gets season packs: 愚者之夜 put all 12 episodes out on
    2026-11-26, and every mikan release of it is a 01-12 pack of 11-13 GB.
    """
    if not bgm_id:
        return False
    try:
        sp = bgm_episode_span(int(bgm_id), span_cache)
    except Exception:  # noqa: BLE001
        return False
    return bool(sp.get("first")) and sp.get("first") == sp.get("last") \
        and int(sp.get("count") or 0) > 1


def one_shot_show(bgm_id: int | None, span_cache: dict, eps: int | None = None) -> bool:
    """Is the show a single release: a movie, or a season that aired all at once?

    Such a show is downloaded once. The rule wants a simplified-subs release,
    and as soon as one torrent is in qB the rule, the feed and the mikan
    subscription go (see retire_one_shot_rules). Files and seeding stay.
    """
    return one_shot_verdict(bgm_id, span_cache, eps)[0]


def one_shot_verdict(bgm_id: int | None, span_cache: dict,
                     eps: int | None = None) -> tuple[bool, bool]:
    """(one_shot, settled). Unsettled means the rules guessed and the local
    model has been asked; anything that cannot be undone waits for it.

    Settled: bgm calls it a 剧场版; the model has answered; the schedule is
    plain (one day for every episode, or several dates). Unsettled: bgm lists
    no episodes, or exactly one on a subject that is not a 剧场版 (STEEL BALL
    RUN's rule resolved to its one-episode prequel and was read as a movie).
    """
    if eps == 1:
        return True, True
    if not bgm_id:
        return False, True
    bgm_id = int(bgm_id)
    if bgm_subject_platform(bgm_id) == "剧场版":
        return True, True
    v = llm_judge.verdict(f"show:{bgm_id}", LLM["min_confidence"]) if LLM["enabled"] else None
    if v and v.get("kind") != "unknown":
        return v["kind"] in ("movie", "one_shot_season"), True
    try:
        sp = bgm_episode_span(bgm_id, span_cache)
    except Exception:  # noqa: BLE001
        return False, False
    count = int(sp.get("count") or 0)
    if count <= 1:
        if not LLM["enabled"]:
            return count == 1, False
        # The model answered but was not sure: it will not be asked again, so
        # waiting on it would hold the rule forever. Go with the rules' guess.
        if llm_judge.answer(f"show:{bgm_id}"):
            return count == 1, True
        llm_judge.enqueue(f"show:{bgm_id}", {"bgm_id": bgm_id})
        return count == 1, False
    return whole_season_drop(bgm_id, span_cache), True


_PLATFORM_CACHE: dict[int, str] = {}


def bgm_subject_platform(bgm_id: int) -> str | None:
    """bgm's type for a subject: TV, WEB, OVA, 剧场版 ... None if bgm did not answer.

    Cached for the life of the process: a subject's type does not change, and
    one_shot_show runs for every rule on every pass.
    """
    if bgm_id in _PLATFORM_CACHE:
        return _PLATFORM_CACHE[bgm_id]
    try:
        d = json.loads(http_get(f"{BGM_API}/v0/subjects/{bgm_id}", retries=2)
                       .decode("utf-8", "replace"))
    except Exception as ex:  # noqa: BLE001
        if not _bgm_said_no(ex):
            return None
        d = {}
    _PLATFORM_CACHE[bgm_id] = str(d.get("platform") or "")
    return _PLATFORM_CACHE[bgm_id]


# A one-shot release must carry simplified subtitles (2026-12-19: for every
# movie and season pack). Written as a qB regex (qB matches rule regexes
# case-insensitively) so the Latin tags count too: CHS / SC / GB / zh-Hans,
# also glued to a jp/cn prefix (JPSC). A letter or digit on either side is not
# a tag, so DISC, SCENE and a 1.5GB size never pass.
_SIMPLIFIED_LATIN = "chs|sc|gb|zh-?hans"
ONE_SHOT_MUST_CONTAIN = str(CONFIG.get(
    "one_shot_must_contain",
    rf"简|(?<![a-z0-9])(?:jp|cn)?(?:{_SIMPLIFIED_LATIN})\d*(?![a-z0-9])"))
# Rules made before the regex asked for the plain substring 简.
LEGACY_ONE_SHOT_MUST_CONTAIN = {"简"}
_SIMPLIFIED_RE = re.compile(ONE_SHOT_MUST_CONTAIN, re.I)


def is_one_shot_filter(must_contain: str | None) -> bool:
    """Was this rule made as a one-shot (by its mustContain)?"""
    mc = must_contain or ""
    return mc == ONE_SHOT_MUST_CONTAIN or mc in LEGACY_ONE_SHOT_MUST_CONTAIN


def has_simplified_subs(name: str) -> bool:
    """Does a release name say it carries simplified Chinese subtitles?"""
    return bool(_SIMPLIFIED_RE.search(name or ""))


def one_shot_done_ids() -> set[int]:
    """bgm ids whose one-shot release was already taken (rule retired)."""
    return {int(v["bgm_id"]) for v in load_manual_imports().values()
            if v.get("one_shot") and v.get("bgm_id")}


_CHINESE_SUB_RE = re.compile(
    r"简|繁|中文|中字|(?<![a-z0-9])(?:jp|cn)?(?:chs|cht|sc|tc|gb|big5|zh-?hans|zh-?hant)\d*(?![a-z0-9])",
    re.I)


def _has_chinese_subs(name: str) -> bool:
    """Does the torrent name say it carries Chinese subtitles?"""
    return bool(_CHINESE_SUB_RE.search(name))


_FEED_RELEASED: dict[tuple, tuple[float, bool]] = {}


def feed_released(url: str, *, not_before: str | None = None,
                  packs_ok: bool = False) -> bool:
    """True if a mikan feed carries >=1 episode a viewer could watch.

    2026-12-20 主人: a 先行 release counts, so the show has aired once any fansub
    resource is out, whatever bgm's date says. Rejected: trailers by name
    (advance_keywords, default 予告), items over max_episode_bytes (a batch/BD
    pack; allowed for a whole-season drop), and, only when `not_before` is given,
    items posted before it. That is for a borrowed feed, where everything older
    belongs to the predecessor. Cached for four minutes, so one pass asks once.
    """
    key = (url, not_before, packs_ok)
    hit = _FEED_RELEASED.get(key)
    if hit and time.time() - hit[0] < 240:
        return hit[1]
    try:
        x = http_get(url).decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        return False   # unreachable is not an answer; not cached
    kws = [str(k).lower() for k in CONFIG.get("advance_keywords", ["予告"])]
    max_bytes = int(CONFIG.get("max_episode_bytes", 2 * 1024 ** 3))
    ok = False
    for m in re.finditer(r"<item>(.*?)</item>", x, re.S):
        item = m.group(1)
        tm = re.search(r"<title>(.*?)</title>", item, re.S)
        title = html.unescape(tm.group(1)).lower() if tm else ""
        if any(k in title for k in kws):
            continue  # 预告/PV
        sm = (re.search(r'length="(\d+)"', item)
              or re.search(r"<contentLength>(\d+)</contentLength>", item))
        if sm and int(sm.group(1)) > max_bytes and not packs_ok:
            continue  # >2GB，疑似合集/BD 包（一次放完整季的番只有合集包，放行）
        if not_before:
            dm = re.search(r"(\d{4}-\d{2}-\d{2})", item)  # torrent pubDate (ISO)
            if dm and dm.group(1) < not_before:
                continue  # 借来的条目里开播前的片属于前作
        ok = True
        break
    _FEED_RELEASED[key] = (time.time(), ok)
    return ok


def mikan_feed_real_episodes(mikan_id: int, subgroup: int, not_before: str | None = None,
                             *, packs_ok: bool = False) -> bool:
    """feed_released for one subgroup's feed of a mikan entry."""
    return feed_released(feed_url(mikan_id, subgroup), not_before=not_before,
                         packs_ok=packs_ok)


# 先行版最早一般提前一两周放；离 bgm 开播日更远的想看番不每轮去敲 mikan。
EARLY_RELEASE_LOOKAHEAD_DAYS = int(CONFIG.get("early_release_lookahead_days", 30))


def _days_until(pdate: str) -> int:
    try:
        return (datetime.date.fromisoformat(pdate) - datetime.date.today()).days
    except ValueError:
        return 0


def premiere_watch_pass(user: str, token: str | None = None, *,
                        ctx: "SyncContext | None" = None, dry_run: bool = False) -> None:
    """Detect 想看 shows that just premiered; notify the panel + promote to 在看.

    A show has premiered once its chosen subgroup feed carries a watchable episode
    (`feed_released`; 先行 releases count since 2026-12-20), even ahead of bgm's
    premiere date. Shows whose bgm premiere is more than
    EARLY_RELEASE_LOOKAHEAD_DAYS away are not checked yet. A borrowed feed (the
    predecessor's mikan entry) still needs the date: only items posted on or
    after it belong to this show.
    Old shows (< SKIP_BEFORE_SEASON) are never touched. When premiere_auto_watch is on and
    a token is available the show is flipped to 在看, which the same sync pass's build_plan
    turns into a qB rule automatically. premiere_seen.json prevents re-firing.
    """
    ctx = ctx or SyncContext(user, token)
    try:
        wishlist = ctx.collection(1)
    except Exception as ex:  # noqa: BLE001
        print(f"# premiere: 读取想看列表失败，跳过：{ex}")
        return
    auto = bool(CONFIG.get("premiere_auto_watch", True))
    seen = load_premiere_seen()
    span_cache = ctx.span   # bgm_first_airdate now reads the shared span cache
    today = datetime.date.today().isoformat()
    fired = 0
    mapped = maps.ids()[0]
    for s in wishlist:
        if s["bgm_id"] in mapped:
            continue
        gkey = str(s["bgm_id"])
        still = cour_still_airing(s["bgm_id"], calendar_season_of(s["date"]), span_cache)
        if gkey in seen or is_manual_old_show(s["date"], s["bgm_id"], still):
            continue
        # 离开播还远的先不查；近了就看字幕组有没有放出（先行也算）
        pdate = show_premiere_date(s["bgm_id"], s["date"], span_cache)
        if pdate and today < pdate and _days_until(pdate) > EARLY_RELEASE_LOOKAHEAD_DAYS:
            continue
        try:
            r = ctx.resolve(s)
        except Exception:  # noqa: BLE001
            continue
        mid, gid = r["mikan_id"], r["subgroup"]
        if not mid or not gid or r["confidence"] == "UNRESOLVED":
            continue  # mikan 还没条目
        # 防线C：名字猜中的条目若属于别的 subject（多半是前作：不才恶女第2部分
        # 猜到了第一季的 4012），那个 feed 里现有的片全是前作的。没有开播日期就
        # 分不出哪些是这一季的，宁可等 bgm 填上日期或 mikan 开新条目。
        owner_of_feed = None
        if _is_guess(r["confidence"]):
            owner_of_feed = borrowed_from(r, ctx.rule_bgmid)
            if owner_of_feed is _NO_ANSWER or (owner_of_feed and not pdate):
                continue
            if pdate and today < pdate:
                # 名字猜中的条目，mikan 页没认这个 bgm id：可能是前作（暗杀者第二季
                # 猜到第一季 2568，第一季的 12 集被当成先行，提前误报开播）。先行只认
                # 页面点名这部番的条目；猜中的照旧等到开播日。
                continue
        # 所选组 feed 里有≥1条能看的片（先行也算；预告、>2GB 包不算）
        if not mikan_feed_real_episodes(
                mid, gid, pdate if owner_of_feed else None,
                packs_ok=one_shot_show(s["bgm_id"], span_cache, s.get("eps"))):
            continue
        title = s["name_cn"] or s["name"]
        if dry_run:
            print(f"   [premiere][dry] 会提醒开播 + 标在看: {title} "
                  f"(bgm {s['bgm_id']}, 开播 {pdate}, mikan {mid}/{r['subgroup_name']})")
            fired += 1
            continue
        promoted = False
        if auto and token:
            try:
                bgm_set_collection_type(token, s["bgm_id"], 3)
                promoted = True
                ctx.record_write(s["bgm_id"], 3)  # make 在看 visible to this pass's build_plan
                # The premiere card carries "auto-subscribed" — tell this pass's apply
                # not to also fire a show.subscribed card for the same act.
                ctx.promoted_this_run.add(int(s["bgm_id"]))
                print(f"   [premiere] ✓ 已标在看: {title} (bgm {s['bgm_id']})")
            except Exception as ex:  # noqa: BLE001
                print(f"   [premiere] ! 标在看失败 {title}: {ex}")
        add_notification({
            "bgm_id": s["bgm_id"],
            "title": title,
            "title_jp": s["name"],
            "date": s["date"],
            "season": season_of(s["date"]),
            "premiere_date": pdate,
            "image": s.get("image", ""),
            "mikan_id": mid,
            "subgroup": gid,
            "subgroup_name": r["subgroup_name"],
            "detected_at": datetime.datetime.now().isoformat(timespec="seconds"),
            "promoted": promoted,
            "read": False,
        })
        seen.add(gkey)
        save_premiere_seen(seen)
        print(f"   [premiere] ✓ 开播提醒已推送: {title}（{r['subgroup_name']}，开播 {pdate}）")
        fired += 1
    if dry_run:
        print(f"# premiere [dry-run]: 命中 {fired} 部（未写 bgm/未记状态）")
    else:
        print(f"# premiere: 本轮新开播 {fired} 部")


def _released_episodes(ctx: "SyncContext") -> dict[int, set] | None:
    """bgm_id -> episode numbers the fansub has released and qB holds in full.

    A finished torrent that names no episode (a season pack) adds "pack". None
    when qB cannot be read, so callers check bgm instead of guessing.
    """
    try:
        torrents = qb_get_json("/api/v2/torrents/info")
        rules = ctx.rules()
    except Exception:  # noqa: BLE001
        return None
    # rule folder -> bgm_id from caches only (the resolve cache, then whatever
    # rule_bgm_id already learned): asking mikan here stalled the pass when it was slow.
    mikan_to_bgm = {int(v["mikan_id"]): int(k) for k, v in ctx.resolve_disk.items()
                    if isinstance(v, dict) and v.get("mikan_id")}
    mikan_to_bgm.update({m: b for m, b in ctx.rule_bgmid.items() if b})
    path_to_bgm: dict[str, int] = {}
    for rdef in rules.values():
        sp = (rdef.get("savePath") or "").replace("\\", "/").rstrip("/").lower()
        for f in rdef.get("affectedFeeds", []):
            m = re.search(r"bangumiId=(\d+)", f)
            if sp and m and int(m.group(1)) in mikan_to_bgm:
                path_to_bgm[sp] = mikan_to_bgm[int(m.group(1))]
    out: dict[int, set] = {b: set() for b in path_to_bgm.values()}
    for t in torrents:
        if float(t.get("progress") or 0) < 1:
            continue
        sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
        bid = path_to_bgm.get(sp)
        if not bid:
            continue
        ep = parse_episode(t.get("name") or "")
        out[bid].add("pack" if ep is None else ep)
    return out


def autocomplete_watched_pass(user: str, token: str | None = None, *,
                              ctx: "SyncContext | None" = None, dry_run: bool = False) -> None:
    """在看番的本篇全部看过 -> 自动把该 subject 标看过(type 2)。

    只收满足全部三条的番：① 本篇集数>0；② 每一集本篇都已标看过；③ finale 已开播
    （所有本篇 airdate<=今天，或已标看过：字幕组放出就算播出）。第③条杜绝「番还在播、bgm 只列了已播集、恰好都看了」
    被提前收掉、qB 规则被误删停更。旧番(< SKIP_BEFORE_SEASON，非 pin、非在播长番豁免)
    按红线跳过不碰，与 reconcile/mark-watched/premiere 完全一致（走 is_manual_old_show
    + cour_still_airing）。标看过后既有 reconcile_removed 会顺手删 qB 规则、留 mikan
    订阅+本地文件；面板推一条「已看完」横幅。--dry-run 只报告不写 bgm、不推横幅。
    """
    if not token:
        print("# autocomplete: 未配置 bgm_access_token，跳过")
        return
    ctx = ctx or SyncContext(user, token)
    try:
        watching = ctx.collection(3)
    except Exception as ex:  # noqa: BLE001
        print(f"# autocomplete: 读取在看列表失败，跳过：{ex}")
        return
    span_cache = ctx.span
    today = str(datetime.date.today())
    released = _released_episodes(ctx)
    done = 0
    mapped = maps.ids()[0]
    for s in watching:
        bgm_id = s["bgm_id"]
        sea = calendar_season_of(s["date"])
        if bgm_id not in mapped and is_manual_old_show(s["date"], bgm_id,
                              cour_still_airing(bgm_id, sea, span_cache)):
            continue
        # 廉价预筛：finale 尚未开播的番绝不可能收满 -> 用（几乎免费的）span 缓存的末集
        # airdate 跳过，省掉每轮对全部在看番的逐个 bgm_watched_progress 联网调用（最大的
        # 剩余 bgm 成本）。span 缺失/None 时不跳（保守），仍走下面的实时进度校验；提前收番
        # 依旧由实时 bgm_watched_progress 的 finale_aired 把关，绝不会因 span 陈旧而误收。
        # 看完的下限是字幕组放出，不是 bgm 的 airdate：bgm 末集日期未到、但本地已经
        # 收齐 bgm 所列的每一集（或有整季包），照样去查进度。
        sp = bgm_episode_span(bgm_id, span_cache)
        last = sp.get("last")
        got = released.get(bgm_id) if released is not None else None
        if last and last > today and got is not None and not (
                "pack" in got or len(got) >= int(sp.get("count") or 0) > 0):
            continue
        title = s["name_cn"] or s["name"]
        try:
            total, watched, finale_aired = bgm_watched_progress(token, bgm_id)
        except Exception as ex:  # noqa: BLE001
            print(f"   [autocomplete] ! 读进度失败 {title} (bgm {bgm_id}): {ex}")
            continue
        if total == 0 or watched < total or not finale_aired:
            continue
        if dry_run:
            print(f"   [autocomplete][dry] 会标看过: {title} "
                  f"(bgm {bgm_id}, 本篇 {watched}/{total} 全看过, finale 已播)")
            done += 1
            continue
        try:
            bgm_set_collection_type(token, bgm_id, 2)
            ctx.record_write(bgm_id, 2)  # make 看过 visible to this pass's reconcile teardown
            print(f"   [autocomplete] ✓ 已标看过: {title} (bgm {bgm_id}, {total} 集全看完)")
        except Exception as ex:  # noqa: BLE001
            print(f"   [autocomplete] ! 标看过失败 {title} (bgm {bgm_id}): {ex}")
            continue
        add_notification({
            "kind": "completed",
            "bgm_id": bgm_id,
            "title": title,
            "title_jp": s["name"],
            "date": s["date"],
            "season": sea,
            "eps_total": total,
            "image": s.get("image", ""),
            "detected_at": datetime.datetime.now().isoformat(timespec="seconds"),
            "read": False,
        })
        done += 1
    if dry_run:
        print(f"# autocomplete [dry-run]: 命中 {done} 部（未写 bgm/未推横幅）")
    else:
        print(f"# autocomplete: 本轮自动标看过 {done} 部")


# --------------------------------------------------------------------------- #
# 同组同集多版本取舍：prefer-variant 去重 + 规则黑名单自愈
# --------------------------------------------------------------------------- #
# 集号有两种常见写法，都要认：
#   * 「- 01」式：番名 - NN 后接括号（Dynamis 等日式命名，NN 可带 v2/.5）
#   * 「[01]」式：独立方/花括号里 1~3 位数字（喵萌等中文组）。限 1~3 位并要求
#     数字紧贴左括号 + 右括号收尾，避开 [1080p]（4 位+p）、hash [3D84C9F9]、
#     位深 [10bit]、季号 [S01] 等。
_EP_DASH_RE = re.compile(r"-\s*(\d{1,4})(?:\.\d+)?(?:v\d+)?\s*(?=[\(\[【（])")
_EP_BRACKET_RE = re.compile(r"[\[【（](\d{1,3})(?:\.\d+)?(?:v\d+)?[\]】）]")
_COUR_IN_PATH_RE = re.compile(r"/(\d{4}\.\d{2})/")


def _tag_hit(tag: str, low: str) -> bool:
    """标签是否出现在（已小写的）种子名里。

    纯 ASCII 字母数字标签（如 CR/Baha）按整词边界匹配，防「CR」命中别的词；
    含非 ASCII 的标签（如 简/繁/CHS 里的 CJK）直接子串匹配。
    """
    t = tag.strip().lower()
    if not t:
        return False
    if t.isascii() and t.isalnum():
        return bool(re.search(rf"(?<![a-z0-9]){re.escape(t)}(?![a-z0-9])", low))
    return t in low


def _rank_in(name: str, tags: list[str]) -> int | None:
    """种子名在一个优先级标签表里的序号（越小越优）；都不命中返回 None。"""
    low = name.lower()
    for i, tag in enumerate(tags):
        if _tag_hit(tag, low):
            return i
    return None


def _source_rank(name: str) -> int | None:
    """源维度序号（越小越优）；无任何已知源返回 None。

    SOURCE_PRIORITY 里的源排在前（0..n-1）；SOURCE_BLACKLIST 里的源紧随其后
    （n..），这样同集里只要有更优的兄弟，黑名单源（如规则生效前漏下的历史
    ABEMA）也会被一并清掉；但若某集只剩黑名单源、别无替代，则不动，不盲删唯一副本。
    """
    return _rank_in(name, SOURCE_PRIORITY + SOURCE_BLACKLIST)


def _lang_marker_hit(marker: str, low: str) -> bool:
    """单个语言标记是否命中（已小写的）种子名。

    CJK 标记（简/繁/简日…）直接子串匹配；拉丁缩写（chs/sc/gb/cht/tc/big5）允许粘
    在 jp/cn 语言前缀后（认出 jpsc/jptc），并可带尾随数字（gb2312/big5），但要求
    左右都不是字母，故不会命中 "disc"/"watch" 这类词的中段。
    """
    m = marker.strip().lower()
    if not m:
        return False
    if not m.isascii():  # CJK 标记 -> 子串
        return m in low
    return bool(re.search(rf"(?<![a-z])(?:jp|cn)?{re.escape(m)}\d*(?![a-z])", low))


def _lang_rank(name: str) -> int | None:
    """语言维度序号（越小越优，简＞繁）；无任何已知语言标签返回 None。

    每档是一组同义标记，命中该组任一标记即算该档。简体档在前，繁体档在后。
    """
    low = name.lower()
    for i, group in enumerate(LANG_PRIORITY):
        if any(_lang_marker_hit(mk, low) for mk in group):
            return i
    return None


# 取舍维度，按优先级从高到低排列——先比源，源相同再比语言。每项 (取值函数)。
# 注意：修正版（v2/v3…）不在此列——它只作最低优先级 tiebreaker（见 _variant_rank），
# 且刻意不进 _has_known_variant_tag，以免把「纯无标签」种子误判成可删对象。
_VARIANT_DIMS = (_source_rank, _lang_rank)


def _rev_rank(name: str) -> int:
    """修正版序号：'[V2]' / '04v2' / ' v3 ' -> 2、3…；无标签 = 1（原始版）。

    越小越优——同集若源、语言全打平，只留版本号最小的那版（即已下好的原始版），
    删掉后来补发的 V2/V3…（主人「凡是看到 v2 都不要再下一遍」）。正则要求 v 前后
    都不是字母（re.I 下 [a-z] 亦含大写），故只吃独立的「v+数字」标记，不会误命中
    'AVC' 的 V、'VCB-Studio' 的 V 等；'04v2' 里 v 前是数字，照样吃到。
    """
    m = re.search(r"(?<![a-z])v(\d+)(?![a-z])", name.rsplit(".", 1)[0], re.I)
    return int(m.group(1)) if m else 1


def _variant_rank(name: str) -> tuple[float, ...]:
    """跨维度的复合序号元组（字典序比较，越小越优）；某维度无标签记为 +∞。

    末位追加修正版序号（原始版=1，越小越优），作为源/语言全打平后的最后 tiebreaker。
    """
    quality = tuple(
        (r if r is not None else math.inf) for r in (d(name) for d in _VARIANT_DIMS))
    return quality + (_rev_rank(name),)


def _has_known_variant_tag(name: str) -> bool:
    """种子名是否至少在一个维度里带可识别标签（无标签者永不当删除对象）。"""
    return any(d(name) is not None for d in _VARIANT_DIMS)


# 整季/合集包（如 LoliHouse 完结后补发的 `[01-12]`）：RSS 规则是逐条匹配，一个
# 已追完的番的 feed 里冒出合集包也会被抓下，白占几 GB 且与已有单集完全重复。
# 非正则规则表达不了集数区间，所以只能下载后删。
_BATCH_RANGE_RE = re.compile(
    r"[\[(（【]\s*(?:第\s*)?(\d{1,3})\s*[-~～]\s*(\d{1,3})\s*(?:话|話|集|END|Fin)?"
    r"\s*(?:\+\s*[A-Za-z0-9]+\s*)?[\])）】]", re.I)
_BATCH_WORDS = ("合集", "全集", "batch", "整季", "complete series", "bdbox", "bd-box")


def _is_batch_pack(name: str) -> bool:
    """种子名是否是整季/合集包（集数区间 `[01-12]` 或 合集/Batch 等字样）。"""
    if not CONFIG.get("reject_batch_packs", True):
        return False
    low = name.lower()
    if any(w in low for w in _BATCH_WORDS):
        return True
    return any(int(a) < int(b) for a, b in _BATCH_RANGE_RE.findall(name))


def _hard_reject(name: str) -> bool:
    """种子名是否命中生肉硬拒绝标记（Netflix/Amazon/… 无中文字幕的双语生肉）。

    先把点/空格/下划线归一成单空格，再子串匹配 HARD_REJECT_TAGS——故 "NF.WEB-DL"
    与 "NF WEB-DL" 一视同仁。用于下载后无条件删除，不参与版本排序。
    """
    if not HARD_REJECT_TAGS:
        return False
    norm = re.sub(r"[ ._]+", " ", name.lower())
    return any(t in norm for t in HARD_REJECT_TAGS)


def _episode_key(name: str) -> str | None:
    """从种子名抽集号（'... - 01 (Baha ...)' 或 '...[01][1080p]' -> '1'）。

    先试「- 01」式，不中再试「[01]」式；都抽不到返回 None（则该种子不参与去重）。
    """
    m = _EP_DASH_RE.search(name) or _EP_BRACKET_RE.search(name)
    return str(int(m.group(1))) if m else None


def _cour_of_torrent(t: dict) -> str | None:
    """从 save_path/content_path 里读出季度串 'YYYY.MM'；读不到返回 None。"""
    for p in (t.get("save_path"), t.get("content_path")):
        m = _COUR_IN_PATH_RE.search((p or "").replace("\\", "/"))
        if m:
            return m.group(1)
    return None


def _torrent_bgm_id(t: dict, rule_by_path: dict[str, dict],
                    mikan_cache: dict[int, int | None]) -> int | None:
    """Resolve a torrent's bgm subject id via its save_path -> qB rule -> feed."""
    sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
    rdef = rule_by_path.get(sp)
    return rule_bgm_id(rdef, mikan_cache) if rdef else None


def reconcile_mikan_moves(ctx: "SyncContext", *, dry_run: bool = False) -> int:
    """Re-point a rule when mikan moves the show out from under its feed.

    A show whose mikan entry does not exist yet at resolve time falls to the
    tier-3 name match and binds to the nearest title — for a cour bgm split in
    two that is the *other* half. Re:Zero 4th season: bgm opened 633836 「奪還編」
    on 2026-08-12, mikan had only 3951 「丧失篇」, and the rule was built on that
    feed. Episodes 12 and 13 arrived while mikan still filed them under 3951;
    then mikan opened 4052 for 奪還編, episode 14 appeared only there, and 3951
    stopped at 11. Nothing downloads, nothing errors, nothing says why.

    Only `low` mappings are re-searched (see _is_guess), so in the steady state
    this pass makes no network calls at all. The rule keeps its savePath, its
    subgroup and its previouslyMatchedEpisodes: the same show from the same
    fansub, only filed elsewhere — episodes already downloaded must not return.

    The old feed is then dropped, which moves rule_bgm_id from 丧失篇 onto 奪還編
    and so changes what a fansub's straight-through 「第四季 - 14」 has to be
    measured against. split_cour_continuation covers that from the other side,
    via bgm's 前传 relation — keeping the dead feed on the rule to preserve the
    old answer was tried first and is worse: qB drops an affectedFeeds entry
    whose feed it no longer holds, so the arrangement does not even survive.
    """
    rules = ctx.rules()
    watching = {int(s["bgm_id"]): s for s in ctx.collection(3)}
    moved = 0
    mapped, reserved = maps.ids()
    for bid, show in watching.items():
        if bid in mapped:
            continue
        cached = ctx.resolve_disk.get(str(bid))
        if not cached or not cached.get("mikan_id") or not _is_guess(cached.get("confidence")):
            continue
        old_mid = int(cached["mikan_id"])
        victim = next(((n, d) for n, d in rules.items()
                       if rule_mikan_id(d) == old_mid), None)
        if victim is None:
            continue
        # Whose rule is it? The pipeline resolves 在看 subjects onto mikan entries,
        # and a split cour can point two of them at the same entry. If more than
        # one claims this feed we cannot say which the rule was built for, and
        # moving it would silently unsubscribe the other half.
        claimants = {int(k) for k, v in ctx.resolve_disk.items()
                     if v.get("mikan_id") and int(v["mikan_id"]) == old_mid}
        if len(claimants & set(watching)) != 1:
            continue
        rname, rdef = victim
        gid = rule_subgroup_id(rdef)
        if gid is None:
            continue
        fresh = ctx.resolve(show, force_search=True)
        new_mid = fresh.get("mikan_id")
        if not new_mid or int(new_mid) == old_mid or int(new_mid) in reserved or old_mid in reserved:
            continue
        if gid not in (fresh.get("available_subgroups") or []):
            print(f"  ! mikan-move {rname}: {old_mid} -> {new_mid}，"
                  f"但新条目上没有当前字幕组 {GROUP_NAME.get(gid, gid)}，不动")
            continue
        old_feed = next((f for f in rdef.get("affectedFeeds", [])
                         if f"bangumiId={old_mid}" in f), "")
        new_feed = feed_url(int(new_mid), gid)
        season = (rdef.get("torrentParams", {}).get("tags") or [current_season()])[0]
        title = fresh.get("mikan_title") or f"Mikan Project - {new_mid}"
        print(f"  mikan-move: {rname}  bangumiId {old_mid} -> {new_mid} ({title})")
        if dry_run:
            moved += 1
            continue
        try:
            qb_post("/api/v2/rss/addFeed", {"url": new_feed, "path": f"{season}\\{title}"})
        except Exception as ex:  # noqa: BLE001
            print(f"     ! addFeed 失败，规则不动: {ex}")
            continue   # never strand the rule on a feed that does not exist
        feeds = [new_feed if f == old_feed else f
                 for f in rdef.get("affectedFeeds", [])] or [new_feed]
        nd = dict(rdef, affectedFeeds=feeds)
        try:
            qb_post("/api/v2/rss/setRule",
                    {"ruleName": rname, "ruleDef": json.dumps(nd)})
        except Exception as ex:  # noqa: BLE001
            print(f"     ! setRule 失败: {ex}")
            continue
        rules[rname] = nd
        # Drop the abandoned feed only once nothing points at it any more.
        if old_feed and not any(old_feed in d.get("affectedFeeds", []) for d in rules.values()):
            old_path = rss_feed_paths().get(old_feed)
            if old_path:
                with suppress(Exception):
                    qb_post("/api/v2/rss/removeItem", {"path": old_path})
        with suppress(Exception):
            add_event("show.remapped", {
                "title": rname, "bgm_id": bid, "season": season,
                "from_mikan": old_mid, "to_mikan": int(new_mid),
                "subgroup": gid, "subgroup_name": GROUP_NAME.get(gid, f"subgroup {gid}"),
            })
        moved += 1
    if moved:
        ctx.invalidate_rules()
        print(f"# mikan-move: 迁移 {moved} 条规则{'（dry-run 未实写）' if dry_run else ''}")
    return moved


def reconcile_rule_blacklist(*, ctx: "SyncContext | None" = None, dry_run: bool = False) -> int:
    """把 SOURCE_BLACKLIST 补进现存 qB 规则的 mustNotContain（幂等，自愈）。

    make_rule_def 只保证「新建」规则带黑名单；已存在的老规则靠这一趟补齐，
    黑名单一改下轮 sync 自动同步到全部规则，无需手动重建。旧番规则（savePath
    落在 SKIP_BEFORE_SEASON 之前的季度）不碰，沿用手动管理红线。
    """
    if not SOURCE_BLACKLIST:
        return 0
    rules = ctx.rules() if ctx else existing_rules()
    mikan_cache = ctx.rule_bgmid if ctx else {}   # reuse the seeded mikan_id->bgm_id map
    span_cache = ctx.span if ctx else {}
    changed = 0
    reserved = maps.ids()[1]
    for rname, rdef in rules.items():
        if reserved.intersection(_feed_mikan_ids(rdef)):
            continue
        sp = (rdef.get("savePath") or "").replace("\\", "/")
        m = _COUR_IN_PATH_RE.search(sp)
        if (m and m.group(1) < SKIP_BEFORE_SEASON
                and not _old_cour_exempt(
                    m.group(1), rule_bgm_id(rdef, mikan_cache), span_cache)):
            continue  # 旧番规则不碰（正在更新的半年番/年番豁免，照常补黑名单）
        old = rdef.get("mustNotContain", "") or ""
        new = drop_keyword_conflicts(_merge_must_not_contain(old),
                                     rule_custom_keyword(rdef, mikan_cache))
        if new != old:
            print(f"  rule-blacklist: {rname}  mustNotContain: {old!r} -> {new!r}")
            if not dry_run:
                nd = dict(rdef)
                nd["mustNotContain"] = new
                try:
                    qb_post("/api/v2/rss/setRule",
                            {"ruleName": rname, "ruleDef": json.dumps(nd)})
                except Exception as ex:  # noqa: BLE001
                    print(f"     ! setRule 失败: {ex}")
                    continue
            changed += 1
    if changed:
        print(f"# rule-blacklist: 更新 {changed} 条规则"
              f"{'（dry-run 未实写）' if dry_run else ''}")
    return changed


def reconcile_rule_cjk_whitelist(*, ctx: "SyncContext | None" = None, dry_run: bool = False) -> int:
    """把扩充后的 CJK_SUB_REQUIRED 灌回现存兜底规则的 mustContain（幂等，自愈）。

    make_rule_def 只保证「新建」规则用当前白名单；白名单一扩（如 CR 之外再放行
    Baha），已建规则还冻着旧串，新放行的版本会被 feed 层继续误拒。识别旧串靠
    前缀：白名单只在尾部追加（`…|CR` -> `…|CR|Baha`），故「规则 mustContain 是
    当前串的真前缀、且断点落在 `|` 上」即为旧版兜底串，升级为完整串。组自定义
    过滤词（GROUP_FILTER）几乎不可能恰好构成该前缀，即便撞上也只是放宽过滤，
    不会收紧。旧番规则不碰，与 reconcile_rule_blacklist 同一红线。
    """
    cur = CJK_SUB_REQUIRED
    if not cur:
        return 0
    rules = ctx.rules() if ctx else existing_rules()
    mikan_cache = ctx.rule_bgmid if ctx else {}
    span_cache = ctx.span if ctx else {}
    changed = 0
    reserved = maps.ids()[1]
    for rname, rdef in rules.items():
        if reserved.intersection(_feed_mikan_ids(rdef)):
            continue
        sp = (rdef.get("savePath") or "").replace("\\", "/")
        m = _COUR_IN_PATH_RE.search(sp)
        if (m and m.group(1) < SKIP_BEFORE_SEASON
                and not _old_cour_exempt(
                    m.group(1), rule_bgm_id(rdef, mikan_cache), span_cache)):
            continue  # 旧番规则不碰（正在更新的半年番/年番豁免，照常升级）
        if rule_wants_raw(rdef):
            continue  # 订的就是生肉桶：灌白名单等于把这条规则拒收成空
        if rule_custom_keyword(rdef, mikan_cache):
            continue  # 主人的关键词（哪怕恰好是「简」这种白名单前缀）不许被白名单盖掉
        old = rdef.get("mustContain", "") or ""
        family = bool(old) and (old == cur or (cur.startswith(old) and cur[len(old)] == "|"))
        if not (family or is_one_shot_filter(old)):
            continue  # 非旧版兜底串（组自定义过滤词等）：不碰
        owner = rule_bgm_id(rdef, mikan_cache)
        is_one, settled = one_shot_verdict(owner, span_cache) if owner else (False, True)
        if is_one_shot_filter(old):
            # 电影/整季包只要简中；旧的纯「简」升级成正则。模型判定不是一次性的，
            # 才放宽回整张白名单（规则自己只是猜的时候不动）。
            if is_one:
                target = ONE_SHOT_MUST_CONTAIN
            elif settled:
                target = cur
            else:
                continue
        else:
            target = ONE_SHOT_MUST_CONTAIN if (is_one and settled) else cur
        if target == old:
            continue
        shown = "regex" if target == ONE_SHOT_MUST_CONTAIN else repr(target)
        print(f"  rule-cjk: {rname}  mustContain: {old!r} -> {shown}")
        if not dry_run:
            nd = dict(rdef, mustContain=target, useRegex=target == ONE_SHOT_MUST_CONTAIN)
            try:
                qb_post("/api/v2/rss/setRule",
                        {"ruleName": rname, "ruleDef": json.dumps(nd)})
            except Exception as ex:  # noqa: BLE001
                print(f"     ! setRule 失败: {ex}")
                continue
        changed += 1
    if changed:
        print(f"# rule-cjk: 更新 {changed} 条规则"
              f"{'（dry-run 未实写）' if dry_run else ''}")
    return changed


HELD_PATH = Path(__file__).with_name("held_deletions.json")


def load_held() -> dict[str, dict]:
    """hash -> a deletion the rules asked for and the model has not agreed to.

    state: waiting (the model has not answered), disagree (it answered no),
    unsure (it answered below min_confidence and will not be asked again),
    kept (the user chose to keep it on the panel; never held again).
    was: the torrent's state in qB before the hold stopped it.
    """
    try:
        return json.loads(HELD_PATH.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def save_held(held: dict[str, dict]) -> None:
    tmp = HELD_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(held, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, HELD_PATH)


def qb_stop(h: str) -> None:
    """Stop a torrent (qB 5 says stop, qB 4 said pause)."""
    try:
        qb_post("/api/v2/torrents/stop", {"hashes": h})
    except Exception:  # noqa: BLE001
        qb_post("/api/v2/torrents/pause", {"hashes": h})


def qb_start(h: str) -> None:
    try:
        qb_post("/api/v2/torrents/start", {"hashes": h})
    except Exception:  # noqa: BLE001
        qb_post("/api/v2/torrents/resume", {"hashes": h})


def _model_agrees_to_delete(t: dict, raw: bool, pack: bool, title: str,
                            bgm_id: int | None, held: dict, dry_run: bool) -> bool:
    """Deleting a torrent needs the rules and the local model to agree.

    The rules have already said yes. With the model's verdict in hand and on
    the same side, delete. Otherwise the torrent is stopped (so it stops
    filling the disk) and held: until the model answers, or, when it says no,
    until the user decides on the panel.
    """
    h = (t.get("hash") or "").lower()
    v = llm_judge.verdict(f"release:{h}", LLM["min_confidence"])
    if v:
        if (raw and v.get("subs") == "none") or (pack and v.get("pack") in ("season", "batch")):
            return True
        state = "disagree"
    elif (low := llm_judge.answer(f"release:{h}")):
        v, state = low, "unsure"   # answered below the bar: never asked again, so the user decides
    else:
        llm_judge.enqueue(f"release:{h}", {"hash": h, "name": t.get("name", ""),
                                           "title": title, "bgm_id": bgm_id,
                                           "label": t.get("name", "")})
        state = "waiting"
    prev = held.get(h)
    if not prev and not dry_run:
        try:
            qb_stop(h)
            _note_stopped_by_us([t["hash"]])   # held is not watched
        except Exception as ex:  # noqa: BLE001
            print(f"     ! 暂停失败: {ex}")
    if not prev or prev.get("state") != state:
        print(f"  hard-reject: 暂扣 {t.get('name')}（"
              f"{ {'waiting': '等模型判断', 'unsure': '模型拿不准，等你在面板上定'}.get(state, '模型不同意，等你在面板上定') }）")
    held[h] = {
        "name": t.get("name", ""), "title": title, "bgm_id": bgm_id,
        "save_path": t.get("save_path", ""),
        "reason": "raw" if raw else "pack", "state": state,
        "verdict": {k: v.get(k) for k in ("subs", "pack", "confidence", "reason")} if v else None,
        "since": (prev or {}).get("since") or int(time.time()),
        "was": prev.get("was") if prev else t.get("state"),
    }
    return False


def resume_held(h: str, entry: dict) -> None:
    """Start a torrent the hold had stopped. One that was stopped before stays so:
    putting eleven watched episodes back set all of them seeding (2026-12-21)."""
    if entry.get("was") not in _STOPPED_UP_STATES:
        qb_start(h)


def _release_hold(t: dict, held: dict, dry_run: bool) -> None:
    """Undo a hold the sweep no longer stands behind (a user's 保留 stays on record)."""
    h = (t.get("hash") or "").lower()
    if held.get(h, {}).get("state") in (None, "kept"):
        return
    print(f"  hard-reject: 放回 {t.get('name')}（这部番的规则已经不在，文件留着）")
    if dry_run:
        return
    try:
        resume_held(h, held[h])
    except Exception as ex:  # noqa: BLE001
        print(f"     ! 恢复失败: {ex}")
        return          # still held: the next pass tries again
    held.pop(h)


def reject_hard_variants(*, ctx: "SyncContext | None" = None, dry_run: bool = False) -> int:
    """删掉命中生肉硬拒绝标记的种子（含文件），无条件、不参与版本排序。

    针对 mikan 交叉发布进来的无中文字幕生肉（Netflix/Amazon/… 双语版），以及
    漏进规则 feed 的整季/合集包（见 _is_batch_pack；手动导入的除外）。只动
    SKIP_BEFORE_SEASON 之后的番；无法判定季度的一律不碰（守旧番红线）；订了生肉桶
    的番整番不碰（见 RAW_SUBGROUP_IDS——那是点名要的，不是漏进来的）；没有规则的
    文件夹也不碰：看完一部番会删掉它的规则、留下文件，而「订的是生肉桶」只写在规则
    里，规则一走，点名要的整季就全成了「漏进来的生肉」（2026-12-21 战车椅子）。与
    prefer_variant_dedup 互补：那个按优先级留一版删其余，这个是「见到就删」。
    """
    _HARD_REJECTED_NAMES.clear()
    if not HARD_REJECT_TAGS and not CONFIG.get("reject_batch_packs", True):
        return 0
    protected = {maps.norm(src["path"]) for m in maps.load() for src in m["sources"]}
    manual_hashes = set(load_manual_imports())  # 主人亲手粘的包，不删
    torrents = qb_get_json("/api/v2/torrents/info")
    rules = ctx.rules() if ctx else existing_rules()
    rule_by_path = rules_by_savepath(rules)
    mikan_cache = ctx.rule_bgmid if ctx else {}
    span_cache = ctx.span if ctx else {}
    kw_paths, kw_hashes = keyword_hits(rules, mikan_cache)
    # qB names a torrent after its files, so "[NEST] Fool Night S01 [NF WEB-DL]"
    # drops the 「简繁日内封」 its mikan title carried. Read the subs off the title.
    titles: dict[str, str] = {}
    try:
        for arts in _rss_articles_by_feed().values():
            for a in arts:
                h = _article_hash(a)
                if h:
                    titles[h] = str(a.get("title") or "")
    except Exception:  # noqa: BLE001
        pass
    victims = []
    held = load_held()
    held_before = json.loads(json.dumps(held))
    for t in torrents:
        cour = _cour_of_torrent(t)
        if cour is None:
            continue  # 无法判定季度 -> 不碰
        if (cour < SKIP_BEFORE_SEASON and not _old_cour_exempt(
                cour, _torrent_bgm_id(t, rule_by_path, mikan_cache), span_cache)):
            continue  # 旧番 -> 不碰（正在更新的半年番/年番豁免）
        if maps.norm(t.get("save_path")) in protected or t["hash"].lower() in manual_hashes:
            continue  # 主人亲手粘的种子：生肉标记与合集包都不删（点名要的就是它）
        sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
        rdef = rule_by_path.get(sp)
        if rdef is None:
            # 没有规则就不会再漏进来；之前误扣的放回去接着做种
            _release_hold(t, held, dry_run)
            continue
        if rule_wants_raw(rdef):
            continue  # 这番订的就是生肉桶 -> 删的正是点名要的东西
        if _is_keyword_hit(t, kw_paths, kw_hashes):
            continue  # 主人用关键词点名要的版本，生肉标记也不删
        name = t["name"]
        # A release with Chinese subs is not the raw dub this guards against,
        # whatever platform tag it carries ([NEST] ... [NF WEB-DL] [简繁日内封]).
        # A show that aired all at once has nothing but season packs.
        h = (t.get("hash") or "").lower()
        if held.get(h, {}).get("state") == "kept":
            continue  # 主人在面板上点了保留
        raw = _hard_reject(name) and not (
            _has_chinese_subs(name) or _has_chinese_subs(titles.get(h, "")))
        bgm_id = _torrent_bgm_id(t, rule_by_path, mikan_cache)
        pack = _is_batch_pack(name) and not whole_season_drop(bgm_id, span_cache)
        if not (raw or pack):
            continue
        if not LLM["enabled"] or _model_agrees_to_delete(
                t, raw, pack, titles.get(h, ""), bgm_id, held, dry_run):
            victims.append(t)
    live = {(t.get("hash") or "").lower() for t in torrents}
    for h in [h for h in held if h not in live]:
        held.pop(h)
    if not dry_run and held != held_before:
        # The panel may have written a decision while this pass ran.
        for h, e in load_held().items():
            if e.get("state") == "kept" and h in held:
                held[h] = e
        save_held(held)
    for t in victims:
        held.pop((t.get("hash") or "").lower(), None)
        print(f"  hard-reject: 删生肉 {t['name']}")
        if not dry_run:
            try:
                qb_post("/api/v2/torrents/delete",
                        {"hashes": t["hash"], "deleteFiles": "true"})
            except Exception as ex:  # noqa: BLE001
                print(f"     ! 删除失败: {ex}")
                continue
            # qB unlinks asynchronously, so the file can still be on disk when
            # mirror_sync_pass runs later this pass. Claim the name now and drop
            # any link an earlier pass already made — see _HARD_REJECTED_NAMES.
            names = {t["name"], Path(t.get("content_path") or "").name} - {""}
            _HARD_REJECTED_NAMES.update(names)
            mirror_unlink(t.get("save_path") or "", names)
    if victims:
        print(f"# hard-reject: 删除 {len(victims)} 个生肉"
              f"{'（dry-run 未实删）' if dry_run else ''}")
    return len(victims)


def prefer_variant_dedup(*, ctx: "SyncContext | None" = None, dry_run: bool = False) -> int:
    """同番同集若有多个版本，只留复合优先级最高的，删其余（含文件）。

    维度字典序比较（先源、后语言，最后修正版）：源更优者胜；源相同则语言更优
    （简＞繁）者胜；源、语言全打平（如同组的 v1 与 [V2]）则版本号小者胜——留已下好
    的原始版，删后来补发的 V2/V3。只动 SKIP_BEFORE_SEASON 之后的番；旧番、无法判定
    季度/集号的种子一律不碰。只删「至少带一个可识别源/语言标签、且严格劣于同集最优
    版本」的种子——完全无标签的未知种子保留、不误伤（修正版维度不计入此标签判定）。
    """
    rules = ctx.rules() if ctx else existing_rules()
    mikan_cache = ctx.rule_bgmid if ctx else {}
    kw_paths, kw_hashes = keyword_hits(rules, mikan_cache)
    if not kw_paths and not any(dims for dims in (SOURCE_PRIORITY, LANG_PRIORITY)):
        return 0
    torrents = qb_get_json("/api/v2/torrents/info")
    rule_by_path = rules_by_savepath(rules)
    span_cache = ctx.span if ctx else {}
    groups: dict[tuple[str, str], list[dict]] = {}
    protected = {maps.norm(src["path"]) for m in maps.load() for src in m["sources"]}
    for t in torrents:
        if maps.norm(t.get("save_path")) in protected:
            continue
        cour = _cour_of_torrent(t)
        if cour is None:
            continue  # 无法判定季度 -> 不碰
        if (cour < SKIP_BEFORE_SEASON and not _old_cour_exempt(
                cour, _torrent_bgm_id(t, rule_by_path, mikan_cache), span_cache)):
            continue  # 旧番 -> 不碰（正在更新的半年番/年番豁免）
        ep = _episode_key(t["name"])
        if ep is None:
            continue  # 合集/整季包等无单集号 -> 跳过
        save = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
        groups.setdefault((save, ep), []).append(t)

    victims: list[dict] = []
    for (save, _ep), items in groups.items():
        if len(items) < 2:
            continue
        if save in kw_paths:
            # 关键词最优先：同集里有命中关键词的版本，其余版本一律让位（不看源/语言
            # 标签），但要等命中的那份下完，否则它卡住时这集一份都没得看。
            # 命中的若不止一份，再在它们之间按常规排序取舍。
            hits = [t for t in items if _is_keyword_hit(t, kw_paths, kw_hashes)]
            if hits:
                if any(float(t.get("progress", 0)) >= 1 for t in hits):
                    victims += [t for t in items if t not in hits]
                items = hits
                if len(items) < 2:
                    continue
        if not any(dims for dims in (SOURCE_PRIORITY, LANG_PRIORITY)):
            continue
        ranked = [(t, _variant_rank(t["name"])) for t in items]
        best = min(r for _t, r in ranked)
        victims += [t for t, r in ranked
                    if r > best and _has_known_variant_tag(t["name"])]

    for t in victims:
        print(f"  prefer-variant: 删低优先级版本 {t['name']}")
        if not dry_run:
            try:
                qb_post("/api/v2/torrents/delete",
                        {"hashes": t["hash"], "deleteFiles": "true"})
            except Exception as ex:  # noqa: BLE001
                print(f"     ! 删除失败: {ex}")
    if victims:
        print(f"# prefer-variant: 删除 {len(victims)} 个低优先级重复版本"
              f"{'（dry-run 未实删）' if dry_run else ''}")
    return len(victims)


# --------------------------------------------------------------------------- #
# 持久缓存 + 每轮共享上下文（性能）
# --------------------------------------------------------------------------- #
def _atomic_write_json(path: Path, obj) -> None:
    """Write JSON via temp + os.replace so a concurrent reader (webui 后台线程共享
    episode_span_cache.json) never sees a torn/half-written file. Atomic on NTFS."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def load_span_cache() -> dict[int, dict]:
    """Load the shared episode-span cache (int-keyed). Byte-compatible with webui.py:
    on-disk keys are strings (JSON), in-memory keys are ints."""
    try:
        raw = json.loads(SPAN_CACHE_PATH.read_text(encoding="utf-8"))
        return {int(k): v for k, v in raw.items()}
    except Exception:  # noqa: BLE001
        return {}


def save_span_cache(cache: dict[int, dict]) -> None:
    """Persist the span cache, minus the in-memory notes about subjects bgm didn't
    answer for. Those exist only to stop one run re-asking; on disk they'd be
    indistinguishable from a real empty schedule and believed for 24h."""
    try:
        _atomic_write_json(
            SPAN_CACHE_PATH,
            {k: v for k, v in cache.items() if not v.get(_SPAN_NO_ANSWER)},
        )
    except Exception:  # noqa: BLE001
        pass


def load_resolve_cache() -> dict[str, dict]:
    """bgm_id(str) -> {mikan_id, available_subgroups, mikan_title, confidence,
    resolved_at, source}. Negatives (UNRESOLVED) are never persisted here."""
    try:
        return json.loads(MIKAN_RESOLVE_CACHE_PATH.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def save_resolve_cache(cache: dict[str, dict]) -> None:
    try:
        _atomic_write_json(MIKAN_RESOLVE_CACHE_PATH, cache)
    except Exception:  # noqa: BLE001
        pass


def load_season_cache() -> dict[int, str | None]:
    """bgm_id(int) -> cour 'YYYY.MM' (or None). A subject's air cour is immutable, so this
    is cached forever — kills reconcile's per-rule /v0/subjects date fetch across runs."""
    try:
        raw = json.loads(SEASON_CACHE_PATH.read_text(encoding="utf-8"))
        return {int(k): v for k, v in raw.items()}
    except Exception:  # noqa: BLE001
        return {}


def save_season_cache(cache: dict[int, str | None]) -> None:
    try:
        _atomic_write_json(SEASON_CACHE_PATH, cache)
    except Exception:  # noqa: BLE001
        pass


class SyncContext:
    """Per-run shared caches, built ONCE at the top of a sync and threaded into every
    pass so each subject is resolved / spanned / typed at most once per run, and mikan
    resolutions persist across runs. Cuts a steady-state pass from ~108s to a few s.

    Thread-safety: this object lives entirely inside a single run_sync_once call chain
    (single-threaded). jfhook runs in a separate thread but keeps its OWN throwaway
    dicts (it never receives a ctx), so the shared caches are never touched concurrently.

    Correctness contracts (see the perf-audit plan):
      * resolved bgm_id->mikan_id with a live qB rule -> 0 mikan calls (rule shortcut);
      * a show in ANi grace or with a manual override -> subgroup roster refetched EVERY
        pass (bangumi page only), never served stale, so a late higher-priority group is
        never missed;
      * UNRESOLVED is NEVER persisted -> scan_unresolved re-searches every pass and the
        banner clears the instant mikan indexes the show;
      * inclusion/teardown decisions key off the LIVE rule snapshot (rules()), never off
        the resolve cache, so a panel subgroup-switch can't be reverted.
    """

    def __init__(self, user: str, token: str | None = None):
        self.user = user
        self.token = token
        # --- persistent (loaded once here, saved once at run end) ---
        self.span = load_span_cache()          # bgm_id -> {'first','last','count','_ts'}
        self.resolve_disk = load_resolve_cache()
        self.season = load_season_cache()      # bgm_id -> cour (immutable, cached forever)
        self._season_n0 = len(self.season)     # to detect new entries -> save only if grown
        self.dirty = False
        # --- per-run memo (not persisted) ---
        self.collections: dict[int, list[dict]] = {}   # ctype -> subjects
        self.override_type: dict[int, int] = {}        # in-run write overlay
        self._ctype_memo: dict[int, int | None] = {}
        self.resolve_memo: dict[int, dict] = {}        # bgm_id -> resolved dict
        self.eps: dict[int, dict[int, int]] = {}
        self.rule_bgmid: dict[int, int | None] = {}    # mikan_id -> bgm_id
        # mikan_id -> EVERY known bgm_id. Split cours share one mikan entry across
        # several bgm subjects, so this map is one-to-many by design — the scalar
        # rule_bgmid above can only hold one winner, and teardown verdicts must be
        # able to consult the whole family (see watching_sibling_of).
        self.mikan_bgm_ids: dict[int, set[int]] = {}
        for skey, v in self.resolve_disk.items():
            mid = v.get("mikan_id")
            if mid:
                self.mikan_bgm_ids.setdefault(int(mid), set()).add(int(skey))
        self.created_this_run: set[str] = set()   # rule names apply_entries added this pass
        self.promoted_this_run: set[int] = set()  # bgm_ids premiere flipped 想看->在看 this pass
        self._rules: dict | None = None
        self._feed_paths: dict | None = None
        self._feed_by_mikan: dict[int, dict] | None = None

    # ---- qB snapshots (fetched once, cheap/local) ----
    def rules(self) -> dict:
        if self._rules is None:
            self._rules = existing_rules()
        return self._rules

    def feed_paths(self) -> dict:
        if self._feed_paths is None:
            self._feed_paths = rss_feed_paths()
        return self._feed_paths

    def invalidate_rules(self) -> None:
        """Drop the qB rule/feed snapshots so the next accessor refetches live state.
        Called after apply_entries creates rules this pass, so reconcile/mark-watched
        see the just-added rules."""
        self._rules = None
        self._feed_paths = None
        self._feed_by_mikan = None

    def feed_by_mikan(self) -> dict[int, dict]:
        """mikan_id -> {'subgroups': sorted[int]} parsed from the LIVE rule feeds
        (bangumiId=/subgroupid= in affectedFeeds). Zero network."""
        if self._feed_by_mikan is None:
            fbm: dict[int, set] = {}
            for rdef in self.rules().values():
                for f in rdef.get("affectedFeeds", []):
                    mm = re.search(r"bangumiId=(\d+)", f)
                    if not mm:
                        continue
                    mid = int(mm.group(1))
                    fbm.setdefault(mid, set())
                    sm = re.search(r"subgroupid=(\d+)", f)
                    if sm:
                        fbm[mid].add(int(sm.group(1)))
            self._feed_by_mikan = {k: {"subgroups": sorted(v)} for k, v in fbm.items()}
        return self._feed_by_mikan

    # ---- collections (fetched once per ctype per run) ----
    def collection(self, ctype: int) -> list[dict]:
        if ctype not in self.collections:
            self.collections[ctype] = bgm_collection_subjects(self.user, ctype)
        return self.collections[ctype]

    def collection_type_of(self, bgm_id: int) -> int | None:
        """bgm collection type of a subject, cheaply. Overlay (in-run writes) first, then
        the already-fetched 在看 list (the common 'still watching -> keep' case, 0 extra
        calls); only a show that LEFT 在看 (a teardown candidate, rare per pass) pays one
        authoritative per-subject fetch — strictly fewer calls than the old per-rule scan,
        and it avoids paginating a potentially huge 看过 history."""
        bid = int(bgm_id)
        if bid in self.override_type:
            return self.override_type[bid]
        if bid in self._ctype_memo:
            return self._ctype_memo[bid]
        for s in self.collection(3):
            if int(s["bgm_id"]) == bid:
                self._ctype_memo[bid] = 3
                return 3
        ct = bgm_collection_type(self.user, bid)
        if ct is not _NO_ANSWER:  # never memoise an outage as a collection status
            self._ctype_memo[bid] = ct
        return ct

    def record_write(self, bgm_id: int, ctype: int) -> None:
        """A pass just changed this subject's collection type on bgm; make it visible to
        later passes THIS run (premiere 想看->在看=3, autocomplete 在看->看过=2)."""
        bid = int(bgm_id)
        self.override_type[bid] = ctype
        self._ctype_memo[bid] = ctype

    def is_watching(self, bgm_id: int) -> bool:
        """True iff the subject is 在看 per in-run state only (write overlay first, then
        the cached 在看 list) — never pays a per-subject bgm fetch, so it is safe to ask
        about every sibling candidate."""
        bid = int(bgm_id)
        if bid in self.override_type:
            return self.override_type[bid] == 3
        return any(int(s["bgm_id"]) == bid for s in self.collection(3))

    def watching_sibling_of(self, rdef: dict, bgm_id: int | None) -> int | None:
        """Another bgm subject mapping to this rule's mikan entry that is 在看, if any.

        Split cours: mikan keeps ONE entry per show while bgm splits cours into separate
        subjects, so the mikan_id->bgm_id reverse lookup is genuinely one-to-many and can
        answer with the finished half (看过) while the airing half is 在看. Any teardown
        verdict must clear this check first or it will tear down the airing half's rule."""
        mid = rule_mikan_id(rdef)
        if not mid:
            return None
        for cand in sorted(self.mikan_bgm_ids.get(mid, ())):
            if cand != bgm_id and self.is_watching(cand):
                return cand
        return None

    # ---- resolution (the 73s -> ~0 win) ----
    def rule_bgm_id_of(self, rdef: dict) -> int | None:
        """bgm_id for a rule, network-free when the reverse map is already seeded
        (warm_from_rules / prior resolves); falls back to the live mikan page once."""
        return rule_bgm_id(rdef, self.rule_bgmid)

    def _shape(self, show: dict, mikan_id, subs, title, confidence) -> dict:
        subgroup = pick_subgroup(subs)
        out = dict(show)
        out.update({
            "mikan_id": mikan_id,
            "mikan_title": title,
            "subgroup": subgroup,
            "subgroup_name": GROUP_NAME.get(subgroup, f"subgroup {subgroup}") if subgroup else None,
            "available_subgroups": list(subs),
            "confidence": confidence,
        })
        return out

    def _store(self, skey: str, mikan_id: int, subs, title, confidence) -> None:
        self.resolve_disk[skey] = {
            "mikan_id": mikan_id,
            "available_subgroups": list(subs),
            "mikan_title": title,
            "confidence": confidence,
            "resolved_at": time.time(),
            "source": "search",
        }
        if mikan_id:
            # Same-run visibility: a show resolved THIS pass (e.g. premiere promotion)
            # must already count as this mikan entry's sibling by reconcile time.
            self.mikan_bgm_ids.setdefault(int(mikan_id), set()).add(int(skey))
        self.dirty = True

    def resolve(self, show: dict, *, force_search: bool = False) -> dict:
        bid = int(show["bgm_id"])
        if not force_search and bid in self.resolve_memo:
            return self.resolve_memo[bid]
        r = self._resolve_impl(show, force_search=force_search)
        self.resolve_memo[bid] = r
        return r

    def _resolve_impl(self, show: dict, *, force_search: bool) -> dict:
        bid = int(show["bgm_id"])
        skey = str(bid)
        now = time.time()
        overrides = load_mikan_overrides()          # read from disk (cheap) -> honors edits
        in_override = bid in overrides
        in_grace = skey in load_grace()
        cached = self.resolve_disk.get(skey)

        # Steady-state HIT (0 network): resolved id, not forced, not grace/override, and
        # either rule-backed (a live feed carries this bangumiId) or within the 24h TTL.
        #
        # "Rule-backed" is only evidence when something other than this mapping put
        # the feed there. A `low (...)` mapping built the rule itself, so honouring
        # it here lets a guess certify itself and outlive the TTL forever: bgm
        # 633836 (Re:Zero 4th 奪還編) was bound to mikan 3951 (丧失篇) because 奪還編
        # had no mikan entry yet, the rule it created then vouched for it, and when
        # mikan opened 4052 nothing re-searched. The old feed stopped at episode 11
        # and the download side went quiet with no error anywhere.
        if (not force_search and not in_grace and not in_override
                and cached and cached.get("mikan_id")):
            mid = cached["mikan_id"]
            fbm = self.feed_by_mikan()
            guess = _is_guess(cached.get("confidence"))
            certified = mid in fbm and not guess
            # A name-match guess and a page with no fansub on it both change within
            # the hour on premiere day, and no show can start from either. They are
            # looked up again as soon as a show mikan does not list; only a page that
            # names the show and has a release to follow keeps for a day.
            settled = not guess and cached.get("available_subgroups")
            ttl = RESOLVE_TTL if settled else min(NEGATIVE_TTL, RESOLVE_TTL)
            if certified or now - cached.get("resolved_at", 0) < ttl:
                subs = (fbm[mid]["subgroups"] if mid in fbm and fbm[mid]["subgroups"]
                        else cached.get("available_subgroups", []))
                return self._shape(show, mid, subs, cached.get("mikan_title", ""),
                                   cached.get("confidence", "high"))

        # Cached NEGATIVE (mikan_id is null) within the short negative TTL: skip the search.
        # Bounds永久-unresolvable 想看 movies/specials to one search per NEGATIVE_TTL instead
        # of every pass. force_search (none uses it now) and grace/override bypass this.
        if (not force_search and not in_grace and not in_override and NEGATIVE_TTL > 0
                and cached is not None and not cached.get("mikan_id")
                and now - cached.get("resolved_at", 0) < NEGATIVE_TTL):
            return self._shape(show, None, [], "", "UNRESOLVED")

        # Grace / override with a known mikan_id: mikan_id is fixed, but the subgroup
        # roster may still be growing — refetch the Bangumi page ONLY (skip Search) every
        # pass so a late higher-priority group is caught. Bounded: only a handful of shows
        # are ever in grace/override at once.
        if not force_search and (in_grace or in_override):
            mid = overrides[bid] if in_override else (cached.get("mikan_id") if cached else None)
            if mid:
                try:
                    info = mikan_bangumi_info(mid)
                    conf = ("override" if in_override
                            else (cached.get("confidence", "high") if cached else "high"))
                    self._store(skey, mid, info["subgroups"], info["title"], conf)
                    return self._shape(show, mid, info["subgroups"], info["title"], conf)
                except Exception:  # noqa: BLE001
                    pass  # fall through to a full resolve

        # MISS: cold start / expired / forced / unresolved-retry -> full search.
        r = resolve_show(show)
        if r["mikan_id"]:
            self._store(skey, r["mikan_id"], r["available_subgroups"],
                        r.get("mikan_title", ""), r["confidence"])
        else:
            # Store a short-lived NEGATIVE so an unindexed 想看 movie/special isn't
            # re-searched every pass. resolved_at drives the NEGATIVE_TTL re-search, so the
            # banner/premiere still react (within the TTL) once mikan indexes a real show.
            self.resolve_disk[skey] = {
                "mikan_id": None, "available_subgroups": [], "mikan_title": "",
                "confidence": "UNRESOLVED", "resolved_at": time.time(), "source": "search",
            }
            self.dirty = True
        return r

    def warm_from_rules(self) -> None:
        """Seed the mikan_id<->bgm_id reverse map so every ruled show (build_plan resolve,
        reconcile rule_bgm_id, mark-watched) is network-free. Two tiers:
          1) From the persisted resolve cache — for every cached bgm_id->mikan_id, seed
             rule_bgmid[mikan_id]=bgm_id with ZERO network (this is the steady-state path).
          2) For any ruled mikan_id STILL unmapped (genuine cold start / brand-new rule),
             fetch its Bangumi page ONCE to learn bgm_id + subgroups + title and seed both
             maps. That's a one-time ~per-rule cost, then persisted -> 0 forever.
        """
        # tier 1: reverse-map from the persisted cache, no network
        cached_mid_to_bgm = {}
        for skey, v in self.resolve_disk.items():
            mid = v.get("mikan_id")
            if mid:
                cached_mid_to_bgm[mid] = int(skey)
        self.rule_bgmid.update(cached_mid_to_bgm)
        # tier 2: only ruled mikan_ids still unmapped pay a page fetch
        for mid in self.feed_by_mikan():
            if mid in self.rule_bgmid:
                continue
            try:
                info = mikan_bangumi_info(mid)
            except Exception:  # noqa: BLE001
                continue
            bgid = info.get("bgm_id")
            if not bgid:
                continue
            self.rule_bgmid[mid] = bgid
            self.mikan_bgm_ids.setdefault(mid, set()).add(int(bgid))
            self.resolve_disk.setdefault(str(bgid), {
                "mikan_id": mid,
                "available_subgroups": info["subgroups"],
                "mikan_title": info["title"],
                "confidence": "rule",
                "resolved_at": time.time(),
                "source": "rule",
            })
            self.dirty = True

    def save(self) -> None:
        """Persist span + resolve + season caches (atomic). Span always (bgm_episode_span
        refreshes _ts in-place); resolve/season only when changed."""
        save_span_cache(self.span)
        if self.dirty:
            save_resolve_cache(self.resolve_disk)
        if len(self.season) != self._season_n0:
            save_season_cache(self.season)


_PASS_COUNT = 0  # watch-loop pass counter (single-threaded), for the heal backstop


def _set_heal_pending() -> None:
    """Flag that this pass changed the mirror/libraries, so next pass's heal scan runs."""
    try:
        HEAL_PENDING_PATH.write_text(json.dumps({"pending": True}), encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass


def _clear_heal_pending() -> None:
    try:
        HEAL_PENDING_PATH.unlink(missing_ok=True)
    except Exception:  # noqa: BLE001
        pass


def _heal_should_run() -> bool:
    """Run the empty-series /Items scan only when a mirror change is pending (files could
    have landed) OR every HEAL_BACKSTOP_PASSES passes as an out-of-band-change backstop.
    Quiet passes skip the ~2s scan entirely."""
    if HEAL_PENDING_PATH.exists():
        return True
    return _PASS_COUNT % HEAL_BACKSTOP_PASSES == 0


def run_sync_once(user, cookie, season, purge, token=None):
    """One pass: add new 在看, reconcile removed, mark paused eps. Shared by `sync`/`watch`.

    All network-heavy passes share ONE SyncContext (collections/resolutions/spans computed
    at most once per run; mikan resolutions persisted across runs), so a steady-state pass
    goes from ~108s to a few seconds. jellyfin heal is gated to file-change/backstop only.
    """
    global _PASS_COUNT
    _PASS_COUNT += 1
    print(f"=== sync @ {datetime.datetime.now():%Y-%m-%d %H:%M:%S} (user {user}) ===")
    try:
        qb_ensure_rss_capacity()
    except Exception:  # noqa: BLE001
        print("!!! qB RSS 上限检查出错（不影响本轮 sync）：")
        traceback.print_exc()
    ctx = SyncContext(user, token)
    ctx.warm_from_rules()   # cold-start: seed bgm_id<->mikan_id from live rules once
    if CONFIG.get("premiere_watch_enabled", True):
        try:
            premiere_watch_pass(user, token, ctx=ctx)
        except Exception:  # noqa: BLE001
            print("!!! premiere-watch 出错（不影响本轮 sync）：")
            traceback.print_exc()
    # Before planning: a rule whose show mikan has since filed elsewhere still
    # looks subscribed to build_plan, so this has to correct the feed first.
    try:
        reconcile_mikan_moves(ctx)
    except Exception:  # noqa: BLE001
        print("!!! mikan-move 出错（不影响本轮 sync）：")
        traceback.print_exc()
    maps.sync(sys.modules[__name__], token)
    plan = build_plan(user, season, ctx=ctx)
    to_add = [e for e in plan if e["include"] and e.get("feed") and e.get("name")]
    if to_add:
        apply_entries(to_add, cookie, dry_run=False, ctx=ctx)
        ctx.invalidate_rules()   # rules changed this pass -> later passes see them fresh
    else:
        print("# no new shows to add")
    if CONFIG.get("autocomplete_watched_enabled", True):
        # 在看番本篇全看完 -> 标看过；放在 reconcile 之前，同一轮紧接着删 qB 规则。
        try:
            autocomplete_watched_pass(user, token, ctx=ctx)
        except Exception:  # noqa: BLE001
            print("!!! autocomplete 出错（不影响本轮 sync）：")
            traceback.print_exc()
    reconcile_removed(user, cookie, dry_run=False, purge_dropped=purge, ctx=ctx)
    try:
        retire_one_shot_rules(ctx, cookie)
    except Exception:  # noqa: BLE001
        print("!!! one-shot 收尾出错（不影响本轮 sync）：")
        traceback.print_exc()
    try:
        mikan_drop_sweep_pass(ctx, cookie)
        mikan_queue_pass(cookie)
    except Exception:  # noqa: BLE001
        print("!!! mikan 订阅待办出错（不影响本轮 sync）：")
        traceback.print_exc()
    if CONFIG.get("prefer_variant_enabled", True):
        # 同组同集多版本取舍：补规则黑名单（永不 ABEMA）+ 同集只留最优版本
        # （源 Baha＞CR、语言 简＞繁）。
        try:
            reconcile_rule_blacklist(ctx=ctx)
            reconcile_rule_cjk_whitelist(ctx=ctx)
            reconcile_custom_keywords(ctx=ctx)   # 主人的关键词最后落笔，压过上面两趟
            reject_hard_variants(ctx=ctx)   # 先删无中文字幕生肉（Netflix 等）
            prefer_variant_dedup(ctx=ctx)
        except Exception:  # noqa: BLE001
            print("!!! prefer-variant 出错（不影响本轮 sync）：")
            traceback.print_exc()
    if CONFIG.get("mark_watched_enabled", True):
        try:
            mark_watched_pass(token, ctx=ctx)
        except Exception:  # noqa: BLE001
            print("!!! mark-watched 出错（不影响本轮 sync）：")
            traceback.print_exc()
    if JF_PLAYED_RECONCILE_ENABLED:
        # Backstop for jfhook's at-most-once delivery. Runs every pass: it shares
        # this ctx's caches, and a steady pass with nothing new to say is one
        # Jellyfin call (~0.05s once jellyfin_url is not going through the
        # localhost -> ::1 timeout) and no bgm calls at all.
        try:
            jellyfin_played_reconcile_pass(token, ctx=ctx)
        except Exception:  # noqa: BLE001
            print("!!! jf-played 出错（不影响本轮 sync）：")
            traceback.print_exc()
    if CONFIG.get("stop_finished_shows_enabled", True):
        try:
            stop_finished_shows_pass(ctx)
        except Exception:  # noqa: BLE001
            print("!!! stop-finished 出错（不影响本轮 sync）：")
            traceback.print_exc()
    mirror_changed = False
    if CONFIG.get("jellyfin_heal_empty_enabled", True):
        # 空系列自愈的 /Items 全库扫描（~2s）只在「上轮有镜像变动」或每 N 轮兜底时才跑，
        # 平时安静轮直接跳过。先修上一轮沉淀的竞态（此时扫描已结束，不与本轮 mirror 抢跑）。
        try:
            if _heal_should_run():
                if jellyfin_heal_empty_series() >= 0:
                    _clear_heal_pending()
        except Exception:  # noqa: BLE001
            print("!!! jellyfin-heal 出错（不影响本轮 sync）：")
            traceback.print_exc()
    if CONFIG.get("jellyfin_mirror_enabled", True):
        try:
            if mirror_sync_pass() > 0:
                mirror_changed = True
        except Exception:  # noqa: BLE001
            print("!!! mirror-sync 出错（不影响本轮 sync）：")
            traceback.print_exc()
    if CONFIG.get("jellyfin_mirror_delete_enabled", True):
        try:
            jellyfin_prune_deleted()      # 季度文件夹级
            mirror_prune_orphan_files()   # 季度内单文件级（换组/去重残留）
        except Exception:  # noqa: BLE001
            print("!!! jellyfin-prune 出错（不影响本轮 sync）：")
            traceback.print_exc()
    if CONFIG.get("jellyfin_autolib_enabled", True):
        # 新建库要 GET /Library/VirtualFolders（~2s）。只在本轮镜像有新增、或每 N 轮兜底时跑；
        # 新季库晚建几分钟无害（剧集照下照镜像，只是 Jellyfin 库视图稍滞后）。
        try:
            if mirror_changed or _PASS_COUNT % HEAL_BACKSTOP_PASSES == 1:
                if jellyfin_ensure_libraries() > 0:
                    mirror_changed = True
        except Exception:  # noqa: BLE001
            print("!!! jellyfin-autolib 出错（不影响本轮 sync）：")
            traceback.print_exc()
    if mirror_changed:
        _set_heal_pending()   # 本轮有镜像/建库变动 -> 下轮 heal 扫一遍
    if CONFIG.get("unresolved_scan_enabled", True):
        # 刷新「未匹配 mikan」快照，供面板横幅展示（名字/别名/override 都没命中的番）。
        try:
            scan_unresolved(user, ctx=ctx)
        except Exception:  # noqa: BLE001
            print("!!! unresolved-scan 出错（不影响本轮 sync）：")
            traceback.print_exc()
    ctx.save()   # persist span + mikan-resolve caches (atomic)
    print("=== sync done ===")


def cmd_sync(args):
    """One-shot autonomous sync: add new 在看, reconcile removed. For schedulers."""
    season = args.season or current_season()
    purge = args.purge_files or bool(CONFIG.get("purge_dropped_files"))
    run_sync_once(args.user, mikan_cookie(args), season, purge, bgm_token(args))


def cmd_mark(args):
    """Standalone mark-watched pass. --dry-run reports resolution without writing."""
    mark_watched_pass(bgm_token(args), dry_run=args.dry_run)


def cmd_jfplayed(args):
    """Standalone jf-played sweep. --dry-run reports what it would backfill."""
    jellyfin_played_reconcile_pass(bgm_token(args), dry_run=args.dry_run)


def cmd_dedup(args):
    """独立跑一趟同组同集多版本取舍：补规则黑名单 + 删生肉 + 同集只留最优版本。"""
    reconcile_rule_blacklist(dry_run=args.dry_run)
    reconcile_rule_cjk_whitelist(dry_run=args.dry_run)
    reconcile_custom_keywords(dry_run=args.dry_run)
    reject_hard_variants(dry_run=args.dry_run)
    prefer_variant_dedup(dry_run=args.dry_run)


def cmd_premiere(args):
    """Standalone premiere-watch pass over the 想看 list. --dry-run writes nothing."""
    premiere_watch_pass(args.user, bgm_token(args), dry_run=args.dry_run)


def cmd_autocomplete(args):
    """Standalone autocomplete pass over the 在看 list. --dry-run writes nothing."""
    autocomplete_watched_pass(args.user, bgm_token(args), dry_run=args.dry_run)


def cmd_analyze(args):
    """Standalone Intro Skipper pass: sync exclusions + trigger detection.

    --dry-run reports what would be written/triggered and touches nothing.
    """
    intro_skipper_trigger_analysis(dry_run=args.dry_run)


def cmd_auth(args):
    """One-time OAuth setup so the bgm token auto-renews (no yearly reissue).

    Step 1: `auth`           -> prints the authorize URL.
    Step 2: `auth --code X`  -> exchanges the callback code for tokens.
    """
    cid, sec, uri = _bgm_oauth_creds()
    if not cid or not sec:
        sys.exit(
            "请先在 config.local.json 填 bgm_client_id / bgm_client_secret\n"
            "（到 https://bgm.tv/dev/app 创建应用，回调地址填 http://localhost）"
        )
    if args.code:
        tok = _bgm_oauth_post({
            "grant_type": "authorization_code", "client_id": cid,
            "client_secret": sec, "code": args.code, "redirect_uri": uri,
        })
        if not tok.get("access_token"):
            sys.exit(f"换取 token 失败：{tok}")
        _save_bgm_oauth_token(tok)
        print(f"✓ 已保存到 {BGM_TOKEN_PATH.name}，refresh_token 就位，以后自动续期。")
        print(f"  access_token 有效期 {tok.get('expires_in')}s（过期前脚本会自动换新）")
        return
    url = f"{BGM_AUTHORIZE}?" + urllib.parse.urlencode(
        {"client_id": cid, "response_type": "code", "redirect_uri": uri}
    )
    print("1) 浏览器打开并授权：")
    print("   " + url)
    print(f"2) 授权后会跳到 {uri}/?code=XXXX （页面打不开没关系，看地址栏的 code）")
    print("3) 运行： PYTHONUTF8=1 python anime_rss.py auth --code XXXX")


def cmd_jfhook(args):
    """独立常驻：只起 Jellyfin webhook 监听（不跑 sync），便于单独调试。"""
    port = args.port if args.port is not None else JFHOOK_PORT_DEFAULT
    httpd = run_jfhook_server(port, lambda: bgm_token(args), dry_run=args.dry_run)
    print(f"=== jfhook 独立监听 :{port}"
          f"{'（dry-run：只报告，不动 qB/bgm）' if args.dry_run else ''}（Ctrl-C 退出）===",
          flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("=== jfhook 退出 ===", flush=True)


_ANILIST_LLM_Q = ("query($s:String){Media(search:$s,type:ANIME){"
                  " format episodes status duration"
                  " startDate{year month day} endDate{year month day}"
                  " externalLinks{site type}}}")


def _within(seconds: float, fn, *args, default=None):
    """fn(*args), or default if it has not returned in time.

    urllib's timeout covers each socket read, not the request: a server that
    trickles bytes (mikan did, 2026-12-19) can hold a call for many minutes,
    and the judge worker is a single thread. The stuck call is left behind on
    a daemon thread.
    """
    box: list = []
    th = threading.Thread(target=lambda: box.append(fn(*args)), daemon=True)
    th.start()
    th.join(seconds)
    return box[0] if box else default


def _anilist_facts(search: str) -> dict | None:
    if not search:
        return None
    body = json.dumps({"query": _ANILIST_LLM_Q, "variables": {"s": search}}).encode()
    req = urllib.request.Request("https://graphql.anilist.co", data=body, headers={
        "Content-Type": "application/json", "Accept": "application/json", "User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            m = (json.loads(r.read()).get("data") or {}).get("Media")
    except Exception:  # noqa: BLE001
        return None
    if not m:
        return None
    ymd = lambda d: "-".join(str(x) for x in (d or {}).values() if x) or None  # noqa: E731
    return {"format": m.get("format"), "episodes": m.get("episodes"),
            "status": m.get("status"), "minutes_per_episode": m.get("duration"),
            "start": ymd(m.get("startDate")), "end": ymd(m.get("endDate")),
            "streaming": sorted({l.get("site") for l in m.get("externalLinks") or []
                                 if l.get("type") == "STREAMING" and l.get("site")})}


def _mikan_titles_for(bgm_id: int, limit: int = 15) -> list[str]:
    """Release titles for a show: its qB feeds first, else mikan's bangumi feed."""
    titles: list[str] = []
    try:
        cache: dict = {}
        feeds = [f for rdef in existing_rules().values()
                 if rule_bgm_id(rdef, cache) == bgm_id for f in rdef.get("affectedFeeds", [])]
        arts = _rss_articles_by_feed()
        for f in feeds:
            titles += [str(a.get("title") or "") for a in arts.get(f, [])]
    except Exception:  # noqa: BLE001
        pass
    if not titles:
        try:
            ent = json.loads(Path(__file__).with_name("mikan_resolve_cache.json")
                             .read_text(encoding="utf-8")).get(str(bgm_id)) or {}
            mid = ent.get("mikan_id")
            if mid:
                xml = http_get(f"{MIKAN}/RSS/Bangumi?bangumiId={mid}", retries=2).decode("utf-8", "replace")
                titles = [html.unescape(x) for x in re.findall(r"<title>(.*?)</title>", xml)[1:]]
        except Exception:  # noqa: BLE001
            pass
    return [t for t in titles if t][:limit]


def build_llm_evidence(key: str, item: dict) -> dict | None:
    """What the local model gets to read for one queued question (llm_judge).

    Everything is fetched here, outside the sync pass, and the facts a program
    can count (how many air dates, whether they are all one day) are counted
    here rather than left to the model.
    """
    kind, _, ident = key.partition(":")
    if kind == "show":
        bgm_id = int(ident)
        d = json.loads(http_get(f"{BGM_API}/v0/subjects/{bgm_id}", retries=2)
                       .decode("utf-8", "replace"))
        eps = json.loads(http_get(
            f"{BGM_API}/v0/episodes?subject_id={bgm_id}&type=0&limit=100", retries=2)
            .decode("utf-8", "replace")).get("data", [])
        dates = sorted(e.get("airdate") for e in eps if e.get("airdate"))
        distinct = sorted(set(dates))
        name = d.get("name_cn") or d.get("name") or str(bgm_id)
        return {
            "_label": name,
            "bgm": {"name": d.get("name"), "name_cn": d.get("name_cn"),
                    "type": d.get("platform"), "date": d.get("date"),
                    "episodes_total": d.get("total_episodes") or d.get("eps")},
            "facts": {"episodes_listed": len(eps), "episodes_with_airdate": len(dates),
                      "distinct_airdates": len(distinct),
                      "all_on_one_day": len(distinct) == 1 and len(dates) > 1,
                      "airdates": distinct[:20]},
            "anilist": _within(30, _anilist_facts, d.get("name") or ""),
            "mikan_titles": _within(60, _mikan_titles_for, bgm_id, default=[]),
        }
    if kind == "release":
        h = ident
        files = []
        try:
            files = qb_get_json(f"/api/v2/torrents/files?hash={h}") or []
        except Exception:  # noqa: BLE001
            pass
        if not files and not item.get("name"):
            return None  # torrent gone
        return {
            "_label": item.get("name") or h[:8],
            "torrent_name": item.get("name"),
            "mikan_title": item.get("title") or None,
            "files": [{"name": f.get("name"), "gb": round(float(f.get("size") or 0) / 2**30, 2)}
                      for f in files[:30]],
            "file_count": len(files),
            "total_gb": round(sum(float(f.get("size") or 0) for f in files) / 2**30, 2),
        }
    return None


def cmd_watch(args):
    """Long-running daemon: run a sync pass every --interval seconds.

    A single failing pass (network blip, etc.) never kills the daemon —
    it is logged and the loop waits for the next tick. Re-reads the
    cookie and recomputes the season each pass so a cour rollover and a
    refreshed mikan cookie are picked up without a restart.
    """
    interval = args.interval or int(CONFIG.get("watch_interval_seconds", 300))
    user = args.user
    purge = args.purge_files or bool(CONFIG.get("purge_dropped_files"))
    print(f"=== watch 启动 @ {datetime.datetime.now():%Y-%m-%d %H:%M:%S}"
          f"：每 {interval}s 跑一次 sync（Ctrl-C 退出）===", flush=True)
    # 搭车起 jfhook 监听线程：Jellyfin 看完一集 -> 停做种 + 标看过。
    # port<=0 关闭。token 每次事件即时取（bgm_token 会自动续期/读文件）。
    hook_port = (args.jfhook_port if args.jfhook_port is not None
                 else JFHOOK_PORT_DEFAULT)
    if hook_port and hook_port > 0:
        try:
            httpd = run_jfhook_server(hook_port, lambda: bgm_token(args))
            threading.Thread(target=httpd.serve_forever, name="jfhook",
                             daemon=True).start()
            print(f"=== jfhook 监听 :{hook_port}（Jellyfin 看完→停做种+标看过）===",
                  flush=True)
        except Exception as ex:  # noqa: BLE001
            print(f"!!! jfhook 监听启动失败（不影响 sync）：{ex}", flush=True)
    # 本地模型判断：后台队列，sync 从不等它；有游戏在跑就改用 CPU（见 llm_judge）。
    if llm_judge.start_worker(build_llm_evidence, CONFIG,
                              lambda m: print(m, flush=True)):
        print(f"=== llm 判断线程已启动（{LLM['model']}，游戏运行时改用 CPU）===", flush=True)
    while True:
        try:
            run_sync_once(
                user, mikan_cookie(args), args.season or current_season(),
                purge, bgm_token(args),
            )
        except KeyboardInterrupt:
            print("=== watch 收到中断，退出 ===", flush=True)
            return
        except Exception:
            print("!!! 本轮 sync 出错，跳过，等下一轮：", flush=True)
            traceback.print_exc()
        sys.stdout.flush()
        try:
            time.sleep(interval)
        except KeyboardInterrupt:
            print("=== watch 收到中断，退出 ===", flush=True)
            return


def main():
    default_user = CONFIG.get("bgm_user")

    def add_user(sp):
        sp.add_argument("--user", default=default_user, required=not default_user,
                        help="bangumi.tv username or id (default: config.local.json)")

    def add_cookie(sp):
        sp.add_argument("--mikan-cookie", default=None,
                        help=".AspNetCore.Identity.Application cookie (default: config)")

    def add_token(sp):
        sp.add_argument("--bgm-token", default=None, dest="bgm_token",
                        help="bangumi.tv access token (default: config bgm_access_token)")

    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)

    pl = sub.add_parser("list", help="print bangumi 在看 list")
    add_user(pl)
    pl.set_defaults(func=cmd_list)

    pp = sub.add_parser("plan", help="resolve shows -> write editable plan.json")
    add_user(pp)
    pp.add_argument("--season", help="YYYY.MM cour (default: auto from today)")
    pp.set_defaults(func=cmd_plan)

    pa = sub.add_parser("apply", help="create qB feeds+rules from plan.json")
    add_cookie(pa)
    pa.add_argument("--dry-run", action="store_true")
    pa.set_defaults(func=cmd_apply)

    pr = sub.add_parser("prune", help="tear down rules whose show left 在看")
    add_user(pr)
    add_cookie(pr)
    pr.add_argument("--dry-run", action="store_true")
    pr.add_argument("--purge-files", action="store_true",
                    help="also DELETE local files for 抛弃/未收藏 shows")
    pr.set_defaults(func=cmd_prune)

    ps = sub.add_parser("sync", help="one-shot: add new + reconcile removed (for schedulers)")
    add_user(ps)
    add_cookie(ps)
    add_token(ps)
    ps.add_argument("--season", help="YYYY.MM cour (default: auto from today)")
    ps.add_argument("--purge-files", action="store_true",
                    help="also DELETE local files for 抛弃/未收藏 shows")
    ps.set_defaults(func=cmd_sync)

    pm = sub.add_parser("mark", help="mark paused-torrent episodes 看过 on bgm (one pass)")
    add_token(pm)
    pm.add_argument("--dry-run", action="store_true",
                    help="report resolution for all stopped torrents; no bgm write, no baseline update")
    pm.set_defaults(func=cmd_mark)

    pjp = sub.add_parser("jf-played",
                         help="mark episodes Jellyfin played that the webhook never delivered")
    add_token(pjp)
    pjp.add_argument("--dry-run", action="store_true",
                     help="report what would be backfilled; no bgm write, no ledger update")
    pjp.set_defaults(func=cmd_jfplayed)

    prs = sub.add_parser("resolve", help="manual resolve: bind an unmatched show to a pasted mikan link")
    add_user(prs)
    add_cookie(prs)
    add_token(prs)
    prs.add_argument("--bgm-id", type=int, required=True, help="bgm subject id (the unmatched show)")
    prs.add_argument("--url", required=True, help="mikan Episode/Bangumi link or magnet URI")
    prs.set_defaults(func=cmd_resolve)

    pdd = sub.add_parser("dedup", help="同组同集多版本取舍：补规则黑名单 + 只留最优版本（源/语言）")
    pdd.add_argument("--dry-run", action="store_true",
                     help="只报告要改的规则/要删的种子，不实际改动")
    pdd.set_defaults(func=cmd_dedup)

    ppre = sub.add_parser("premiere", help="想看列表开播检测：开播->面板提醒+自动标在看")
    add_user(ppre)
    add_token(ppre)
    ppre.add_argument("--dry-run", action="store_true",
                      help="report what would fire; no bgm write, no state update")
    ppre.set_defaults(func=cmd_premiere)

    pac = sub.add_parser("autocomplete", help="在看番本篇全看完->自动标看过(finale已播才收)")
    add_user(pac)
    add_token(pac)
    pac.add_argument("--dry-run", action="store_true",
                     help="report what would fire; no bgm write, no panel banner")
    pac.set_defaults(func=cmd_autocomplete)

    pan = sub.add_parser("analyze", help="Intro Skipper: 同步排除列表 + 触发片头/片尾分析")
    pan.add_argument("--dry-run", action="store_true",
                     help="report the exclusion diff and the task it would run; writes nothing")
    pan.set_defaults(func=cmd_analyze)

    pau = sub.add_parser("auth", help="one-time OAuth setup so bgm token auto-renews")
    pau.add_argument("--code", default=None, help="callback ?code= from the authorize redirect")
    pau.set_defaults(func=cmd_auth)

    pw = sub.add_parser("watch", help="long-running daemon: sync every --interval seconds")
    add_user(pw)
    add_cookie(pw)
    add_token(pw)
    pw.add_argument("--season", help="YYYY.MM cour (default: auto each pass)")
    pw.add_argument("--interval", type=int, default=None,
                    help="seconds between passes (default: config watch_interval_seconds or 300)")
    pw.add_argument("--jfhook-port", type=int, default=None, dest="jfhook_port",
                    help="Jellyfin webhook 监听端口；0 关闭（default: config jfhook_port 或 8766）")
    pw.add_argument("--purge-files", action="store_true",
                    help="also DELETE local files for 抛弃/未收藏 shows")
    pw.set_defaults(func=cmd_watch)

    pj = sub.add_parser("jfhook", help="standalone: serve Jellyfin webhook (停做种+标看过)")
    add_token(pj)
    pj.add_argument("--port", type=int, default=None,
                    help="listen port (default: config jfhook_port 或 8766)")
    pj.add_argument("--dry-run", action="store_true",
                    help="report what each event would do; no qB change, no bgm write")
    pj.set_defaults(func=cmd_jfhook)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
