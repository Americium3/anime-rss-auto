# <img src="static/icon.svg" width="28" align="top" alt="logo"> anime-rss-auto

[English](README.md) | **简体中文**

面向 Windows 的全自动季度番剧流水线：

```
bangumi.tv（在看列表）
     │  每 5 分钟轮询
     ▼
mikanani.me（解析番剧 → 单一字幕组的 RSS feed）
     │
     ▼
qBittorrent（RSS 自动下载规则，套用你的命名约定）
     │  硬链接镜像
     ▼
Jellyfin（按季度自动建库、季节封面、倒序排列）
     │  webhook：看完一集
     ▼
停止该集做种 + 在 bangumi.tv 上标记该集看过
     ▲
     └─ 取消勾选「看过」则两者一并撤销
```

只要在 bangumi.tv 上把一部番标成**在看**，其余的一切（订阅、下载、
Jellyfin 建库、看过状态回写）全部自动完成。或者只标成**想看**：它会在
开播当天自动提升为在看（先行版会被过滤掉）。

## 功能一览

| 模块 | 作用 | 开关 |
|---|---|---|
| **sync / watch** | bgm 在看列表 → mikan feed + qB 规则（保存路径 `<库>\<YYYY.MM>\<番名>`、季度标签） | 核心 |
| **开播自动追（premiere watch）** | 想看列表里的番在开播当天自动提升为在看（以 bgm 第一集放送日和 AniList 放送日中较早的一个为门槛，因为 bgm 有时记的是电视台日期，比网络同步晚几天；可用 `premiere_times.json` 覆盖），并在面板弹开播横幅。先行版按名字（先行/予告）、大小（> 2 GB）、开播前发布日期三重剔除 | `premiere_watch_enabled` |
| **字幕组优先级** | 按你排好的优先级为每部番选一个字幕组；绝不重复下多个组 | `group_priority` |
| **番剧解析（show resolution）** | 用番的 `name_cn` / `name` 在 mikan 站内搜索定位其 feed，搜不到时再用 bgm 别名（别名 / 罗马字）：mikan 索引的是发布名/原名，所以显示中文名与之不同的番（如 `正后方的神威` vs. mikan 的 `从后面来的神威先生`）也能靠罗马字别名解析到。每个搜索词在原串搜不到时会自动去掉波浪号（～）重试：mikan 站内搜索对含 ～ 的查询一律返回空，否则「主标题 ～副标题～」式的番名会全军覆没。每个候选都以 mikan 页面的 bgm id 校验，名字再松也不会张冠李戴。连别名都对不上的顽固番可在 `mikan_overrides.json`（`bgm_id` → mikan `bangumiId`）里手动钉死，它被最优先查。**已开播**却仍解析不到的番会记进面板书墙上方的「待编目」登记簿：这是持续状态而非一次性事件，番一旦解析成功就自动从登记簿里划掉，不再静默失败 | `unresolved_scan_enabled` / `mikan_overrides.json` |
| **手动解析（manual resolve）**手动粘贴的种子无论文件名带什么标记，都不会被当作生肉或合集包清掉。 | 「待编目」登记簿的每一行自带一个粘贴框：把 mikan 链接丢进去就能手动钉死这部番，不用再编辑 `mikan_overrides.json`。贴**番组页**链接（或页面上带番组反查的**剧集页**链接）会写入 override 并走正常订阅管线（feed + 规则 + mikan 订阅，文件夹惯例完全一致）；剧集页链接还会**立即下载你贴的那个资源本体**（你挑的就是它，即使规则的组过滤词永远不会匹配到它）。**没有**番组反查的剧集页（一次性资源：冷番补完式的剧场版/特别篇，在 mikan 上不属于任何番组、RSS 永远匹配不到）或裸磁力链则作为一次性导入：磁力直接交给 qB、落进该番的库文件夹，同时在 `manual_imports.json` 记下 `infohash → bgm subject`，让 mark-watched / jfhook / autocomplete 把这个无规则的种子当成规则下载的一样认领（单本篇集的番不需要文件名里有集数，剧场版规格）。成功后想看自动升在看、那一行立即划掉。也可脚本化：`python anime_rss.py resolve --bgm-id N --url <链接>` | 常开 |
| **换源（replace source）** | 手动接入过的番，卡片上会留一个框，列出现在持有的版本，并带同样的 mikan 链接和磁力两个输入框。提交前会二次确认，新来源被接受之后才把旧版本连文件和镜像链接一起从 qB 删掉，所以贴错链接不会让这部番变成空的 | |
| **切换字幕组（group switch）** | 卡片上的字幕组下拉按该番自己的 mikan 页面给每个组命名，因为同一个 subgroup id 在不同番组页下可能是不同的组（#203 在这一页是桜都字幕组，在优先级表里却是 Skymoon）。切换会删掉旧组已下的文件、把规则指向新 feed，并把 `mustContain` 设成该组每集只发一次的那个简体中文标签（内封优先于内嵌），所以一集发三个版本的组也只会下一份 | |
| **关键词（keyword）** | 卡片上有一个关键词框，针对这部番当前跟的字幕组。只下载该组标题命中关键词的分集，而且优先级高于所有自动取舍：它替换规则的 `mustContain`（组过滤词、中文字幕白名单、每集一个标签），摘掉 `mustNotContain` 里会把它要的版本拒掉的项（关键词写 `ABEMA`，这部番就不再拦 ABEMA），同集多版本取舍时压过来源和语言排序，也不会被当成生肉删掉。语法照 qB：空格表示几个词都要有，`|` 表示任一，`*` `?` 是通配符，从标题里照抄的方括号会当成分隔符。输入时会预览该组 feed，逐条标出取不取，并说明覆盖几集、有几集会下两份。保存后立刻改写规则，并把之前下过又被删掉的命中分集补抓回来（qB 不会重读已标为已读的条目）；同一集的其他版本要等关键词那份下完才删。关键词按番、按组存在 `custom_keywords.json`：换到别的组时关键词留在原来的组上，换回来自动恢复。每轮同步都会把它写回规则，所以规则被重建或在别处改过也会回到关键词 | |
| **待接入的番（uncatalogued stock）** | 上面登记簿里的那一行是可以「知道了」关掉的，而它报告的状态并不会跟着消失，于是点掉警告，等于把唯一能修好这部番的控件也一起点没了：番仍然没有 feed，守护每轮仍在日志里报它，而面板上再也够不到它。mikan 上没有条目的番，站牌上会挂一个 `?`；线路上多一站**待接入**，**跨所有收藏类型**统一计数（剧场版通常躺在「想看」而不是「在看」，所以它是横切各列表的，而不是其中之一）；番自己的卡片上则给出两条并列的入口：**补 mikan 条目**（订阅整季，之后每集自动追更）或**直接贴磁力链接**（只把这一个资源收进库）。两者送往同一个接口、由后端识别贴进来的是什么，所以哪个框都不会因为贴错而拒收；它们分开摆是因为这是两个不同的决定，而剧场版（这里绝大多数都是剧场版，mikan 恰恰最不支持它们）几乎总是走后者。这些标记都无法被「知道了」掉：番解析成功它们才消失，在那之前一直在 | 常开 |
| **同组多版本取舍** | 有些组一集会并行放多个版本：按**来源**（Baha / CR / ABEMA / B-Global…）或按**字幕语言**（简日双语 / 繁日双语，也写作 JPSC / JPTC / CHS / CHT）。黑名单里的源（ABEMA、B-Global）写进每条规则的 `mustNotContain`，在 feed 层直接拒、永不下载；同一集若同时下到多个版本，下载后只保留最优先的一个、删掉其余（含文件）。取舍按维度字典序（先源、后语言、末修正版：Baha ＞ CR，简 ＞ 繁，原始版 ＞ V2/V3）。语言维度是**每档一组同义标记**，CJK（简/繁）和拉丁缩写（SC/TC/CHS/CHT/GB/BIG5，含 JPSC/JPTC 这种粘连写法）都能认，又不会误伤 disc/watch 之类词中段。修正版是最低优先级的 tiebreaker：同一集若既有原始版又补发了 `[V2]`/`04v2`，保留你已下好的原始版、删掉后来补发的修正版；孤零零的 V2（没有兄弟版本）绝不误删。无标签的种子不误伤，仅对分界季度之后的番生效。可单独跑 `python anime_rss.py dedup [--dry-run]` | `prefer_variant_enabled` / `source_blacklist` / `source_priority` / `lang_priority` |
| **防生肉误抓** | 兜底字幕组（不在 `group_priority`、无自定义过滤词）原本 `mustContain` 为空 = feed 里啥都收，会抓到 mikan 交叉发布的无中文字幕流媒体生肉（如带该番英文译名的 Netflix 双语版）。两道防线：这类组的新规则要求标题含中文字幕标记（`cjk_sub_required`，单个 `\|`-或串，feed 层拒生肉，`CR` 与 `Baha` 也在白名单内，因为 Crunchyroll 与巴哈姆特动画疯版都带官方中文字幕（CR 内封简繁、Baha 内嵌繁中）、标题只标平台不标语言，避免「只搬运这些平台」的番被整条误挡；无中文翻译的 ABEMA/B-Global 仍由 `source_blacklist` 排除），且任何下载到的、名字命中生肉平台标记（`hard_reject_tags`，如 `NF WEB-DL`）的种子无条件删除、不受「唯一版本」保护。白名单扩充后，存量兜底规则会在下一轮自动原地升级（按前缀识别旧版默认串，组自定义过滤词绝不误改）。两者都守季度分界红线；没有规则指向的文件夹，第二道不碰（看完一部番会删掉规则、留下文件，之前扣在那里的种子会放回去）；且订了 mikan 生肉桶的番整番豁免（`raw_subgroup_ids`，mikan 把所有无标记投稿归到同一个全站组 id 202，组名就叫「生肉/不明字幕」）：规则指到那里就是点名要生肉，硬套这两道防线等于每轮把点名要的那一集下下来再删掉，永远如此，而且只在日志里说一声 | `cjk_sub_required` / `hard_reject_tags` / `raw_subgroup_ids` |
| **拒绝合集包** | 追完的番的 feed 里冒出整季合集（如 LoliHouse 完结后补发的 `[01-12]`）会和已有单集完全重复。每轮 sync 把名字像合集包的种子（方括号里的集数区间，或带合集/Batch 字样）连文件一起删掉。旧番和你手动粘贴的包不动 | `reject_batch_packs` |
| **mikan 换条目（re-file）** | 解析时 mikan 上还没有该番条目的，会落到最松的一层按名字匹配：分割成两半的季度，匹到的就是**另外那一半**。据此建的规则反过来给这次猜测背书：解析快路径信任「有活规则用着这个 bangumiId」的任何映射，于是猜测永远熬过 TTL；等 mikan 后来给该番开了自己的条目，旧 feed 就在半季处静静断掉，什么错都不报。所以未经确认（`low`）的映射即便有规则撑着也照走 24 小时 TTL 重查；一旦查出换了条目，规则跟着搬：同文件夹、同字幕组、同 `previouslyMatchedEpisodes`（已下好的集绝不重下），只换 `bangumiId`，旧 feed 在无人引用后摘掉。被两个在看条目同时认领的 feed 一律不动，搬了就等于把另一半退订。已确认的映射（mikan 页面点名了 bgm 条目）不可能搬，且零网络开销 | 常开 |
| **ANi 宽限期保险丝** | 番剧首次出现在 mikan 时若最高优先组还没发布，先等 N 小时再锁定次优组（等待期漏掉的剧集会从 feed 补抓回来） | `ani_grace_hours` |
| **对账（reconcile）** | 番剧转为看过 → 删 qB 规则（保留文件）；转为抛弃 → 删规则，退订 mikan，连种子、本地文件和 Jellyfin 镜像链接一起删（`drop_deletes_files` 只管文件）；彻底移出收藏 → 退订 + 删文件。旧番分界线之前的番一律不动 | `purge_dropped_files` / `drop_deletes_files` |
| **mikan 登录检查** | 不管 cookie 是否有效（哪怕已经失效），mikan 对订阅和退订都回「成功」，所以这个回复说明不了什么。每轮单独检查一次登录。登录失效期间，订阅变更存进 `mikan_queue.json` 排队，面板挂一条「mikan 登录失效」横幅。横幅里列出从浏览器开发者工具复制 cookie 的步骤，还有一个粘贴框。贴进去的 cookie 先拿 mikan 验过才写进 config，失效的不会顶掉旧的。手动改 config 也行，watch 和面板不用重启就会重新读取。换上能用的 cookie 后，队列自动执行，横幅自动撤下。抛弃列表里的每部番都会扫一次，把它的 mikan 条目排进退订队列，旧番和登录失效期间删掉的番都包括在内。下载不受影响：qB 读的是公开 feed | `mikan_cookie` |
| **旧番分界线** | 早于分界季度的番永不触碰，不增、不删。跨季番（半年番/年番）只要还在播就继续自动管理，依据权威的放送日程判定（bgm 逐集 airdate：末集放送日 ≥ 今天即视为在播；AniList `status` 兜底）。播完后回退成手动老番，所以还在更新的 2-cour/年番不会因为开播季度落在分界线之前就被冻结，而很久前完结的长番也绝不会被重新触碰。个别番也可按 bgm id 手动钉为「当前」 | `skip_before_season` / `pin_current_bgm_ids` |
| **分割季断号接续** | 字幕组按整季连续编号，而 bgm 把这一季拆成两个条目、后半从第 1 集重新开始，于是 ANi 的 `第四季 - 13` 谁都对不上：前一个条目只到 11，后一个条目自己的编号管它叫 2、全系列 `sort` 管它叫 79。这一集既不会停做种也不会标看过，唯一的痕迹是一行跳过日志。当某个编号在 mikan 页面所指的条目的**两套编号里都找不到**时，改用「解析到同一个 mikan 条目的另一个 bgm 条目」重试，并减去前一个条目的本篇集数作为偏移。四个条件全部满足才动手：两个条目解析到同一 feed；该编号在前一个条目里**不**成立（两半是重叠的，都有第 5 集）；减去偏移后在后一个条目里成立且 ≥1；前一个条目的完结日期早于后一个条目的开播日期。最后一条同时定死了方向。而当 mikan 页面指的**就是后半**时，同一 feed 上根本没有别的条目可问（那个条目只解析到后半自己），偏移只能从另一侧来：bgm 自己的 `前传` 关系点名了前半，这一集于是属于**本条目自身**、编号减去前半的集数。mikan 把分割季拆成两个条目之后就是这个形态，也是「拆分之后才第一次解析」的番唯一的形态 | 常开 |
| **借用前作的 mikan 条目** | mikan 有时把续作挂在前作的条目下，解析只能靠名字匹配到那里，于是条目页写的是另一个 bgm subject。以前这里出过两个问题。为续作建的规则，种子会经条目页被认成前作的；前作早于分界季度时，每一集都按旧番跳过，Jellyfin 看完了、qB 照样做种、bgm 也不知道。另一个是还没有开播日期的想看续作，名字一匹配上就被提升为在看，因为前作的条目里本来就有片，新规则于是把前作整季重新下了一遍。现在每条规则建好时记下它是为哪部番建的；当前季度文件夹里的规则，如果条目页指向的是旧番，就改认流水线自己解析到同一条目上的那部当前番。借用条目上的集号先按接着前作往下数来读（第一赛段只有一集，续作第 1 集就写成 `[02]`），对不上再按续作自己的集号读。名字猜到别人条目上的番，在开播日期已过之前不会被提升、也不会订阅；建规则时先把 mikan 在开播日之前发布的条目在 qB 里全部标成已读，只下续作自己的集 | 始终开启 |
| **mark-watched** | 你在 qB 里暂停一个已完成的种子 → 该集在 bgm 上标看过（基于状态跳变，绝不批量误标） | `mark_watched_enabled` |
| **看完自动收（autocomplete）** | 一部在看番的**本篇全部集**都在 bgm 标了看过（你手动，或 mark-watched / jfhook 逐集自动标）→ 整部自动升为看过，随后由 reconcile 接手（删 qB 规则、保留 mikan 订阅 + 本地文件），并在面板弹「本季看完」横幅（带一键「去 bgm 评分·写评语」直达该番条目页的链接）。两道保险：读的是**逐集**收藏状态（不用不可靠的 `eps` 总数），且只有 finale 已开播（所有本篇 airdate ≤ 今天）才收，所以一部还在播、你恰好把已列出的集都看了的番绝不会被提前收掉。和其它写入 pass 一样遵守旧番分界线。可单独跑 `python anime_rss.py autocomplete [--dry-run]` | `autocomplete_watched_enabled` |
| **Jellyfin 镜像** | 把新剧集硬链接进 `<镜像>\<季度>\<番名>\Season 01\`（0 额外占空间，不碰做种）。外挂字幕（`.ass` / `.ssa` / `.srt` / `.vtt`，文件名以对应视频名开头）跟着剧集一起链过去。Jellyfin 认不出的字幕组语言标记在链接时改名：`sc` 在 Jellyfin 里是萨丁语，所以 `<视频>.sc.ass` 链成 `<视频>.简体中文.chi.ass`（`chs`/`gb` 同理，`tc`/`cht`/`big5` 为繁體中文，`jpsc`/`chs_jpn` 为简日双语）。同一字幕已用别的名字链过的，不再重复链。放在 `SPs`、`Specials`、`SP`、`Extras`、`Extra`、`Menu`、`Menus`、`PV`、`CM`、`NCOP`、`NCED`、`特典映像` 文件夹下的视频进 `Season 00`（不分大小写，DBD-Raws 的 `menu` 也算）。有几种文件名 Jellyfin 会编错集号：把 `HEVC-10bit` 里的 `10` 当成集号，把标题里自带的数字当成集号（`2nd Season - 40` 读成 2，`17-26 - 01` 读成 26），遇到 `第08話` 和 `01【完全无修版】` 则干脆读不出集号。这几种文件名的视频，会在链接旁边写一个 `<视频>.nfo`，把季号和文件名里解析出的集号钉死；Jellyfin 读 NFO 优先于读文件名，标题照样从在线元数据来。之前已经链过的剧集下一轮自动补上 NFO，已有的 NFO 不动。手工维护的 `Ancient` 由 `build_mirror.ps1` 建链接，watcher 从不在里面建链接，但已有的链接同样会补 NFO。其中如果某个季文件夹里有两个视频解析出同一个集号，说明混进了另一部番或一批特典，这个文件夹整个跳过，等手工整理好再说。视频已经不在的带标记 NFO 会被删掉 | `jellyfin_mirror_enabled` |
| **Jellyfin 自动建库** | 新增季度文件夹 → 自动建库、生成封面、倒序排列 | `jellyfin_autolib_enabled` |
| **Jellyfin 联动删除** | 源库删掉某季度 → 镜像 + Jellyfin 库一并删除；并按**单文件**：某集视频若源文件已不存在（如被同组多版本取舍删掉、或切换字幕组换掉），其镜像孤儿硬链接一并清除，Jellyfin 不再显示旧版本；放错季文件夹的链接（特典文件夹还不算特典时被链进 `Season 01` 的那些）也删掉，只留 `Season 00` 那份；镜像里的外挂字幕和镜像自己写的集号 NFO 随视频一起清（多重安全闸：源根缺失/为空即中止，某番源里 0 视频则整番跳过） | `jellyfin_mirror_delete_enabled` |
| **Jellyfin 空系列自愈** | 镜像重建竞态导致某系列在 Jellyfin 里变空壳、点播报「Unable to find a valid media source」。每轮 1 次调用查出「0 集但磁盘有视频」的系列并递归刷新修好（正常番零开销，带扫描进行中安全闸） | `jellyfin_heal_empty_enabled` |
| **Intro Skipper 触发** | 晚上 9 点入库的一集，按插件默认只能等下一次夜间批扫才有跳过按钮，所以硬链接进镜像的那一刻就顺手踢一脚 Intro Skipper 的检测任务。三点让它不至于变成 CPU 负担：先等镜像刚触发的那次库扫描回到 `Idle` 再动手（扫描还在跑时触发＝对着「还没收录这一集」的库做指纹，白跑几十分钟），任务已在运行时绝不重复触发，且两次触发间至少隔 `intro_skip_min_gap_minutes`。等待在独立线程里进行，本轮 sync 的后续步骤一步都不耽误。分析范围由 `analyze_skip_before_season` 划定：镜像里早于该季度的文件夹（以及 `Ancient` 这类非季度目录）会被写进插件自己的 `PathExclusions`。那是一份**黑名单**（按路径前缀匹配），所以将来新建的季度默认就在分析范围内，不需要任何维护。这份列表与「自动建季度库」在同一处维护（单一事实源），你自己在镜像之外添加的条目绝不会被动。可单独跑 `python anime_rss.py analyze [--dry-run]` | `intro_skip_analyze_enabled` / `analyze_skip_before_season` |
| **jfhook** | Jellyfin Webhook 插件 → 看完一集 → 停该集做种 + bgm 标看过。「看完」认两种事件：播完的 `PlaybackStop`，或 Jellyfin 自己发的 `UserDataSaved` / `PlaybackFinished` 且 `Played` 为真，因为两条里可能只到一条。同一部番文件夹里这一集的所有副本都会停（关键词版旁边的普通版、一个包里的 TV 版和无修版），不会留一个继续做种。播放的文件按完整文件名对应种子，文件夹种子里的文件也算，对不上才退到不比扩展名。监听回应时带 `Connection: close`，事件交给一个后台线程按到达顺序处理，Jellyfin 不会再往已关闭的连接里发。也能**反向撤销**：在 Jellyfin / Findroid 里取消勾选「看过」→ 恢复该集做种 + 把该集的 bgm 收藏状态改回未收藏（type 0），点错了再点一下就能复原，不用手动修两处。两个方向由同一个事件判定（`UserDataSaved` + `SaveReason=TogglePlayed`，看 `Played` 真假：**只认显式的 false**，因为 webhook 模板会把不适用的字段渲染成 `""`，「缺失」绝不能被当成「取消了」）；而没看完就停的 `PlaybackStop` 只是中途退出，永远不算撤销。撤销路径与正向走**同一个** `resolve_torrent_target` 收口，所以 `Ancient` 硬闸与 `skip_before_season` 旧番红线是继承来的、不是另写一套；两条腿彼此独立，qB 那步失败也不影响 bgm 那步。Jellyfin 仍记为已看时，撤销事件直接跳过：Findroid 回放离线状态时，会在真正的「看过」旁边发一条过时的「取消看过」。撤销是较温和的方向（恢复做种最多多传点上传流量，bgm 标记随时能再标回来），故默认不限速；但在 Jellyfin 里标记**整部剧集**会级联到每一集、一次推来几十条 webhook，需要时可用 `jfhook_reverse_rate_limit_per_min` 给撤销方向（且仅撤销方向）加每分钟上限。调试用 `python anime_rss.py jfhook --dry-run` | `jfhook_port` / `jfhook_reverse_enabled` / `jfhook_reverse_rate_limit_per_min` |
| **jf-played 对账** | Jellyfin 联动的「拉」那一半，也是漏掉的一集不再永久丢失的原因。jfhook 是 **at-most-once** 的：Jellyfin 只推一次、永不重放，所以任何一次 webhook 到达时钩子没能处理它（解析器有 bug、守护刚好在重启、插件没送到），那一集就丢了，而且没有任何东西可以重试。mark-watched 也救不了：它等的是「做种 → 暂停」的状态跳变，而失败的钩子恰恰连停种都没做，它等的那个跳变正是永远不会发生的那一个：整套设计的两条腿依赖的是同一次投递。本轮每次同步都扫一遍 Jellyfin 的 `Played` 标志，把 bgm 上没有记录的集补标上，并把失败的钩子留在做种的那个种子停掉。一份 item id 台账让稳态一轮只有 1 次 Jellyfin 调用、0 次 bgm 调用，而整个设计取决于哪些失败会被写进台账。已经定案的判定（Ancient、旧番、无规则、种子已删）记进台账、永不重来；而任何一个「日后修好就会变」的原因（bgm 没响应，或者一个这份代码目前还看不懂的集号）则刻意**不**写进去，好让对账在修复之后回来重试，而不是把 bug 当时给出的答案盖章为最终答案。已经记进台账的集每轮也会再看一眼：已看的集只要还有副本在做种就停掉（同样的红线，不写 bgm）。首轮只记录既有存量、不做标记。单独跑：`python anime_rss.py jf-played [--dry-run]` 整季包是一个种子装着多集，集号看播放的那个文件自己的名字（NCOP 之类的特典跳过）；包里每一集都在 Jellyfin 看过，才停它的做种。 | `jellyfin_played_reconcile_enabled` / `jellyfin_played_scan_limit` |
| **看完停做种** | 整部番标成看过以后，它还在做种（或者又开始做种）的种子一律停掉，不管那几集是多久以前看的。那时规则已经删了，所以保存文件夹属于哪部番记在 `rule_owners.json` 里 | `stop_finished_shows_enabled` |
| **事件账本** | 每一集入库都往只增不改的 `events.json` 追加一条（`seq` 单调递增、原子写、保留 `max(最新 500 条, 最近 30 天)`），新番订阅同理。经 `GET /api/events?after_seq=…&limit=…` 提供（按 seq 升序，带 `hasMore`），外部消息中心可用游标跟随、一条不漏，包括它自己离线那段时间（也可直接读文件）。账本条目写在该集硬链接进库那一刻，所以「入库」指的是真的能看了，而非仅仅加入队列；该轮为幂等操作，故每集只播报一次。首次运行会从镜像回填最近 48 小时，账本不会开局全空 | 常开 |
| **Web 控制面板** | 本地仪表盘 `http://127.0.0.1:8767`，整个页面是同一个地方：正午的海边小站，用 three.js 实时绘制的 3D 场景，水面、云、草、电线和樱花花瓣一直在动。**番剧**是立在站台上的玻璃海报箱，分三排，每页十六部；选中的那部立在左侧最大的一只，下面的站牌上写着番名、可看集数、下次放送，分集画成一条线路上的各站，下面挂三张车票：详情、Bangumi 页面、Mikan 页面。海报箱角标读的是 bgm 分集记录：粉色樱花是已下好没看的集数，蓝色圆牌是已播出但盘里没有的集数，`…` 是下载中，`?` 是 mikan 没有条目。站台上方的**站名牌**是当前列表（抛弃、搁置、看过、在看、想看、待接入），两端写着相邻的列表。右侧**灯柱**上是周几（按一下只看那天更新的番）、时刻表、搜索、排序、值班室、设置和公告。**粉色牌子**开始同步，同步期间列车会驶出站台。载入过程是一小段乘车：您坐在车厢里，海湾从窗外掠过，车站准备好后车门打开，走下车就是站台。车门上方的显示屏走的是真实进度，后端连不上时会直接写出来。<br><br>从站前转出或升起的看板：单部番的**详情**（`GET /api/progress` 给出的分集线路，含 bgm 放送日期、下载状态与看过标记，以及字幕组选择、关键词规则、下载情况、宽限倒计时、手动解析和两个外链）；**周时刻表**（按你的本地时区，可按时段和开播状态筛选，标出当前时刻）；**排序与季度**；**值班室**（本地与东京时钟、接下来 48 小时、每部番的进度且落后最多的排最前、待看片单、qBittorrent 与同步状态、按年份统计的看过数量）；**公告**（开播、没有 feed 的番、暂扣的抢先版、故障）；**设置**（语言、字号、声音、乘车动画、字幕组优先级、守护进程日志）。声音全部由页面按发声物体的模型实时算出，不含任何录音，第一次点击之后才会响，可选仅音效、音效加海浪与风声或关闭。<br><br>按键：←/→ 换列表，↑/↓ 翻页，1–9 直达，`/` 搜索，回车打开面前那部番，Esc 关闭。链接：`?card=<bgm id>`、`?tab=schedule`、`?panel=<board、find、sort、settings、desk 或 notices>`、`?lang=zh`、`?sort=score-desc`、`?size=l`。窗口窄于 760px、竖屏，或浏览器不支持 WebGL 2 时，同样的看板和列表会放在一张静态图前面（`?plain` 可强制）。每块面板都在各自的边界内渲染：抛异常的那块在自己卡上贴出故障条，其余照画 | `webui.py` |

