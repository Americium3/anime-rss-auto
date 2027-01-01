# <img src="static/icon.svg" width="28" align="top" alt="logo"> anime-rss-auto

**English** | [简体中文](README.zh-CN.md)

Fully automated seasonal anime pipeline for Windows:

```
bangumi.tv (watching list)
     │  poll every 5 min
     ▼
mikanani.me (resolve show → RSS feed of ONE subtitle group)
     │
     ▼
qBittorrent (RSS auto-download rules, your naming conventions)
     │  hardlink mirror
     ▼
Jellyfin (per-season libraries auto-created, covers, ordering)
     │  webhook: watched an episode
     ▼
stop seeding that episode + mark it watched on bangumi.tv
     ▲
     └─ untick "played" and both are undone
```

Mark a show as **watching** on bangumi.tv and everything else (subscription,
download, Jellyfin library, watched-state sync back) happens on its own. Or
just mark it **plan-to-watch**: it is promoted to watching automatically the
day it premieres (advance-release / 先行版 dumps are filtered out).

## Features

| Module | What it does | Toggle |
|---|---|---|
| **sync / watch** | bgm 在看 list → mikan feed + qB rule (savePath `<library>\<YYYY.MM>\<name>`, season tag) | core |
| **premiere watch** | a 想看 (plan-to-watch) show is auto-promoted to 在看 the day it premieres (gated by the earlier of the bgm first-episode airdate and the AniList broadcast date, since bgm sometimes files the TV-station date days after the simulcast; optional `premiere_times.json` override), firing a panel banner. Advance-release (先行版) items are rejected by name (先行/予告), size (> 2 GB), and pre-air publish date | `premiere_watch_enabled` |
| **subgroup priority** | picks one subtitle group per show by your ranked list; never downloads duplicates | `group_priority` |
| **show resolution** | maps a bgm show to its mikan feed by searching mikan for the show's `name_cn` / `name`, then its bgm aliases (别名 / romaji) when those miss because mikan indexes release/original names, so a display 中文名 that differs from them (e.g. `正后方的神威` vs. mikan's `从后面来的神威先生`) still resolves through the romaji alias. Each query is retried tilde-stripped when the exact string finds nothing because mikan's search returns zero results for any query containing `～`, which would otherwise sink every `main ～subtitle～` style title. Every candidate is confirmed by matching the mikan page's bgm id, so a loose name never binds the wrong show. A stubborn mismatch that even aliases miss can be pinned in `mikan_overrides.json` (`bgm_id` → mikan `bangumiId`), which is consulted first. Any show that has **already aired** but still resolves to nothing is entered in the panel's unfiled ledger above the shelf, a persistent state, not a one-shot event, so it clears itself once the show resolves, instead of failing silently | `unresolved_scan_enabled` / `mikan_overrides.json` |
| **manual resolve** | each row of the unfiled ledger carries a paste box: drop a mikan link in and the show is bound by hand, no `mikan_overrides.json` editing. A `Bangumi` page link, or an `Episode` page link whose page names its bangumi, persists the override and subscribes through the normal pipeline (feed + rule + mikan sub, same folder conventions); an `Episode` link is also downloaded itself immediately (the exact release you picked, even if the rule's group filter would never match it). An `Episode` page with **no** bangumi backlink (one-shot releases: 冷番补完-style movies/specials that belong to no mikan bangumi and can never match RSS) or a raw magnet URI becomes a one-shot import: the magnet is handed straight to qB under the show's library folder, and `manual_imports.json` records `infohash → bgm subject` so mark-watched / jfhook / autocomplete claim the ruleless torrent exactly as if a rule had downloaded it (a subject with a single main episode resolves without an episode number in the file name, movie treatment). A hand-pasted torrent is never swept as a raw release or a pack, whatever its name says. A 想看 show is promoted to 在看 on success, and its row clears immediately. Also scriptable: `python anime_rss.py resolve --bgm-id N --url <link>` | always on |
| **replace source** | a show bound by hand keeps a box on its card listing the release it holds, with the same mikan-link and magnet fields. Submitting one asks for confirmation, takes the new source, then deletes the old release from qB with its files and mirror links. The old one goes only after the new one was accepted, so a bad paste never leaves the show empty | |
| **group switch** | the card's group picker names each subtitle group the way that show's own mikan page does, because a subgroup id is not one group everywhere (#203 is 桜都字幕组 on one page and Skymoon in the priority list). Switching deletes the old group's files, points the rule at the new feed, and sets `mustContain` to the one Simplified-Chinese tag the group posts once per episode (soft-subbed 内封 over hard-subbed 内嵌), so a group that posts three variants per episode still yields one file | |
| **keyword** | a show's card has a keyword box for the group it follows. Only that group's releases whose title matches are downloaded, and the keyword outranks every automatic choice: it replaces the rule's `mustContain` (group filter, Chinese-subtitle whitelist, one-tag-per-episode), drops any `mustNotContain` entry that would reject what it asks for (a keyword of `ABEMA` lifts the ABEMA blacklist for that show), wins the same-episode dedup over a better-ranked source or language, and is never deleted as a raw release. Syntax is qB's: a space means all words, `|` means any one, `*` and `?` are wildcards, and square brackets copied from a title are read as separators. Typing previews the group's feed with each release marked taken or not, and says how many episodes it covers and how many would come in twice. Saving rewrites the rule at once and re-adds matching episodes that were downloaded earlier and later deleted (qB never re-reads an article it has marked read); other versions of an episode are deleted only after the keyword's copy has finished. Keywords are stored per show and per group in `custom_keywords.json`: switching to another group leaves the keyword with the old group, and switching back brings it back. The sync pass writes them onto the rules every time, so a rule rebuilt or edited elsewhere returns to its keyword | |
| **uncatalogued stock** | the ledger row above is dismissible and the state it reports is not, so acknowledging the warning used to take the only control that could fix the show with it. The show still had no feed, the daemon still said so every pass, and nothing on the panel could reach it any more. A show mikan has no entry for carries a `?` on its sign, an **Awaiting mikan** list counts them across every collection type at once (a film sits in 想看, not 在看, which is why this cuts across the lists instead of being one of them), and the show's own card carries the two ways in as separate controls: bind a mikan entry (subscribes the season and follows it from then on) or paste a magnet (takes that one release into the library). Both reach the same endpoint, which classifies whatever is pasted, so neither can reject what belongs in the other; they stay apart because they are different decisions, and a film (most of what lands here, mikan being worst at exactly those) is nearly always the second. None of these can be dismissed: they clear when the show resolves, and not before | always on |
| **prefer-variant** | some groups publish one episode in several variants: by source (Baha / CR / ABEMA / B-Global…) or by subtitle language (简日双语 / 繁日双语, also written JPSC / JPTC / CHS / CHT). Blacklisted sources (ABEMA, B-Global) are folded into every rule's `mustNotContain` so the feed rejects them and they never download; if more than one variant of the same episode does land, only the highest-priority one is kept after download and the rest are deleted (files included). Ranking is lexicographic across dimensions (source first, then language, then revision: Baha ＞ CR, simplified ＞ traditional, original ＞ V2/V3). The language tier is a set of synonym markers, so both CJK (简/繁) and Latin abbreviations (SC/TC/CHS/CHT/GB/BIG5, incl. glued forms like JPSC/JPTC) are recognized while mid-word false hits (disc/watch) are avoided. Revision is the lowest-priority tiebreaker: when the same episode lands as both an original and a re-release (`[V2]` / `04v2`), the original you already have is kept and the later revision is deleted. A lone V2 with no sibling is never touched. Untagged releases are left untouched, and only cours after the cutoff are affected. Run standalone with `python anime_rss.py dedup [--dry-run]` | `prefer_variant_enabled` / `source_blacklist` / `source_priority` / `lang_priority` |
| **no-raw guard** | a fallback subtitle group (not in `group_priority`, so no custom filter) would otherwise get an empty `mustContain` and grab anything in its mikan feed, including cross-posted streaming raws with no Chinese subtitle (e.g. a Netflix dual-audio rip carrying the show's English title). Two lines of defence: new rules for such groups require a Chinese-subtitle marker in the title (`cjk_sub_required`, a single `\|`-OR term so the feed rejects raw releases. `CR` and `Baha` are whitelisted too, since Crunchyroll and Bahamut 動畫瘋 rips carry official Chinese subs but tag the title with the platform, not the language, so groups that only mirror those platforms aren't blocked wholesale; the untranslated ABEMA/B-Global rips stay excluded via `source_blacklist`), and any downloaded torrent whose name matches a raw-platform tag (`hard_reject_tags`, e.g. `NF WEB-DL`) is deleted outright regardless of siblings. When the whitelist grows, existing fallback rules are upgraded in place on the next pass (old default strings are recognized by prefix, custom per-group filters are never touched). Both respect the season cutoff; the second leaves a folder alone once no rule points at it (finishing a show removes its rule and keeps its files, and anything held there is put back); and both stand down for a show subscribed to mikan's raw bucket (`raw_subgroup_ids`; mikan files every untagged upload under one global subgroup, id 202, and calls it 「生肉/不明字幕」): pointing a rule there is a standing request for exactly what these two throw away, and enforcing them means downloading the asked-for episode and deleting it again every pass, forever, saying so only in the log | `cjk_sub_required` / `hard_reject_tags` / `raw_subgroup_ids` |
| **no batch packs** | a season pack that lands in the feed of a show you already follow (LoliHouse posts one after the finale, `[01-12]`) duplicates every episode on disk. Each sync deletes torrents named like a pack (an episode range in brackets, or 合集/Batch) together with their files. Old-cour shows and packs you pasted by hand are left alone | `reject_batch_packs` |
| **mikan re-file** | a show whose mikan entry doesn't exist yet falls to the loosest search tier and binds to the nearest title; for a cour bgm split in two, that is the *other* half. The rule built from that guess then vouches for it, because the resolve fast path trusts any mapping a live feed carries, so the guess outlives its TTL forever; when mikan later opens the show's own entry, the old feed simply stops mid-season and nothing errors. Unconfirmed (`low`) mappings are therefore re-searched on the normal 24h TTL even while a rule carries them, and when one moves the rule follows it: same folder, same subtitle group, same `previouslyMatchedEpisodes` (episodes already downloaded must not come back), only the `bangumiId` changes, and the abandoned feed is dropped once nothing points at it. A feed claimed by two watched subjects at once is left alone. Moving it would unsubscribe the other half. Confirmed mappings (the mikan page names the bgm subject) cannot move and stay network-free | always on |
| **ANi grace fuse** | if the top-priority group hasn't published when a show first appears on mikan, wait N hours before locking a lower one (missed items are backfilled from the feed) | `ani_grace_hours` |
| **reconcile** | show moved to 看过 → drop the qB rule (files kept); moved to 抛弃 → drop the rule and unsubscribe from mikan, and delete its torrents, files and Jellyfin mirror links (`drop_deletes_files`, default on, covers the files only); removed from collection entirely → unsubscribe + delete files. Two guards against false teardowns: a rule created earlier in the same pass is never a teardown candidate, and a split-cour show (one mikan entry shared by several bgm subjects) keeps its rule while **any** of those subjects is still 在看, since the mikan page may still identify the entry by the finished half, which reads as 看过 | `purge_dropped_files` / `drop_deletes_files` |
| **mikan sign-in** | mikan answers "success" to a subscribe or unsubscribe whatever the cookie is, even a dead one, so the reply proves nothing. Each pass checks the sign-in on its own. While it is dead, subscription changes wait in `mikan_queue.json` and the dashboard shows a MIKAN SIGN-IN EXPIRED banner. The banner lists the steps for copying the cookie out of the browser's developer tools and has a box to paste it into. A pasted cookie is checked against mikan before it is written to config, so a dead one never replaces the old one. A cookie edited into config by hand is picked up too: watch and the dashboard re-read it without a restart. Once a working cookie is in, the queue runs and the banner goes away. Every show in your 抛弃 list is swept once and its mikan entry queued for unsubscribe, which covers old-cour shows and drops torn down while the sign-in was dead. Downloads never depend on it: qB reads public feeds | `mikan_cookie` |
| **season cutoff** | shows older than a cour cutoff are never touched: no adds, no deletes. A cross-cour show (半年番/年番) keeps being auto-managed while it is still broadcasting, decided from the authoritative broadcast schedule (bgm per-episode airdates: the show counts as current while its final scheduled episode airdate is today or later; AniList `status` is a fallback). Once it finishes airing it reverts to a manual old show, so a still-running 2-cour/year-long show is not frozen just because its start cour fell behind the cutoff, and a long show that finished seasons ago is never re-touched. Individual shows can also be pinned "current" by bgm id | `skip_before_season` / `pin_current_bgm_ids` |
| **split-cour continuation** | a fansub numbers a season straight through while bgm splits that season into two subjects, the second restarting at episode 1, so ANi's `第四季 - 13` matches nothing: not the first subject, which stopped at 11, and not the second, whose own numbering calls it 2 and whose whole-series `sort` calls it 79. The episode reaches neither qB's stop nor bangumi, and the only trace is one skip line. When a number fits neither numbering of the subject the mikan page names, the episode is retried against the other subject that resolved onto the same mikan entry, offset by however many main episodes the first one had. Applied only when all of: both subjects resolved onto the same feed; the number is not already valid in the earlier subject (they overlap, both have an episode 5); it becomes valid in the later one once offset, at 1 or above; and the earlier subject finished broadcasting before the later one began, which also settles direction. When the mikan page names the **later** half instead, no sibling can answer for the number (that entry resolves to the later subject and nothing else), so the offset comes from the other side: bangumi's own `前传` relation names the earlier half, and the episode then belongs to this very subject shifted down by however long that half ran. That is the shape mikan leaves once it gives a split cour two entries, and the only shape a show first resolved *after* the split ever has | always on |
| **borrowed mikan entry** | mikan sometimes files a sequel under its prequel's entry, and the resolver can only match it there by name, so the page names a different bgm subject. Two things went wrong with that. A rule made for the sequel had its torrents claimed by the prequel through the page, and when the prequel sat before the season cutoff every episode was skipped as an old cour: Jellyfin played it, qB kept seeding it, bgm never heard about it. And a 想看 sequel with no air date yet was promoted the moment its name matched, because the prequel's entry already had episodes in it, so the new rule downloaded the prequel all over again. Now each rule records the subject it was made for, and a rule in a current cour folder whose page subject is an old cour falls back to the current subject the pipeline resolved onto the same entry. Episode numbers on a borrowed entry are read as continuing the prequel's count first (a one-episode first stage makes the sequel's ep 1 arrive as `[02]`), then as the sequel's own number. A name-match guess onto another subject's entry is never promoted or subscribed before it has a premiere date that has passed, and when its rule is created every article mikan published before that date is marked read in qB first, so only the sequel's episodes download | always on |
| **mark-watched** | you pause a finished torrent in qB → that episode is marked watched on bgm (transition-based, never bulk-marks) | `mark_watched_enabled` |
| **autocomplete** | once every main-story episode of a 在看 show is marked watched on bgm (by you, or by mark-watched / jfhook), the whole show is auto-promoted to 看过, which reconcile then acts on (drop the qB rule, keep mikan + files), firing a panel banner with a one-click "rate & review on bgm" link straight to the show's subject page. Two guards keep it honest: it reads per-episode collection status (not the unreliable `eps` count), and it only fires once the finale has aired (every 本篇 airdate ≤ today), so a still-airing show whose listed episodes you happen to have all watched is never collected early. Respects the season cutoff like every other write pass. Run standalone with `python anime_rss.py autocomplete [--dry-run]` | `autocomplete_watched_enabled` |
| **Jellyfin mirror** | hardlinks new episodes into a `<mirror>\<cour>\<show>\Season 01\` tree (0 extra bytes, seeding untouched). A sidecar subtitle (`.ass` / `.ssa` / `.srt` / `.vtt` whose name starts with its video's name) is linked beside its episode. Fansub language tags Jellyfin cannot read are renamed on the way: `sc` is Sardinian to Jellyfin, so `<video>.sc.ass` becomes `<video>.简体中文.chi.ass` (likewise `chs`/`gb`, `tc`/`cht`/`big5` as 繁體中文, `jpsc`/`chs_jpn` as 简日双语). A subtitle already linked under another name is not linked twice. Videos under a `SPs`, `Specials`, `SP`, `Extras`, `Extra`, `Menu`, `Menus`, `PV`, `CM`, `NCOP`, `NCED` or `特典映像` folder go to `Season 00` (any letter case, so DBD-Raws' `menu` counts). Jellyfin misnumbers a few name layouts. It reads the `10` of `HEVC-10bit` as the episode number, takes a number that belongs to the title (`2nd Season - 40` reads as 2, `17-26 - 01` as 26), and finds no number at all in `第08話` or `01【完全无修版】`. A name in one of those layouts gets a `<video>.nfo` beside its link that pins the season and the episode number found in the name; Jellyfin's NFO reader takes it over the filename, and online metadata still supplies titles. Links mirrored before this get their NFO on the next pass, and an NFO already there is left alone. The hand-built `Ancient` folder is linked by `build_mirror.ps1`, never by the watcher, but its existing links get the same NFOs. A season folder there in which two videos parse to the same number is skipped, because that means a second series or a set of extras is mixed in with the episodes and the folder has to be sorted by hand first. A marked NFO whose video is gone is removed | `jellyfin_mirror_enabled` |
| **Jellyfin autolib** | new cour folder → auto-create a Jellyfin library with a generated cover, newest-first ordering | `jellyfin_autolib_enabled` |
| **Jellyfin prune** | cour deleted from the source library → mirror + Jellyfin library removed; and per-file: a video whose source file no longer exists (e.g. a variant removed by prefer-variant or a subtitle-group switch) has its orphaned mirror hardlink pruned so Jellyfin stops showing the stale version ; a link in the wrong season folder (an extra linked into `Season 01` before its folder counted as special) is removed so only the `Season 00` copy stays; a mirrored subtitle and the mirror's own episode NFO go with their video (multiple safety gates: aborts if source root missing/empty, skips a show with zero source videos) | `jellyfin_mirror_delete_enabled` |
| **Jellyfin empty-series self-heal** | a mirror-rebuild race can leave a series looking empty in Jellyfin, so playback fails with "Unable to find a valid media source". One API call per pass finds series with 0 episodes but video on disk and recursively refreshes them (zero cost for healthy shows, guarded against mid-scan storms) | `jellyfin_heal_empty_enabled` |
| **Intro Skipper trigger** | an episode that lands at 21:00 would otherwise have no skip button until the plugin's next nightly sweep, so hardlinking a new file into the mirror kicks the Intro Skipper detection task instead. Three things keep that from becoming a CPU tax: it first waits for the library scan the mirror just started to reach `Idle` (triggering mid-scan would fingerprint a library that does not contain the new episode yet, a long run that finds nothing), it never fires while the task is already running, and it is throttled to one trigger per `intro_skip_min_gap_minutes`. The wait runs off-thread, so the rest of the pass is not held up. Scope is bounded by `analyze_skip_before_season`: every mirror folder older than that cour (plus non-cour folders like `Ancient`) is written into the plugin's own `PathExclusions`, which is a **blacklist** of path roots, so a cour created later is analysed by default and needs no maintenance. The list is maintained from the same place that auto-creates the cour libraries, and any entry you added yourself outside the mirror is left alone. Run standalone with `python anime_rss.py analyze [--dry-run]` | `intro_skip_analyze_enabled` / `analyze_skip_before_season` |
| **jfhook** | Jellyfin Webhook plugin → finished an episode → stop seeding it + mark watched on bgm. "Finished" is a completed `PlaybackStop` or Jellyfin's own `UserDataSaved` / `PlaybackFinished` with `Played` true, because either one can arrive without the other. Every copy of that episode in the show's folder stops, so a second release (a keyword pick beside the plain one, a pack carrying a TV cut and an uncut file) does not keep seeding. A played file is matched to its torrent by full file name, including files inside folder torrents, before falling back to the name without its extension. The listener answers `Connection: close` and queues each event for one worker, so Jellyfin never sends into a closed connection and events are handled in the order they arrived. It undoes itself too: unticking "played" in Jellyfin or Findroid resumes seeding that episode and puts its bgm episode status back to 未收藏 (type 0), so a misclick is one more click to fix rather than two manual repairs. Both directions are classified from the same event (`UserDataSaved` + `SaveReason=TogglePlayed`, on `Played` true/false, an explicit false only, since the webhook template renders inapplicable fields as `""` and "absent" must not read as "unticked"), and a `PlaybackStop` that merely fell short of completion is someone stopping halfway, never an undo. The undo path resolves through the **same** `resolve_torrent_target` collar as the forward one, so the `Ancient` hard gate and the `skip_before_season` red line are inherited rather than reimplemented, and each leg is independent. An undo is skipped while Jellyfin still reports the item played: Findroid replaying its offline state can send a stale untick beside the real tick. A qBittorrent failure still lets the bgm write through. Undo is the gentler direction (resuming a torrent costs upload traffic; a bgm mark can be re-applied), so it runs unthrottled by default; marking a whole **series** played cascades one webhook per episode, and `jfhook_reverse_rate_limit_per_min` puts a per-minute ceiling on the undo direction only if you want one. Debug with `python anime_rss.py jfhook --dry-run` | `jfhook_port` / `jfhook_reverse_enabled` / `jfhook_reverse_rate_limit_per_min` |
| **jf-played reconcile** | the pull half of the Jellyfin link, and the reason a missed episode is no longer permanent. jfhook is *at-most-once*: Jellyfin fires a webhook once and never replays it, so an episode watched during any window where the hook could not act on it (a resolver bug, a daemon restart, the plugin failing to deliver) was lost with nothing left to retry. mark-watched cannot cover for it either, because it waits on a seeding → stopped transition and a hook that failed never stopped the torrent, so the transition it waits for is exactly the one that never comes: both halves of the design depended on the same delivery. This pass sweeps Jellyfin's `Played` flag every run and marks anything bgm has no record of, stopping the torrent the failed hook left seeding. A ledger of item ids keeps a steady pass at one Jellyfin call and no bgm calls, and the design rests on which failures get written to it. Settled verdicts (Ancient, an old cour, no rule, torrent gone) are recorded and never revisited, while anything that a later fix could change (bgm not answering, or an episode number this code does not yet understand) is deliberately left out, so the sweep comes back for it instead of having certified the bug's answer as final. Items already in the ledger are still looked at every pass: if any copy of a played episode is seeding again, it is stopped (same red lines, no bgm write). A first run records the existing backlog without acting on it. Run standalone with `python anime_rss.py jf-played [--dry-run]` A season pack is one torrent with many episodes, so there the played file's own name gives the number (extras such as NCOP are skipped), and the pack stops seeding only once Jellyfin has played every episode in it. | `jellyfin_played_reconcile_enabled` / `jellyfin_played_scan_limit` |
| **stop finished shows** | once a whole show is marked 看过, whatever of it still seeds (or starts seeding again) is stopped, however long ago the episodes were watched. The show's rule is gone by then, so the save folder's owner is kept in `rule_owners.json` | `stop_finished_shows_enabled` |
| **event ledger** | every episode that lands in the library appends one entry to an append-only `events.json` (monotonic `seq`, atomic write, retention `max(newest 500, last 30 days)`), as does every new show subscription, deduped per (show, group) against the entries still on file, and skipped entirely when the same pass's premiere banner already announced the auto-subscription, so one premiere reads as one card, not three. Served at `GET /api/events?after_seq=…&limit=…`, ascending by seq, with `hasMore`, so an external message centre can follow it with a cursor and miss nothing, including across its own downtime (the file can be read directly too). The entry is written when the episode is hardlinked into the library, so "landed" means it is actually there to watch rather than merely queued, and that pass is idempotent, so each episode is announced exactly once. A first run backfills the previous 48 hours from the mirror, so the ledger is not empty on day one | always on |
| **web UI** | local dashboard at `http://127.0.0.1:8767`, built as one place: a small seaside station at midday, drawn live in 3D with three.js. Water, clouds, grass, wires and cherry petals are always moving. **Shows** stand on the quay in glazed poster cases, three rows, sixteen to a page; the one you pick stands large at the left with its title, how many episodes are ready, its next broadcast, its episodes as stops on a line, and three tickets: details, its Bangumi page, its Mikan page. Cases carry a badge read from bgm's episode list: a pink blossom with the number downloaded and unwatched, a blue tag for episodes aired but missing, `…` for downloading, `?` for a show mikan has no entry for. The **name board** over the platform is the list you are in (dropped, on hold, completed, watching, plan to watch, awaiting mikan) with its two neighbours at the ends of the line. The **pole** at the right carries the weekdays (press one to narrow the list), the timetable, search, sort, the duty room, settings and notices. The **pink sign** starts a sync, and the train leaves the platform while one runs. Loading is a short train ride: you sit in the railcar, the bay goes by outside, and when the station is ready the doors open and you step out into it. The display over the door shows real progress and says so when the backend is down. <br><br>Things that swing or rise in front of the station: a show's **details** (episode line from `GET /api/progress` with bgm airdates, downloads and your watched marks, subtitle group picker, keyword rule, downloads, grace countdown, manual resolve, both links); a **weekly timetable** in your own time zone with time-of-day and premiere filters and a line at the current time; **sort and season**; the **duty room** (local and Tokyo clocks, the next 48 hours, progress of every show with the furthest behind first, what is waiting to be watched, qBittorrent and sync state, a census of the archive by year); **notices** (premieres, shows without a feed, held early releases, faults); **settings** (language, text size, sound, the train ride, subtitle group priority, daemon log). Sounds are computed in the page from models of the things that make them, with no recordings, and start after your first press; they can be effects only, effects with the sea and the wind, or off. <br><br>Keys: ←/→ lists, ↑/↓ pages, 1–9 jump, `/` search, Enter opens the show in front, Esc closes. Links: `?card=<bgm id>`, `?tab=schedule`, `?panel=<board, find, sort, settings, desk or notices>`, `?lang=zh`, `?sort=score-desc`, `?size=l`. An upright phone shows a third of the station at a time and a finger pulls the view along it. A browser without WebGL 2 gets the same boards and lists in front of a still picture (`?plain` forces it). Every panel draws inside its own boundary: one that throws prints a notice on its own card and the rest still draw | `webui.py` |

Each module is independently toggleable in config, so you can take only what you need.

## Files

- `anime_rss.py`: everything above except the panel; stdlib only, single file.
  Subcommands: `list`, `plan`, `apply`, `prune`, `sync`, `watch`, `mark`, `autocomplete`, `resolve`, `dedup`, `premiere`, `analyze`, `auth`, `jfhook`, `jf-played`.
- `llm_judge.py`: the local model's second opinion (Ollama, `qwen4:35b-a3b` by default).
  Stdlib plus optional `psutil` for game detection. `scripts/llm_eval.py [--cpu]` runs it
  over known shows and release names and prints a score.
- `webui.py` + `static/index.html`: FastAPI control panel on `http://127.0.0.1:8767`.
  The boards, lists and logic are inline in `index.html`; the station is a set of ES
  modules in `static/station/`. `webui.py` serves both with `Cache-Control: no-cache`
  (revalidate, do not guess a freshness lifetime) and rewrites every `/static/…` file
  reference in the shell to carry that file's mtime. The shell also carries a build stamp
  on `<html data-build>`, the newest of `index.html` and the station's modules; a tab left
  open across an edit notices (`GET /api/version`) and offers a reload.
  Covers are hung in a WebGL scene, which may only use pictures from its own server, so
  `GET /cover/<400|800>/<path>` fetches them from bangumi's image host once and keeps the
  newest 1500 in `cover_cache/`. It answers for that one host and for cover paths only.
- `static/station/`: `main.js` puts the scene together and `frame.js` runs it.
  - What it is made with: `kit.js` (quality steps, surfaces, the shared material), `light.js`
    (sun, shadows, sky), `bounce.js` (the light things throw at each other, looked up in a lattice),
    `air.js` (one haze for near and far), `lens.js` (what happens between scene and screen),
    `rig.js` (many moving things in few draws), `wind.js`.
  - How it stays light: `boot.js` loads the modules one at a time, `prep.js` gets everything ready
    beside the ride in pieces of a few milliseconds, `seen.js` finds out what is hidden for good
    from where the viewer stands and leaves it out, `pace.js` decides how often a frame is drawn.
    `?all` switches `seen.js` off, `window.__prep` lists what was prepared and how long it took.
  - What stands there: `quay.js`, `line.js` (causeway and track), `stop.js` (shelter, poles,
    fence), `train.js` and `coach.js`, `nature.js` (where the trees stand), `trees.js`,
    `bough.js`, `petals.js`, `land.js`, `meadow.js`, `water.js`, `far.js` (hills and clouds), `case.js` (poster cases),
    `enamel.js` and `signs.js` (everything with words on it), `type.js` (lettering).
  - What you do in it: `touch.js` (pointer), `walk.js` (the upright phone), `arrive.js`,
    `ride.js` and `carriage.js` (the way in; the carriage runs in a worker of its own).
  - What you hear: `voices.js` computes every sound and `sound.js` plays them.
  - `vendor/three.js` is a bundled three.js (MIT). `art/` holds pictures rendered from the
    station's own models: the carriage, the parts of the boards, the still. `tex/` holds the
    surfaces; its README says what each is based on. `far/` holds what was calculated beforehand:
    the woods across the bay (`scripts/art/far.py`, Blender), the clouds (`clouds.cpp`), both cut
    up by `far_tiles.py`, and the bounced light (`bounce.cpp`, from the triangles that
    `bounce_export.js` reads out of the running page).
- `static/_probe.html`, `static/_states.html`: the validation bench (see below). They live
  under `static/` because the assertions have to run same-origin with the panel.
- `scripts/`: `probe.ps1` (assertions), `shot.ps1` (screenshots), `states.ps1` (screenshots
  with hover/focus painted in), `bench_server.py` and `_bench.ps1` (shared plumbing).
  Screenshots land in `scripts/shots/`, which is gitignored.
- `static/fonts/`: Ma Shan Zheng for titles and LXGW WenKai for everything small, both SIL OFL and cut down to the
  characters needed; see `LICENSE.txt` there. A title with a character the brush face lacks is set in WenKai throughout.
- `static/brand/`: the app's mark in every format anything asks for. Generated, never hand-edited: the marks for all five local services are drawn by one script, kept at `icons/gen.py` in the Atrium repo.
- `run_watch*.bat/vbs`, `run_webui*.bat/vbs`: hidden autostart launchers
  (drop shortcuts to the `.vbs` files into `shell:startup`).
- `mikan_overrides.example.json`: optional `bgm_id → mikan bangumiId` map,
  consulted first by the resolver. The panel's manual-resolve paste box writes
  this file for you; hand-edit it only for scripted/offline use (find the id in
  `mikanani.me/Home/Bangumi/<id>`).
- `manual_imports.json`: one-shot import ledger (auto-created, gitignored):
  `infohash → bgm subject` for panel-imported torrents that have no qB rule to
  answer for them, so mark-watched / jfhook can still claim them.
- `events.json`: the automation ledger (auto-created, gitignored). Append-only,
  so deleting it loses history rather than rebuilding it; consumers detect the
  restarted `seq` and resync from what remains.
- Runtime caches (auto-created, gitignored, safe to delete, rebuilt next pass):
  `mikan_resolve_cache.json` (bgm_id → mikan resolution), `episode_span_cache.json`
  (per-episode airdate schedule, shared with the panel), `subject_season_cache.json`
  (immutable air cour), `heal_pending.json` (a flag for the Jellyfin empty-series scan),
  `cover_cache/` (cover pictures for the panel),
  `qb_last.json` (qBittorrent's last answer, so the panel opens with what it knew while
  qBittorrent is down; read-only, nothing that changes a rule or a file uses it),
  `intro_skip_state.json` (when the Intro Skipper task was last triggered; losing it
  costs one extra trigger, nothing more).

## Validating the panel

Three reusable scripts, all driven by a fixture dataset held inside `index.html` rather
than by the live panel:

```powershell
pwsh scripts\probe.ps1                      # assertions: en and zh, plus a fault run
pwsh scripts\probe.ps1 -Lang zh             # one language
pwsh scripts\shot.ps1                       # screenshots of the station
pwsh scripts\shot.ps1 -Panel board -Width 1400
pwsh scripts\states.ps1                     # screenshots with hover/focus states painted in
pwsh scripts\states.ps1 -Scene gauge        # list | gauge | long | timetable | picker | sort | desk | notices | settings | find | all
```

`probe.ps1` serves `static/` from a throwaway port, opens `_probe.html` in headless Chrome,
and reads back the assertions it wrote. The probe drives the panel with real pointer and
keyboard events inside a same-origin iframe and checks that state actually changed: the
train moves to the episode under the pointer, a sort key returns to the default order on
its third press, hovering one appearance of a show lights the others, the console stays
silent. **It never opens the live panel.** The frame is loaded with `?fixture`, which
replaces `fetch` with a canned dataset and *refuses* every non-GET, because each mutating
route here does something irreversible (deleting a show's files, ending a grace window,
writing a bangumi collection) and a test run must be unable to reach one by accident.

The last pass runs with `?fault=upcoming`, which makes one panel throw on purpose, and
asserts that it prints a notice on its own card and that every panel after it still draws.

`states.ps1` exists because a plain screenshot cannot show a hover effect: nothing is under
the pointer, so every `:hover` rule is inert. It dispatches real events for the script-driven
states and rewrites the page's own `:hover` / `:focus` rules onto attributes for the rest,
so a hover rule added later is covered without anyone maintaining a list.

The assertions and the state shots open the panel with `?plain`, without the 3D scene. The
signs in the scene are drawn from what `signs()` returns, and the probe checks that.
`shot.ps1` draws the scene itself, at one fixed moment (`?t=14`).

## Performance

A steady-state 5-minute pass completes in well under a second (~108s → ~0.8s on the
reference setup). Every network-heavy pass shares one per-run context, so each show is
resolved / spanned / typed at most once; mikan resolutions persist across runs, and a show
that already has a qB rule needs zero mikan calls (its `bangumiId` is read straight from
the rule's feed). A short-lived negative cache stops re-searching 想看 movies/specials mikan
will never index. The Jellyfin empty-series `/Items` scan and the library-folder check
run only when the mirror changed or every N passes, not every pass. Knobs:
`resolve_ttl_seconds` (default 24h, resolved-identity refresh; a ruled show never refetches),
`resolve_negative_ttl_seconds` (default 30 min, how long a show is skipped before re-search when
mikan does not list it, lists it with no fansub yet, or only matched it by name; set `0` to
disable and re-search every pass), `heal_backstop_passes` (default 12, 
the quiet-pass backstop period for the Jellyfin scans). Shows in ANi grace or with a manual
override always refetch their subgroup roster, so a late higher-priority group is never missed.

## Setup

1. Requirements: Windows, Python 3.11+, qBittorrent with Web UI (localhost,
   passwordless), and optionally Jellyfin + the Webhook plugin.
   The panel needs `pip install fastapi uvicorn`.
2. Copy `config.example.json` → `config.local.json`, fill in your values
   (bgm user id, mikan cookie, Jellyfin API key, paths).
3. One-shot: `set PYTHONUTF8=1 && python anime_rss.py sync`
   Daemon: `python anime_rss.py watch` (sync every 5 min + jfhook listener).
4. Panel: `python webui.py` → open http://127.0.0.1:8767.

`jellyfin_url` defaults to `http://127.0.0.1:8096`, and the literal address
matters: on Windows, `localhost` resolves to `::1` first, and a Jellyfin bound
only to IPv4 leaves that connection to time out before the retry, a flat ~2s on
*every* call, measured here at 2.05s against 0.016s. If your config still names
`localhost`, that tax is most of what the Jellyfin passes cost.

bgm token: either a 365-day personal token (`bgm_access_token`) or OAuth with
auto-refresh: create an app at https://bgm.tv/dev/app, fill
`bgm_client_id`/`bgm_client_secret`, run `python anime_rss.py auth` once.

## Conventions this automates

- qB save path `<bangumi_library>\<YYYY.MM>\<English show name>`, tag `<YYYY.MM>`.
- RSS feeds nest under a `<YYYY.MM>` folder, which is created explicitly before
  subscribing, because qBittorrent 5.x's `addFeed` does not auto-create parent folders
  (a missing season folder makes it 409, leaving a rule with no feed behind).
- One subtitle group per show: the mikan RSS URL itself is group-scoped.
- Cours: 01 / 04 / 07 / 10; a cour string sorts lexicographically (`2026.04 < 2026.07`).
- A show premiering within `cour_rollover_days` (default 14) of the next cour's
  first day is filed under that next cour, not the calendar quarter its date falls
  in: an end-of-September premiere is an autumn show that got a head start, and
  all but one of its episodes air in the autumn cour. Set to 0 for plain calendar
  quarters. `python test_season.py` covers the rule. The `skip_before_season`
  cutoff below deliberately does NOT see this rollover: it compares the plain
  calendar cour, so which old shows are hands-off never changes with a display
  rule.
- Destructive actions (deleting files/rules) only ever apply to shows from
  `skip_before_season` onward; older shows are strictly read-only to the tool.
  Two exceptions still count as "current": a bgm id in `pin_current_bgm_ids`
  (an explicit per-show override), and a cross-cour show still broadcasting (a
  半年番/年番 whose final scheduled episode airdate is today or later, per the bgm
  episode schedule). A long show that has finished airing is read-only again.
- Every one of those judgements is an answer from bgm, so the tool separates "bgm
  answered, and the answer is no" from "bgm did not answer". A 404 is an answer and is
  cached; a 5xx, a timeout or a rate limit is not, and is never written to a cache.
  When a pass cannot get an answer it skips the show and retries next round; an
  unreachable bgm is not evidence about a show.

## The local model

The rules settle most shows. Two kinds of question go to a local model instead,
each asked once and cached in `llm_verdicts.json`:

- What kind of release a show is (movie, season put out in one day, season split
  into drops, weekly). Asked when bgm lists no episodes, or lists exactly one on a
  subject that is not a 剧场版. bgm's own 剧场版 type and a plain schedule need no model.
- What a torrent carries (simplified, traditional, both or no Chinese subtitles; single
  episode, season pack or movie). Asked when the rules want to delete it.

The sync pass never waits. It queues the question (`llm_queue.json`) and a worker
thread in `watch` answers it, with thinking on, taking ~30 s to ~3 min a question. The
model runs on the graphics card; while a program from a Steam, Epic or GOG game folder
is running it runs on the CPU instead (`num_gpu 0`). Answers below `min_confidence`
(0.7) are ignored.

Nothing irreversible rests on the model alone. Retiring a one-shot rule waits until
the show's kind is settled. A deletion the rules ask for goes ahead only when the
model agrees; until then the torrent is stopped and listed on the panel under 暂扣
(`held_deletions.json`), where Keep and Delete settle it by hand. With the model off
(`"llm": {"enabled": false}` in `config.local.json`) the rules act alone, as before.

## Safety notes

- `config.local.json` holds all secrets and is gitignored; nothing sensitive
  is hardcoded.
- No cache entry is allowed to record a failed lookup as a fact. This matters most
  for `subject_season_cache.json`, which has no expiry (an air cour is immutable): a
  cour wrongly recorded as unknown reads as "current", which is what makes an old
  hands-off show eligible for teardown. `python test_bgm_outage.py` covers the
  behaviour under a simulated outage.
- The Jellyfin prune step refuses to run if the source library is missing or
  empty (unmounted-drive protection) and aborts on implausibly large deletions.
- The web UI binds to 127.0.0.1 by default; set `webui_host: "0.0.0.0"` only
  on a trusted LAN (it has no authentication).
## Episode maps

Open **Settings** and choose **Create new map**. Paste a Mikan show URL or a Bangumi subject URL. For a manual match, enter one URL per line in playback order, with one entry on at least one side. Check the group, starting numbers and lengths before saving. A feed exception applies only to the named source on this map.

The lamps write directly to Bangumi. Turning a lamp off puts that subject on hold and keeps existing files. The numbered tiles only select episodes. Save a map before adding subjects to the watchlist to avoid starting an ordinary whole-feed rule. If a rule already exists, the editor asks before replacing it.

The watch process reads mapped feeds itself and sends individual releases to qBittorrent. Each Mikan entry keeps one folder. Pause a map in the editor to suspend its downloads without handing the feed back to the ordinary planner. Back up the local episode_maps.sqlite3 database with your configuration.

## Local subtitles

Press the **Subtitles** sign on the post at the right of the station, the **Subtitles** key on a show's card (it opens that show), or **Settings → Subtitles**; [this link](http://127.0.0.1:8767/?subtitles) goes straight to the queue. The sign is always up and counts the episodes that wait or are being worked on. The panel checks completed qBittorrent downloads once a minute. Only ABEMA releases without subtitles appear automatically. Use **Choose a show** to check another source once. Picking a show leaves the queue and future recommendations unchanged. It starts with the last two days and all mapped shows. A subtitle track or a matching sidecar file counts as subtitled. Check for text printed into the picture before you click Generate.

Choose English or 简体中文 for one episode or every missing episode in the same show folder. The queue skips episodes you set aside. It stores work in `subtitles.sqlite3` and resumes after a restart. Cancel stops the listening at once and drops the translation when the model answers.

A finished episode has a **Redo** key, and a show with several has one for all of them. Redo only touches subtitles the panel wrote itself and refuses one you edited since. The old SRT stays in place until the new one is complete, and a copy of it goes to `.subtitles/backup`. If a redo fails or you cancel it, the old SRT is still there. Where both transcripts are kept and neither the video nor the way of listening has changed, a redo only translates again, and the key says **Translate again**.

Each show in the desk has a **Names** key. It lists the names found in that show's subtitles with their Chinese and the number of lines they are in. Press one to correct its Chinese, or add a pair of your own, such as a nickname or a title that Bangumi doesn't list. Your pairs win over Bangumi's, are kept in `.subtitles/words`, and count from the next time a subtitle is generated or redone. English subtitles use only the Japanese of a pair, to recognise the name.

How an episode is made:

1. Its sound is compared with up to three neighbouring episodes. What repeats for 40 seconds or more is an opening or ending and gets no subtitles.
2. Mel-Band RoFormer separates the voices from music and effects.
3. Whisper large-v3 writes down the dialogue. It is told the names in your word list, the schools and groups and the leads beforehand, as far as they fit, and listens again where there is a voice but it wrote nothing. Words with no voice under them are dropped.
4. Qwen3-ASR writes the dialogue down a second time on its own, and Qwen3-ForcedAligner finds when each word was said. Lines end at sentences and pauses, and none stays up over silence or a song.
5. Names are put right. Both transcripts are compared by sound with the names of the whole franchise on Bangumi and the pairs in your word list, so a name written with other characters that sound the same is found. Windows supplies the readings; without its Japanese support only names in kana are compared. Where the word may also be an ordinary one, it stays and the translator gets both possibilities. The names are kept in `.subtitles/names`. Who belongs to the show is asked again after a week, each name after a month.
6. Your Ollama model translates. It sees the lines around each batch, the second transcript wherever the two differ, and the official names. A line that leaves out a name spoken in it is asked for once more.

Both transcripts and the translation stay in `.subtitles/kept`, so a wrong line can be traced.

The queue gives way. It waits while a game runs, while another Python program or Blender works on the graphics card, and while there is too little free graphics memory. A program that stays open without working, such as an idle ComfyUI, stops counting after 10 minutes of low load and counts again as soon as it works. To see games and renders the panel needs `pip install psutil`; without it the queue stays put and the desk says so. It starts once the card has been free for 40 seconds, looks again before each model and each request, and the desk says what it is waiting for.

On Windows with an NVIDIA GPU, run `.\scripts\setup_subtitles.ps1` once. It installs the three speech models and the voice separator in `.subtitles`, about 17 GB with their two Python environments. Install FFmpeg and FFprobe on PATH or use the copies bundled with Jellyfin Server. Ollama must have a local chat model at `127.0.0.1:11434`. The panel uses `llm.model` unless you set `subtitle_model` to another installed model tag. `subtitle_model_gib` is the graphics memory that model needs (23 by default). Audio and dialogue stay on this PC.

The player can load `episode.en.srt` or `episode.zh-Hans.srt` next to the original video. The Jellyfin mirror links the SRT next to its copy of the episode. The torrent files stay untouched.