每个模块都可在配置里独立开关，各取所需。

## 文件

- `anime_rss.py`：除面板外的全部功能；纯标准库，单文件。
  子命令：`list`、`plan`、`apply`、`prune`、`sync`、`watch`、`mark`、`autocomplete`、`resolve`、`dedup`、`premiere`、`analyze`、`auth`、`jfhook`、`jf-played`。
- `webui.py` + `static/index.html`：FastAPI 控制面板，`http://127.0.0.1:8767`。
  看板、列表和逻辑内联在 `index.html` 里；车站是 `static/station/` 下的一组 ES 模块。
  `webui.py` 对两者都用 `Cache-Control: no-cache`（要求重新校验，而不是让浏览器自己猜
  新鲜期），并把外壳里每一处 `/static/…` 文件引用改写成带该文件 mtime 的 URL。外壳还把
  构建戳写在 `<html data-build>` 上（取 `index.html` 与车站模块中最新的一个）；跨越一次
  改动仍开着的标签页会自己发现（`GET /api/version`）并提示重新载入。
  封面挂在 WebGL 场景里，而场景只能用本站自己的图片，所以 `GET /cover/<400|800>/<路径>`
  会从 bangumi 图床取一次并把最近 1500 张留在 `cover_cache/`；它只认这一个图床和封面路径。
- `static/station/`：`main.js` 组装场景，`frame.js` 是主循环。
  - 工具：`kit.js`（画质档位、表面、共用材质）、`light.js`（太阳、阴影、天空）、`bounce.js`
    （物体之间互相反射的光，从预先算好的网格里查）、`air.js`（远近共用的同一层空气）、`lens.js`
    （从场景到屏幕的后期）、`rig.js`（用很少的绘制次数画很多会动的东西）、`wind.js`（风）。
  - 流畅度：`boot.js` 逐个载入模块；`prep.js` 在进站动画旁边把一切切成几毫秒的小块准备好；
    `seen.js` 找出从观者的位置永远看不见的东西并略去；`pace.js` 决定多久画一帧。
    `?all` 关闭 `seen.js`，`window.__prep` 列出准备了什么、各用了多久。
  - 景物：`quay.js`（站台）、`line.js`（堤道与铁轨）、`stop.js`（候车亭、电线杆、栏杆）、
    `train.js` 与 `coach.js`（列车）、`nature.js`（树的位置）、`trees.js`、`bough.js`、`petals.js`、`land.js`、
    `meadow.js`、`water.js`、`far.js`（远山与云）、`case.js`（海报箱）、`enamel.js` 与
    `signs.js`（所有写着字的东西）、`type.js`（排字）。
  - 操作：`touch.js`（指针）、`walk.js`（竖屏手机）、`arrive.js`、`ride.js` 与 `carriage.js`
    （进站过程，车厢在单独的 worker 里运行）。
  - 声音：`voices.js` 算出每一个声音，`sound.js` 播放。
  - `vendor/three.js` 是打包好的 three.js（MIT）。`art/` 是用车站自己的模型渲染出来的图：
    车厢、看板零件、静态画面。`tex/` 是表面贴图，来源见其中的 README。`far/` 是预先算好的：
    对岸的树林（`scripts/art/far.py`，Blender）、云（`clouds.cpp`），由 `far_tiles.py` 切块；
    还有反射光（`bounce.cpp`，三角形由 `bounce_export.js` 从运行中的页面读出）。
- `static/_probe.html`、`static/_states.html`：验证台（见下）。放在 `static/` 下是因为
  断言必须与面板同源运行。
- `scripts/`：`probe.ps1`（断言）、`shot.ps1`（截图）、`states.ps1`（把悬停/聚焦态强制
  画出来再截图）、`bench_server.py` 与 `_bench.ps1`（公共底座）。截图落在 `scripts/shots/`，
  该目录已 gitignore。
- `static/fonts/`：标题用马善政楷书，小字用霞鹜文楷，均为 SIL OFL，已裁剪到所需字符，授权见该目录下的
  `LICENSE.txt`。标题里只要有一个字毛笔体没有，整个标题就改用文楷。
- `static/brand/`：本应用的标识，涵盖各处会索取的所有格式。由脚本生成、绝不手改：五个本地服务的标识由同一个脚本绘制，该脚本放在 Atrium 仓库的 `icons/gen.py`。
- `run_watch*.bat/vbs`、`run_webui*.bat/vbs`：隐藏窗口自启动脚本
  （把指向 `.vbs` 的快捷方式放进 `shell:startup` 即可开机自启）。
- `mikan_overrides.example.json`：可选的 `bgm_id → mikan bangumiId` 映射，解析器
  最优先查它。面板的手动解析粘贴框会自动写这个文件；只有脚本化/离线场景才需要手动
  编辑（id 见 `mikanani.me/Home/Bangumi/<id>`）。
- `manual_imports.json`：一次性导入台账（自动生成、已 gitignore）：面板手动导入的
  种子没有 qB 规则可反查，靠这本 `infohash → bgm subject` 台账让 mark-watched /
  jfhook 仍能认领它们。
- `events.json`：自动化事件账本（自动生成、已 gitignore）。只增不改，删掉是丢历史
  而非重建；消费者会发现 `seq` 重新计数并据剩余内容重新同步。
- 运行时缓存（自动生成、已 gitignore、可随时删除，下轮自动重建）：
  `mikan_resolve_cache.json`（bgm_id → mikan 解析结果）、`episode_span_cache.json`
  （逐集放送日程，与面板共用）、`subject_season_cache.json`（不变的开播季度）、
  `cover_cache/`（面板用的封面图）、`qb_last.json`（qBittorrent 上一次的
  回答；它连不上时面板照常打开并沿用这份数据，只用于显示，改规则和动文件的操作从不读它）、`heal_pending.json`（Jellyfin 空系列扫描的触发旗标）、`intro_skip_state.json`
  （上次触发 Intro Skipper 分析的时间，丢了最多多触发一次，无其它影响）。

## 验证面板

三个可复用脚本，全部由 `index.html` 内置的假数据集驱动，**不碰正在运行的面板**：

```powershell
pwsh scripts\probe.ps1                      # 断言：中英各一轮，外加一轮故障注入
pwsh scripts\probe.ps1 -Lang zh             # 只跑一种语言
pwsh scripts\shot.ps1                       # 车站截图
pwsh scripts\shot.ps1 -Panel board -Width 1400
pwsh scripts\states.ps1                     # 把悬停/聚焦态画出来再截图
pwsh scripts\states.ps1 -Scene gauge        # list | gauge | long | timetable | picker | sort | desk | notices | settings | find | all
```

`probe.ps1` 用一个临时端口提供 `static/`，在无头 Chrome 里打开 `_probe.html`，再把探针页
写出的断言读回来。探针在同源 iframe 里用**真实的**指针与键盘事件驱动面板，检查状态确实变了：
鼠标落在哪一集、列车就开到哪一集，排序键第三次按下必须回到默认顺序，指向某番的一处、其余各处
必须一起点亮，全程控制台保持沉默。**它绝不会打开正在跑的面板。** iframe 是带 `?fixture` 载入的，
该开关把 `fetch` 换成内置数据集，并对一切非 GET 请求**直接拒绝**，这里每一个写接口都会造成
不可逆后果（删掉某番的文件、结束宽限期、写 bangumi 收藏），所以验证跑批必须做到「即使误点也够不着」。

最后一轮带 `?fault=upcoming` 运行，故意让其中一块面板抛异常，并断言它在自己那张卡上贴出了故障条、
且它后面的每一块面板照画不误。

`states.ps1` 存在的理由是：普通截图根本拍不出悬停效果：指针不在任何东西上，所有 `:hover` 规则
都是空的。它对脚本驱动的状态派发真实事件，对纯 CSS 的状态则把页面自己的 `:hover` / `:focus`
规则改写到属性上，所以以后新增的悬停规则无需任何人去维护清单就自动被覆盖。

断言和状态截图都用 `?plain` 打开面板，不带 3D 场景。场景里的站牌只画 `signs()` 返回的内容，
探针会检查这份内容。`shot.ps1` 拍的是场景本身，固定在同一时刻（`?t=14`）。

## 性能

稳态下一轮 5 分钟同步在一秒以内完成（参考环境 ~108s → ~0.8s）。所有联网 pass 共用一个
每轮上下文，每部番最多解析/取日程/查收藏一次；mikan 解析结果跨轮持久化，已建 qB 规则的番
零 mikan 调用（mikan_id 直接从规则 feed 的 `bangumiId` 读出）。短时负缓存避免每轮重搜
mikan 永不收录的剧场版/特别篇。Jellyfin 空系列 `/Items` 扫描与库文件夹检查改为「仅镜像有变动
或每 N 轮」触发，不再每轮跑。可调项：`resolve_ttl_seconds`（默认 24h，已解析身份的刷新周期；
有规则的番永不重取）、`resolve_negative_ttl_seconds`（默认 30 分钟，未收录的番多久后重搜；设 `0`
关闭负缓存改为每轮实时重搜）、`heal_backstop_passes`（默认 12，Jellyfin 扫描的安静轮兜底周期）。
处于 ANi 宽限期或有手动 override 的番每轮都会强制刷新字幕组名册，故迟到的高优先组绝不会漏掉。

## 部署

1. 环境要求：Windows、Python 3.11+、开启 Web UI 的 qBittorrent（localhost、
   免密），以及可选的 Jellyfin + Webhook 插件。
   面板需要 `pip install fastapi uvicorn`。
2. 复制 `config.example.json` → `config.local.json`，填入你的值
   （bgm 用户 id、mikan cookie、Jellyfin API key、各路径）。
3. 单次运行：`set PYTHONUTF8=1 && python anime_rss.py sync`
   守护进程：`python anime_rss.py watch`（每 5 分钟同步 + jfhook 监听）。
4. 面板：`python webui.py` → 浏览器打开 http://127.0.0.1:8767。

`jellyfin_url` 默认 `http://127.0.0.1:8096`，这个字面地址是有讲究的：Windows 上
`localhost` 会先解析成 `::1`，而只监听 IPv4 的 Jellyfin 会让这条连接一直挂到超时才
回退，**每一次**调用都要白等约 2 秒（实测 2.05s 对 0.016s）。如果你的配置里还写着
`localhost`，那这笔开销就是 Jellyfin 各轮次耗时的绝大部分。

bgm token：用 365 天个人令牌（`bgm_access_token`），或用可自动续期的 OAuth：
在 https://bgm.tv/dev/app 建应用，填 `bgm_client_id`/`bgm_client_secret`，
执行一次 `python anime_rss.py auth`。

## 本工具自动套用的约定

- qB 保存路径 `<bangumi_library>\<YYYY.MM>\<英文番名>`，标签 `<YYYY.MM>`。
- RSS feed 挂在 `<YYYY.MM>` 文件夹下，订阅前会先显式建好该文件夹，
  因为 qBittorrent 5.x 的 `addFeed` 不会自动创建父文件夹（季度文件夹不存在会 409，
  留下一条没有 feed 的空转规则）。
- 每部番只用一个字幕组：mikan 的 RSS 地址本身就是按组区分的。
- 季度：01 / 04 / 07 / 10；季度字符串按字典序比较（`2026.04 < 2026.07`）。
- 开播日落在下一季首日之前 `cour_rollover_days` 天（默认 14）以内的番，算作
  **下一季**，而不是其日历季度：9 月下旬开播的是提前开播的十月番，除首集外
  整段放送都在秋季。设为 0 则退回纯日历季度。规则由 `python test_season.py` 覆盖。
  下面的 `skip_before_season` 红线**刻意不吃这条滚动规则**：它比较的是纯日历季度，
  因此「哪些旧番只读」绝不会因为展示口径变化而改变。
- 破坏性操作（删文件/删规则）只对 `skip_before_season` 及之后的番生效；
  更早的番对本工具严格只读。两类例外仍算「当前」：bgm id 列入
  `pin_current_bgm_ids`（手动逐番开启），以及仍在放送的跨季番（半年番/年番，
  按 bgm 逐集日程，末集放送日 ≥ 今天）。已经播完的长番重新变回只读。
- 上述判断全部来自 bgm 的回答，因此工具严格区分「bgm 回答了，答案是没有」与
  「bgm 根本没回答」：404 是回答，可以缓存；5xx、超时、限流不是，一律不写进任何
  缓存。拿不到回答时该番本轮直接跳过、下轮重试；bgm 连不上不构成关于这部番的证据。

## 安全说明

- `config.local.json` 存放全部密钥，已 gitignore；代码里不硬编码任何敏感信息。
- 任何缓存都不得把失败的查询记成事实。`subject_season_cache.json` 尤其如此：
  它没有过期机制（开播季度本身不变），而季度被误记为未知会被读成「当前番」，
  正是这一步让本该只读的旧番变成可拆除对象。模拟 bgm 故障的行为由
  `python test_bgm_outage.py` 覆盖。
- Jellyfin 联动删除在源库缺失或为空时拒绝执行（防盘未挂载），删除数量异常时中止。
- Web 面板默认只绑 127.0.0.1；只有在可信局域网内才建议设 `webui_host: "0.0.0.0"`
  （面板本身没有鉴权）。
## 集数映射

在「设置」里点「新建映射」，粘贴蜜柑作品链接或 Bangumi 条目链接。手动匹配时，每行一个链接，按播放顺序排列，至少一侧只填一个条目。保存前核对字幕组、起始集和集数。单独放行的来源只在这张图的对应订阅源生效。

点圆灯直接改 Bangumi 收藏。熄灯会把这一幕改为搁置，保留已有文件。点翻牌只查看对应集数。建议先保存映射再点在看，避免普通规则提前下载整个订阅源。若已有规则，替换前会请你确认。

后台定期读取映射的订阅源，逐集交给 qBittorrent。同一个蜜柑条目共用一个目录。在编辑页暂停映射后，普通规则也不会接管它。备份配置时记得带上本机的 episode_maps.sqlite3。

## 本机字幕

按车站右侧柱子上的「字幕」牌，或者番剧卡片上的「字幕」键（直接打开这部番），也可以走「设置 → 字幕」，或[直接打开队列](http://127.0.0.1:8767/?subtitles)。柱子上的牌子一直都在，数字是待处理和正在生成的集数。控制台每分钟检查一次 qBittorrent 已完成的下载，只自动推荐缺字幕的 ABEMA 片源。其他来源可以用「手动选番」检查，选中后不会自动生成，也不影响以后的推荐。首次检查覆盖近两天的下载和已设映射的作品。已有字幕轨或同名外挂的集数会自动跳过。压在画面上的字幕检测不到，生成前先看一眼。

选 English 或简体中文，可以只生成一集，也可以一次补齐同一作品目录里缺字幕的集数。手动跳过的集数不参加批量生成。进度存在 `subtitles.sqlite3`，重启后接着跑。点取消后，当前识别或翻译结束时会丢弃结果。

在配有 NVIDIA 显卡的 Windows 电脑上运行一次 `.\scripts\setup_subtitles.ps1`，把 faster-whisper 和 large-v3 模型装进 `.subtitles`。FFmpeg 和 FFprobe 可用 Jellyfin Server 自带的版本，也可以放在 PATH 里。本机 Ollama 监听 `127.0.0.1:11434`，默认用 `llm.model`。要换模型，把 `subtitle_model` 设为本机已安装的完整模型名。音频和对白都留在本机。

字幕和原片放在一起，例如 `第1集.en.srt` 或 `第1集.zh-Hans.srt`。Jellyfin 镜像会把字幕硬链接到对应视频旁边，原片照常做种。
