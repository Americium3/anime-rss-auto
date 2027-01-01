"""The names in a show: whom Bangumi lists for it and its franchise, and where a recogniser heard one of them
and wrote other characters that sound the same.
"""
from __future__ import annotations

import contextlib
import itertools
import json
import os
from pathlib import Path
import re
import subprocess
import time
import unicodedata
import uuid

import subtitle_words

NAMES = Path(__file__).resolve().parent / ".subtitles" / "names"
VERSION = 2
# The relations Bangumi has between anime of one story. Left out: 角色出演 and 联动, which are guests from other shows,
# 不同世界观, and 其他, which is anything.
FOLLOW = {"前传", "续集", "主线故事", "番外篇", "总集篇", "全集", "衍生", "不同演绎", "相同世界观"}
SUBJECTS, PEOPLE = 25, 400
KINDS = {1:"person", 2:"thing", 3:"thing", 4:"group"}


# -- characters ---------------------------------------------------------------

def kana(text):
    """One spelling for both kana, so a name is found however the recogniser wrote it."""
    text = unicodedata.normalize("NFKC", text)
    return "".join(chr(ord(c)-0x60) if "ァ" <= c <= "ヶ" else c for c in text).casefold()


def sounds(text):
    """Whether this is a reading, kana and nothing else."""
    return bool(re.fullmatch("[ぁ-ゖー]+", kana(text)))


# Japanese and traditional characters that occur in names, each followed by its simplified form
_SIMPLE = (
    "亜亚悪恶圧压囲围為为栄荣営营衛卫駅驿円圆塩盐縁缘艶艳応应桜樱穏稳仮假価价絵绘壊坏懐怀拡扩覚觉楽乐関关歓欢観观巻卷漢汉気气"
    "帰归亀龟戯戏挙举郷乡響响暁晓勲勋薫薰恵惠渓溪経经蛍萤軽轻継继鶏鸡芸艺撃击県县剣剑険险圏圈検检権权顕显験验厳严広广効效黒黑"
    "済济斎斋雑杂賛赞糸丝歯齿児儿実实釈释収收従从渋涩獣兽縦纵処处緒绪諸诸焼烧証证奨奖乗乘浄净縄绳譲让図图粋粹酔醉穂穗髄髓瀬濑"
    "斉齐専专戦战銭钱荘庄捜搜挿插巣巢総总聡聪蔵藏続续対对帯带滝泷択择沢泽単单団团弾弹遅迟鋳铸庁厅徴征聴听鎮镇塚冢鉄铁転转伝传"
    "稲稻闘斗徳德読读悩恼脳脑覇霸拝拜廃废売卖発发髪发抜拔浜滨払拂仏佛併并辺边変变豊丰毎每満满黙默薬药訳译謡谣様样頼赖覧览竜龙"
    "龍龙両两猟猎緑绿塁垒霊灵齢龄錬炼労劳島岛鳥鸟鶴鹤鷹鹰鴨鸭鳩鸠鷲鹫鳴鸣鳳凤鵜鹈鷺鹭鮎鲇鯉鲤鯨鲸鮫鲛魚鱼鶯莺長长門门間间問问"
    "聞闻開开閣阁閃闪陽阳陸陆陰阴陣阵隊队階阶際际東东車车軍军輝辉輪轮軒轩連连進进遠远運运過过達达遙遥選选遊游違违紀纪紅红純纯"
    "紗纱紘纮細细紺绀組组結结絹绢綾绫緋绯綺绮綱纲維维網网綿绵線线縫缝織织繭茧絆绊紋纹紡纺級级納纳紙纸終终絢绚統统綴缀綜综緯纬"
    "練练縞缟纏缠詩诗誠诚語语説说課课調调論论諒谅謙谦護护讃赞記记訓训詠咏計计許许設设詞词試试話话諏诹諭谕識识議议訪访誕诞貝贝"
    "貞贞財财責责貨货賀贺貴贵賢贤資资賞赏質质購购贈赠貫贯費费買买貿贸銀银鈴铃鋼钢錦锦鍵键鎌镰鏡镜鐘钟針针釣钓鈍钝銃铳銅铜録录"
    "鍛锻鎖锁鉢钵銘铭鋭锐鋒锋頂顶順顺須须領领頭头類类顔颜願愿預预頌颂風风飛飞飯饭館馆飾饰養养馬马駒驹駆驱騎骑騒骚驚惊駿骏馳驰"
    "篤笃葉叶華华蘭兰蓮莲藍蓝薔蔷蒼苍萬万蘆芦菫堇葦苇藪薮蔦茑薩萨蘇苏見见親亲規规視视岡冈峯峰嵐岚嶺岭巌岩氷冰決决涙泪渕渊淵渊"
    "湧涌溝沟漁渔潔洁潤润澤泽濱滨瀧泷灘滩時时暦历曇昙暢畅曉晓橋桥楊杨極极構构樹树機机檜桧櫻樱櫛栉棟栋業业條条楓枫楡榆標标無无"
    "熱热燈灯煉炼燦灿爺爷獅狮現现環环瑤瑶瓊琼異异産产禰祢禎祯種种積积窪洼竪竖節节築筑筆笔範范義义習习聖圣聯联職职臨临興兴艦舰"
    "螢萤術术衆众裏里補补製制複复襲袭詳详鄭郑鄧邓魯鲁麗丽齋斋齊齐個个倉仓側侧偉伟傑杰備备傳传傷伤儀仪優优億亿凍冻凜凛劉刘劍剑"
    "創创動动務务勝胜勢势協协呂吕員员喬乔喚唤單单園园場场報报塗涂塵尘壇坛堅坚執执堯尧尭尧夢梦奪夺婦妇姫姬嬌娇孫孙宮宫審审寧宁"
    "寶宝尋寻導导爾尔層层師师帥帅帳帐庫库廣广彌弥張张強强後后從从愛爱憂忧慶庆慮虑憶忆懸悬揚扬揮挥損损擁拥敵敌數数敗败氣气軌轨"
    "軟软輔辅輸输轟轰適适遼辽還还邊边雙双雛雏離离難难雲云電电霧雾靈灵靜静韓韩鰐鳄鵬鹏鸞鸾鴻鸿鴎鸥鴉鸦蒔莳傘伞倫伦僕仆兎兔冨富"
    "剛刚則则噴喷寛宽戸户掃扫撫抚斬斩朧胧査查棗枣槍枪歳岁歴历殺杀沖冲測测渾浑漸渐濃浓烏乌焔焰煙烟獄狱瑩莹畫画當当發发皐皋監监"
    "盤盘砲炮碩硕礎础穣穰競竞筧笕箏筝簾帘籠笼羅罗脇胁舘馆荊荆誰谁請请諜谍跡迹躍跃軸轴載载遺遗鉱矿鈞钧鋸锯錫锡鎧铠鑑鉴閑闲闌阑"
    "隣邻隠隐韻韵颯飒騰腾髙高附附")
SIMPLE = dict(zip(_SIMPLE[::2], _SIMPLE[1::2]))


def simple(text):
    """A name in kanji as it is written in simplified characters. One without a certain form stays as it is."""
    text = re.sub(r"(.)々", r"\1\1", text)
    return "".join(SIMPLE.get(c, c) for c in text)


# -- one name -----------------------------------------------------------------

KANJI = "一-鿿㐀-䶿々〆ヶ"
# What schools and teams have around the name they go by: 県立 in front, 女子学園 or チーム behind. Japanese, its reading, Chinese.
_HEAD = re.compile("^(?:.{0,4}[都道府県县市区町村]|[国公私])立|^.{0,8}(?:けん|し|く|と|ちょう|そん|こく)りつ(?=.{3})")
_TAIL = re.compile(
    "(?:女子|男子|女)?(?:水産|工業|商業|農業|総合)?(?:大学)?(?:[付附]属)?(?:高等学校|高校|中学校?|小学校|学園|学院|大学|[・･])+$|"
    "(?:じょし|だんし|じょ)?(?:すいさん|こうぎょう|しょうぎょう|のうぎょう|そうごう)?(?:だいがく)?(?:ふぞく)?"
    "(?:こうとうがっこう|こうこう|ちゅうがっこう|しょうがっこう|がくえん|がくいん|だいがく)+$|"
    "(?:女子|男子)?(?:水产|工业|商业|农业|综合)?(?:大学)?(?:附属|付属)?(?:高等学校|高校|高中|中学|初中|小学|学园|学院|大学|[·・])+$|"
    "(?:チーム|ちーむ|战?队)$")


def _core(name):
    """The part of a school's or team's name in everyday use, or ""."""
    bare = _TAIL.sub("", _HEAD.sub("", name))
    return bare if bare != name and len(bare) > 1 else ""


def _fits(part, said):
    """Whether `said` can be how `part` is read, going by the kana in it."""
    return bool(re.fullmatch(re.sub(f"[{KANJI}]+", ".+", kana(part)), said))


def _halves(name, spaced, said, families):
    """Surname and given name as [written, read], or the one part there is when nothing tells them apart."""
    parts, heard = [p for p in re.split(r"[\s・=＝·]+", spaced) if p], said.split()
    if len(parts) == 1 and said and re.match(f"[{KANJI}]", name):
        known = max((f for f in families if name.startswith(f) and name != f), key=len, default="")
        front = re.match(f"[{KANJI}]+", name)[0]
        # two characters, or three where the third is one that surnames end in
        guess = 3 if name[3:] and name[2] in "原村田山川島崎本古井沢澤谷木口浦瀬橋塚寺" else 2
        n = len(known) or (len(front) if front != name else guess if len(name)+len(heard) > 4 else 0)
        if n:
            parts = [name[:n], name[n:]]
    if len(heard) != len(parts):
        whole, first = "".join(heard), families.get(parts[0], "")
        if len(parts) == 2 and not first and sounds(parts[1][0]):
            first = next((whole[:i] for i in range(len(whole)-1, 0, -1) if _fits(parts[1], whole[i:])), "")
        heard = [first, whole[len(first):]] if len(parts) == 2 and first and whole.startswith(first) else [""]*len(parts)
    return list(zip(parts, heard))


def _tight(name):
    """A name as it stands in a line: 見本 花子 without its space, John Doe with it."""
    return re.sub(r"\s", "", name) if re.search(f"[ぁ-ゖァ-ヺ{KANJI}]", name) else name


def _half_zh(parts, zh):
    """The Chinese name in the same parts, [] when that can't be told."""
    there = re.split(r"[\s·・•]+", zh.strip())
    if len(there) == len(parts):
        return there
    if len(parts) == 2 and re.fullmatch(f"[{KANJI}]+", parts[0]):
        n = len(parts[0])
        if len(zh) > n and (simple(zh[:n]) == simple(parts[0]) or len(zh) == n+len(parts[1])):
            return [zh[:n], zh[n:]]
    return []


def _entry(ja, zh="", en="", said="", halves=(), kind="person", **more):
    short, sound, zh_short = [], {}, {}
    if kind == "group":
        bare, there = _core(ja), _core(zh)
        # 聖 is often left off when people talk of the school
        for form in filter(None, (bare, bare[1:] if bare[:1] == "聖" and len(bare) > 3 else "")):
            short.append(form)
            sound[form] = kana(form) if sounds(form) else _core(said) if form == bare else ""
            zh_short[form] = there if form == bare else there.removeprefix("圣")
    elif kind == "thing":
        # a part number around a word: what people say is the word
        short = [w for w in re.findall("[ァ-ヺー]+", ja) if len(w) > 3 and w != ja]
        sound = {w:kana(w) for w in short}
    elif len(halves) == 2:
        short = [part for part, _ in halves]
        sound, zh_short = dict(halves), dict(zip(short, _half_zh(short, zh)))
    said = said.replace(" ", "")
    return dict(ja=ja, read=[said] if said else [], short=short, zh=zh, en=en, kind=kind, lead=False, own=False, user=False,
                zh_short={k:v for k, v in zh_short.items() if v}, sound={k:v for k, v in sound.items() if v}) | more


def _entries(person, kind, families, **more):
    """A character as Bangumi has it. One with a nickname, "nickname / real name", makes two."""
    def text(value):
        return unicodedata.normalize("NFKC", value).strip()
    known = {k:text(v) for k, v in person["known"].items()}
    called = text(person["zh"])
    spaced, said, west, roman = (known.get(k, "") for k in ("日文名", "纯假名", "英文名", "罗马字"))
    japanese = f"[ぁ-ゖァ-ヺ{KANJI}]"
    name = text(person["name"])
    if spaced and not re.search(japanese, name):
        name = spaced
    names = [n.strip() for n in name.split(" / ") if n.strip()]
    zhs, saids = ([t.strip() for t in whole.split("/")] if len(names) > 1 else [whole] for whole in (called, kana(said)))
    bare = [_tight(n) for n in names]
    whose = bare.index(re.sub(r"\s", "", spaced)) if re.sub(r"\s", "", spaced) in bare else len(bare)-1
    out = []
    for i, ja in enumerate(bare):
        read = kana(ja) if sounds(ja) else saids[i] if len(saids) == len(names) else saids[-1] if i == whose else ""
        if not read:
            read = next((kana(a) for a in person["also"] if sounds(a)), "")
        if not sounds(read.replace(" ", "")):
            read = ""
        halves = _halves(ja, spaced or names[i], read, families) if kind == "person" and i == whose else ()
        zh = zhs[i] if len(zhs) == len(names) else zhs[0] if i == len(names)-1 else ""
        en = (west or roman) if sounds(ja) or kind != "person" else roman or west
        out.append(_entry(ja, zh, en if i == len(names)-1 or west and sounds(ja) else "", read, halves, kind, **more))
    for nick in out[:-1]:       # the nickname may be the surname in other letters
        for form, heard in out[-1]["sound"].items():
            if not nick["zh"] and nick["read"] == [heard]:
                nick["zh"] = out[-1]["zh_short"].get(form, "")
    for n in out:
        if not n["zh"] and not re.search("[ぁ-ゖァ-ヺ]", n["ja"]):
            n["zh"] = simple(n["ja"])
    return out


# -- the whole cast -----------------------------------------------------------

def _read(file):
    try:
        data = json.loads(file.read_text("utf-8"))
        return data if data["version"] == VERSION else {}
    except (OSError, ValueError, TypeError, KeyError):      # a bare list is from before there was a version
        return {}


def _write(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    temp = file.with_name(f"{file.name}.{uuid.uuid4().hex}.tmp")
    try:
        temp.write_text(json.dumps(dict(data, version=VERSION), ensure_ascii=False), "utf-8")
        os.replace(temp, file)
    except OSError as ex:       # a full disk, or a scanner that has the old one open: the names are there all the same
        print(f"! names are not kept: {ex!r}", flush=True)
        with contextlib.suppress(OSError):
            temp.unlink(missing_ok=True)


def _walk(get, subject, found):
    """Who is in this subject, then in the ones it is related to, nearest first. {id: kind, lead, own}"""
    todo, seen = [subject], set()
    while todo and len(seen) < SUBJECTS and len(found) < PEOPLE:
        sid = todo.pop(0)
        if sid in seen:
            continue
        seen.add(sid)
        # a new season has nobody listed at first; the nearest one that has somebody stands in for it
        own = not found
        for c in get(f"subjects/{sid}/characters") or []:
            lead = own and c["relation"] == "主角"
            found.setdefault(c["id"], dict(kind=KINDS.get(c["type"], "thing"), lead=lead, own=own))
        todo += [r["id"] for r in get(f"subjects/{sid}/subjects") or [] if r["type"] == 2 and r["relation"] in FOLLOW]


def _listed(core, subject):
    """The franchise of a subject from Bangumi, kept on disk for a week, each character for a month."""
    file, shared = NAMES/f"{subject}.json", NAMES/"characters.json"
    kept, people = _read(file), _read(shared)
    if kept and time.time()-kept["at"] < 7*86400:
        return kept["names"]
    asked = 0
    def get(path):
        nonlocal asked
        time.sleep(max(0, asked+.1-time.time()))
        asked = time.time()
        try:
            return json.loads(core.http_get(core.BGM_API+"/v0/"+path))
        except Exception as ex:  # noqa: BLE001
            if getattr(ex, "code", None) == 404:        # the only one that is an answer: there is no such thing
                return None
            raise
    found, whole, fresh = {}, True, False
    try:
        try:
            _walk(get, subject, found)
        finally:        # when one show of many fails, the people of the others are still worth asking for
            for cid in [*found][:PEOPLE]:
                old = people.get(str(cid))
                if old and time.time()-old["at"] < 30*86400:
                    continue
                person = get(f"characters/{cid}")
                if person:
                    people[str(cid)], fresh = dict(_trim(person), at=time.time()), True
    except Exception as ex:  # noqa: BLE001 - half the names are better than none
        print(f"! names of {subject} are not complete: {ex!r}", flush=True)
        whole = False
    if fresh:
        _write(shared, people)
    if kept.get("names") and not (whole and found):
        return kept["names"]
    def build(families):
        out = []
        for cid, f in found.items():
            try:
                if str(cid) in people:
                    out += _entries(people[str(cid)], f["kind"], families, lead=f["lead"], own=f["own"])
            except Exception as ex:  # noqa: BLE001 - anybody can write anything there, and it is one name of many
                print(f"! character {cid} is left out: {ex!r}", flush=True)
        return out
    # a relative written without a space is told from one written with it
    names = build({n["short"][0]:n["sound"][n["short"][0]] for n in build({}) if n["kind"] == "person" and n["sound"]})
    names.sort(key=lambda n: (not n["lead"], not n["own"]))
    if whole:
        _write(file, dict(at=time.time(), names=names))
    return names


def _trim(person):
    """What is needed of a character as Bangumi answers it."""
    box = {b["key"]:b.get("value") for b in person.get("infobox") or []}
    def many(key):          # every field can be a text or a list of them
        value = box.get(key)
        if isinstance(value, str):
            value = [dict(v=value)]
        return [(a.get("k") or "", a["v"]) for a in value or [] if isinstance(a, dict) and a.get("v")]
    also = many("别名")
    return dict(name=person["name"], zh=next((v for _, v in many("简体中文名")), ""),
                known={k:v for k, v in reversed(also) if k}, also=[v for k, v in also if not k])


def with_words(names, words):
    """The word list of the show in front, and in the place of Bangumi's entry for the same name."""
    out = []
    for w in words:
        ja = _tight(w["ja"])
        old = next((n for n in names if n["ja"] == ja), None) or _entry(ja, kind="word", own=True)
        said = kana(w.get("read") or "").replace(" ", "")
        out.append(old | dict(zh=w["zh"], read=[said] if said else old["read"], user=True,
                              sound=old["sound"] if said in ("", *old["read"]) else {},
                              zh_short=dict(zip(old["short"], _half_zh(old["short"], w["zh"])))))
        names = [n | dict(zh_short=n["zh_short"] | {ja:w["zh"]}) if ja in n["short"] else n
                 for n in names if n["ja"] != ja]
    return out+names


def cast(core, subject, show=None):
    """People, schools, teams and machines of a show and its franchise and the user's words for it, best ranked first."""
    names = []
    try:
        if subject:
            names = _listed(core, int(subject))
    except Exception as ex:  # noqa: BLE001 - a subtitle with a name off is better than none
        print(f"! subtitles without Bangumi's names: {ex!r}", flush=True)
    return with_words(names, subtitle_words.entries(show) if show else [])


# -- how a line sounds --------------------------------------------------------

# Windows reads Japanese out of the box. Each word comes back with its reading, whether a phrase starts there, and what the
# dictionary takes it for. It doesn't say so, but what it lets follow does, for only what belongs to a word starts no
# phrase of its own: 氏 goes with a person's name, 氏 and たち with a surname, 的, する and the like with a common word, which
# a name can be as well. な and する both go with kana it has never seen, because that might be anything.
_READER = r"""
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$null = [Windows.Globalization.JapanesePhoneticAnalyzer, Windows.Globalization, ContentType=WindowsRuntime]
function Test-Joins($word, $ends) {
    foreach ($end in $ends) {
        $two = @([Windows.Globalization.JapanesePhoneticAnalyzer]::GetWords($word + $end, $false))
        if ($two.Count -eq 2 -and $two[0].DisplayText -ceq $word -and -not $two[1].IsPhraseStart) { return $true }
    }
    $false
}
$sorts = @{}
function Read-Words($text) {
    foreach ($w in [Windows.Globalization.JapanesePhoneticAnalyzer]::GetWords($text, $false)) {
        $d = $w.DisplayText
        if (-not $sorts.ContainsKey($d)) {
            $sorts[$d] = if (Test-Joins $d '氏') {
                if (Test-Joins $d '的', 'な', 'する', '性', '化', '用', '中') { 'word' }
                elseif (Test-Joins $d 'たち') { 'family' }
                else { 'person' }
            } elseif ($d -match '^[ぁ-ヺー]+$' -and (Test-Joins $d 'な') -and (Test-Joins $d 'する')) { 'unknown' } else { 'word' }
        }
        $d; $w.YomiText; [int]$w.IsPhraseStart; $sorts[$d]
    }
}
$all = New-Object Collections.ArrayList
foreach ($text in ([Console]::In.ReadToEnd() | ConvertFrom-Json)) { $null = $all.Add(@(Read-Words $text) -join "`t") }
ConvertTo-Json -Compress $all
"""
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _analyse(texts):
    """{text: [(written, reading, whether a phrase starts here, sort)]} from Windows, {} where it cannot do that."""
    parts = {t:[t[i:i+90] for i in range(0, len(t), 90)] for t in texts}
    asked = list(dict.fromkeys(p for ps in parts.values() for p in ps))
    try:
        run = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", _READER],
                             input=json.dumps(asked).encode(), capture_output=True, timeout=120, check=True, creationflags=FLAGS)
        told = dict(zip(asked, json.loads(run.stdout.decode("utf-8")), strict=True))
    except (OSError, ValueError, TypeError, subprocess.SubprocessError) as ex:
        print(f"! names without readings: {ex!r}", flush=True)
        return {}
    out = {}
    for text, ps in parts.items():
        cells = [c for p in ps for c in told[p].split("\t")]
        words = [(w, kana(r), s == "1", sort) for w, r, s, sort in zip(*[iter(cells)]*4)]
        if sum(len(w) for w, *_ in words) == len(text):     # or a reading could land on the wrong characters
            out[text] = words
    return out


_ROWS = {"":"あいうえお", "k":"かきくけこ", "g":"がぎぐげご", "s":"さしすせそ", "z":"ざじずぜぞ", "t":"たちつてと", "d":"だぢづでど",
         "n":"なにぬねの", "h":"はひふへほ", "b":"ばびぶべぼ", "p":"ぱぴぷぺぽ", "m":"まみむめも", "r":"らりるれろ", "w":"わゐ_ゑ_"}
_MORA = {c:(row, v) for row, cs in _ROWS.items() for c, v in zip(cs, "aiueo")} | {
    "し":("sh", "i"), "じ":("j", "i"), "ち":("ch", "i"), "ぢ":("j", "i"), "つ":("ts", "u"), "づ":("z", "u"), "ふ":("f", "u"),
    "や":("y", "a"), "ゆ":("y", "u"), "よ":("y", "o"), "を":("", "o"), "ゔ":("b", "u"), "ん":("N", ""), "っ":("Q", "")}
_SMALL = dict(zip("ぁぃぅぇぉゃゅょゎ", "aiueoauoa"))
# consonants one of which is easily heard as the other, and how far apart they count
_NEAR = {frozenset(p.split(" ")):far for far, pairs in {
    .3: "k g,s z,sh j,ch j,ts j,t d,ts z,h b,f b,b p,h p,f p,f h,s sh,ts s,ch ts,z j,ch sh",
    .5: "t ts,t ch,d j,d r,r n,m n,b m,y ,w ,h ,sh h,d z,g ,ky ch,gy j,hy sh"}.items() for p in pairs.split(",")}


def _morae(read):
    """A reading as [(consonant, vowel)]. What only draws the vowel before it out has "-" for a consonant."""
    out = []
    for c in read:
        row, v = out[-1] if out else ("", "")
        if c in _SMALL and out and _SMALL[c] == v and c not in "ゃゅょ":
            out.append(("-", v))
        elif c in _SMALL and out:
            out[-1] = (row+"y" if c in "ゃゅょ" and row not in ("sh", "ch", "j") else row, _SMALL[c])
        elif c == "ー" or c in "あいうえお" and v and (_MORA[c][1] == v or v+_MORA[c][1] in ("ou", "ei")):
            out.append(("-", v))
        elif c in _MORA:
            out.append(_MORA[c])
    return out


def _gone(mora):
    return .25 if mora[0] in "-Q" and mora[0] else .6 if mora[0] in ("", "N") else 1


def _swap(a, b):
    if a == b:
        return 0
    if {a[0], b[0]} & {"Q", "N"}:
        return 1
    (x, a), (y, b) = ((row.strip("-"), v) for row, v in (a, b))
    row = 0 if x == y else _NEAR.get(frozenset((x, y)), 1)
    vowel = 0 if a == b else .5 if {a, b} in ({"i", "e"}, {"u", "o"}, {"i", "u"}) else 1
    return row+vowel


def _apart(morae):
    """Each mora as the two it is when said slowly, ちょ as ち and よ, for the ones that can be."""
    return [[(row, "i"), ("", v)] if v != "i" and (row in ("sh", "ch", "j") or len(row) > 1 and row[-1] == "y") else None
            for row, v in morae]


def _far(a, b, most):
    """How much has to be misheard to make one reading of the other. Stops counting above `most`."""
    row = [0]
    for m in b:
        row.append(row[-1]+_gone(m))
    last, slow_a, slow_b = None, _apart(a), _apart(b)
    for i, x in enumerate(a):
        new = [row[0]+_gone(x)]
        for j, y in enumerate(b):
            far = min(row[j]+_swap(x, y), row[j+1]+_gone(x), new[j]+_gone(y))
            if slow_a[i] and j:
                far = min(far, row[j-1]+.2+sum(map(_swap, slow_a[i], b[j-1:j+1])))
            if slow_b[j] and i:
                far = min(far, last[j]+.2+sum(map(_swap, a[i-1:i+1], slow_b[j])))
            new.append(far)
        last, row = row, new
        if min(row) > most:
            return 99
    return row[-1]


# -- names in a line ----------------------------------------------------------

# What people are called by, right behind the name. It makes a name of a word that is none by itself.
_CALL = re.compile("ちゃん|さん|くん|君|さま|サマ|様|殿|どの|ドノ|氏|先輩|先生|教官|師範|監督|副?(?:隊長|会長|部長|社長|団長|艦長)")
# and these are called that way without being anybody's name
_NOBODY = re.compile("みな|みんな|おく|かみ|おう|ひめ|むすめ|きゃく|よめ|とう|かあ|にい|ねえ|あに|あね|おじ|おば|まご|おに|わか|こ|だれ|どちら")
_HIRA, _KATA = re.compile("[ぁ-ゖー]+"), re.compile("[ァ-ヺー]+")
_SPOKEN = re.compile(f"[ぁ-ゖァ-ヺー{KANJI}]+")
_NUMBER = re.compile("[〇一二三四五六七八九十百千万何0-9０-９]+")


def _limit(size):
    """How far a reading may be from a name's. Two or three morae have to be exact, or every other word is somebody."""
    return 0 if size < 4 else .6 if size == 4 else 1 if size == 5 else 1.25


def _key(morae):
    return tuple(("" if row == "-" else row, v) for row, v in morae)


def _solid(morae):
    """The morae without the long vowels and stops, which are misheard most."""
    return [m for m in morae if m[0] not in ("-", "Q")]


def _blurred(morae):
    """To see at a glance that two readings have nothing in common."""
    rows = dict(g="k", z="s", sh="s", j="s", ts="s", ch="s", d="t", b="h", p="h", f="h")
    return {(rows.get(r, r), v) for r, v in _solid(morae)}


def _forms(names, read):
    """Every way a name is written, best ranked first. `read` is how Windows reads the ones that came without."""
    out = []
    for n in names:
        sound = n.get("sound", {})
        for form in dict.fromkeys((n["ja"], *n["short"])):
            said = sound.get(form) or form == n["ja"] and n["read"] and n["read"][0] or \
                (kana(form) if sounds(form) else "" if n["kind"] == "thing" else read.get(form, ""))
            halves = [sound.get(s) for s in n["short"]] if "".join(n["short"]) == form else []
            morae = [m for part in (halves if halves and all(halves) else [said]) for m in _morae(part)]
            # リスさんチーム is known by its リス alone
            own = re.sub("(さん)?(ちーむ)?$", "", _core(said) or said) if n["kind"] == "group" else said
            out.append(dict(form=form, ja=n["ja"], morae=morae, size=len(_morae(own)), blurred=_blurred(morae),
                            surname=_key(_morae(halves[0])) if len(halves) == 2 and halves[0] else None,
                            rank=len(out), group=n["kind"] == "group", user=n["user"], term=n["kind"] == "word"))
    return out


def _pieces(text):
    """Where Windows can't help: runs of one script. Kana is heard as it stands and has to be exact, kanji stays unread."""
    parts = re.findall(f"{_CALL.pattern}|[{KANJI}]+|[ァ-ヺー]+|[ぁ-ゖー]+?(?={_CALL.pattern}|[^ぁ-ゖー]|$)|.", text, re.S)
    return [(p, kana(p), True, "piece" if sounds(p) else "unread") for p in parts]


def _common(words):
    """Whether these are dictionary words, each by itself and none a name. One character alone is too little to tell."""
    return all(sort == "word" and len(w) > 1 or _HIRA.fullmatch(w) for w, _, _, sort in words)


def _spans(words):
    """What could be one name, a word or words side by side: (start, end, words, sort). "strung" is for words that make no
    sense together, which is what a recogniser writes for a name it doesn't know."""
    at = [0]
    for w, *_ in words:
        at.append(at[-1]+len(w))
    for i, (_, _, begins, _) in enumerate(words):
        if i and (not begins or words[i-1][0] in ("お", "ご")):
            continue
        for j in range(i, min(len(words), i+6)):
            w, _, begins, sort = words[j]
            if sort == "unread" or not _SPOKEN.fullmatch(w):
                break
            if j > i and (sort == "piece" or not begins and _HIRA.fullmatch(w)):
                break
            part = words[i:j+1]
            if j > i:
                sort = "word" if _common(part) or any(_NUMBER.fullmatch(x) for x, *_ in part) else "strung"
            yield at[i], at[j+1], part, sort


def _meant(written, sort, called, morae, f, far):
    """Whether what is written is the name `f`, spelled otherwise: True, False when that needs more than how it sounds,
    None when it is something else."""
    size, katakana, hiragana = f["size"], _KATA.fullmatch(written), _HIRA.fullmatch(written)
    if sort in ("unknown", "strung"):
        whole = any(len(a) >= len(b)-(size > 4) for a, b in ((morae, f["morae"]), (_solid(morae), _solid(f["morae"]))))
        if sort == "strung":        # behind a common word in hiragana the rest is more likely a word as well
            most = 0 if re.match("[ぁ-ゖ]", written) else min(.5 if f["term"] else 1, _limit(size))
        elif katakana and whole and (size > 3 or f["user"]):
            most = _limit(size+1)+.25*(called and size > 4)
        else:
            most = _limit(size)
        if far <= most and (size > 3 or katakana or size > 2 and not re.search("[ぁ-ゖ]", written)) or called and far <= .25:
            return True
    elif sort == "family" and len(written) > 1 and not hiragana:
        # another surname that differs by a little more may still be this one, if the other transcript says so
        return True if not far or far <= .3 and size > 3 else False if size > 3 and far <= 1 else None
    elif sort != "word":
        return None if far else called
    elif far <= min(_limit(size), .75) and (called or not hiragana) and (size > 2 or katakana):
        return called and not far
    return None


def _written(form, text):
    """Where a name stands in a text letter by letter, and not as a piece of a longer word in the same script."""
    find = re.escape(form)
    if _KATA.fullmatch(form) and len(form) < 5:
        find = f"(?<![ァ-ヺー]){find}(?![ァ-ヺー])"
    elif len(form) == 1:
        find = f"(?<![{KANJI}]){find}(?={_CALL.pattern}|[^{KANJI}]|$)"
    return [m.span() for m in re.finditer(find, text)]


def _stands(f, word, begins, called):
    """`_meant` for a name that stands there as it should. `word` is the sort of what the dictionary has at that place."""
    form = f["form"]
    # a short word of the user's in hiragana has to be a word there too, or はな is in every はなして
    if f["user"] and (word or not _HIRA.fullmatch(form)) or _KATA.fullmatch(form) or called:
        return True
    if _HIRA.fullmatch(form):
        return begins and (f["size"] > 3 or word == "unknown")
    # a name that is a common word as well: only in full
    return len(form) > 1 and bool(word or f["group"]) and (word != "word" or form == f["ja"] and f["size"] > 5)


def _hits(text, readings, table):
    """The names in one text, none of them overlapping. `readings` are [(where it starts, words)]."""
    found, sorts = [], {}
    def add(f, start, end, far, sure, sort="", part=()):
        found.append(dict(f, start=start, end=end, far=far, sure=sure, sort=sort, part=part, written=text[start:end],
                          at=(start+end)/2/len(text)))
    for shift, words in readings:
        for start, end, part, sort in _spans(words):
            start, end = start+shift, end+shift
            sorts.setdefault((start, end), sort)
            heard = "".join(r for _, r, *_ in part)
            called = bool(_CALL.match(text, end)) and not _NOBODY.fullmatch(heard)
            morae = _morae(heard)
            near = ()
            if len(morae) > 1 and sort != "person":
                blurred = _blurred(morae)
                near = [f for f in table["long"]
                        if 2*len(blurred & f["blurred"]) >= len(f["blurred"]) and (f["user"] or len(morae) > 2)]
            calls = {*_CALL.findall(text[start:end])}
            for f in (*table["exact"].get(_key(morae), ()), *near):
                if calls-{*_CALL.findall(f["form"])}:
                    continue
                far = _far(morae, f["morae"], 1.5)
                # 白石青い is a 白石 and something blue, and not 白石葵
                if far and len(part) > 1 and part[-1][3] == "word" and \
                        _key(_morae("".join(r for _, r, *_ in part[:-1]))) == f["surname"]:
                    continue
                sure = _meant(text[start:end], sort, called, morae, f, far)
                # 隼行く is not 隼 with an い too many
                if sure is not None and f["form"] not in text[start:end]:
                    add(f, start, end, far, sure, sort, part)
    begun = {start for start, _ in sorts}
    blind = any(sort == "unread" for _, words in readings for *_, sort in words)
    for f in table["all"]:
        for start, end in _written(f["form"], text):
            # トワさん is no トワ when there is a トワサ
            if any(len(k) > end-start and kana(text[start:start+len(k)]) == k for k in table["kana"]):
                continue
            word = "place" if f["form"] in table["places"] else sorts.get((start, end), "unread" if blind else None)
            add(f, start, end, 0, _stands(f, word, start in begun, bool(_CALL.match(text, end))))
    found.sort(key=lambda h: (not h["sure"], 2*h["far"]-len(h["morae"]), h["written"] != h["form"], h["rank"]))
    out = []
    for h in found:
        if all(h["end"] <= o["start"] or h["start"] >= o["end"] for o in out):
            out.append(h)
    # of a family that shares a surname the best ranked is meant, however it is read with somebody else
    return [dict(h, ja=table["first"][h["form"]]) for h in sorted(out, key=lambda h: h["start"])]


def _listen(texts, names):
    """{text: the names in it}, and the forms of every name by how they sound."""
    if not names:
        return {t:[] for t in texts}, {}
    # kanji by themselves too: without the sentence a name that was made into two words is one again
    runs = {t:[(m.start(), re.sub(f"(?<=.)(?:{_CALL.pattern}).*", "", m[0])) for m in re.finditer(f"[{KANJI}]{{2,}}", t)]
            for t in texts}
    unread = [f for n in names for f in (n["ja"], *n["short"]) if not sounds(f) and _SPOKEN.fullmatch(f)]
    # a school goes by its town, and only what is a place can have 町 behind it
    towns = {f:f+"町" for n in names if n["kind"] == "group" for f in n["short"] if re.fullmatch(f"[{KANJI}]+", f)}
    read = _analyse([*texts, *(run for found in runs.values() for _, run in found), *unread, *towns.values()])
    # Bangumi also lists people by what they are, and the word for that is no name to look for
    forms = _forms(names, {f:"".join(r for _, r, *_ in read[f]) for f in unread if f in read
                           and not (_common(read[f]) and (len(read[f]) > 1 or not re.search("[ぁ-ゖ]", f)))})
    exact = {}
    for f in forms:
        if f["morae"]:
            exact.setdefault(_key(f["morae"]), []).append(f)
    table = dict(all=forms, long=[f for f in forms if f["size"] > 2], exact=exact,
                 first={f["form"]:f["ja"] for f in reversed(forms)},
                 kana={kana(f["form"]) for f in forms if sounds(f["form"])},
                 places={f for f, town in towns.items()
                         if town in read and (len(read[town]) == 1 or not read[town][-1][2])})
    out = {}
    for t in texts:
        words = read.get(t) or _pieces(t)
        ends = {*itertools.accumulate(len(w) for w, *_ in words)}
        # a word that goes on in kana behind the kanji would be read without its end
        cut = [(at, read[run][:None if at+len(run) in ends else -1]) for at, run in runs[t] if run in read]
        out[t] = _hits(t, [(0, words), *cut], table)
    return out, exact


def correct(lines, names):
    """The transcripts with their names put right: [{said, heard, fixed, maybe, names}] for each (said, heard).

    A name that is sure replaces what was written for it. One that could as well be another word stays as it was written
    and is only mentioned, unless the other transcript has the name there too or the spelling is known from these lines."""
    found, exact = _listen(list(dict.fromkeys(t for line in lines for t in line if t)), names)
    found[""] = []
    sure = [h for hits in found.values() for h in hits if h["sure"]]
    present = {h["ja"] for h in sure}
    # what somebody is called once is their name everywhere, unless it is a common word
    known = {(w, f["form"]) for h in sure for w, r, _, sort in h["part"]
             if len(w) > 1 and sort != "word" and not _HIRA.fullmatch(w)
             for f in exact.get(_key(_morae(r)), ()) if f["form"] == h["form"] or f["ja"] == h["ja"]}
    def stands(h, others):
        # or it is in katakana, as nobody writes a common word of that sound, and the person is there
        spelt = h["ja"] in present and not h["far"] and h["size"] > 2 and not h["group"] and _KATA.fullmatch(h["written"])
        return h["sure"] or spelt or (h["written"], h["form"]) in known or \
            any(o["sure"] and o["ja"] == h["ja"] and abs(o["at"]-h["at"]) < .3 for o in others)
    leads = {n["ja"] for n in names if n["lead"]}
    out = []
    for said, heard in lines:
        line = dict(said=said, heard=heard, fixed=[], maybe=[], names=[])
        for key, text, other in (("said", said, heard), ("heard", heard, said)):
            for h in reversed(found[text]):         # from the end, so that what is in front keeps its place
                put, wrong = [h["written"], h["form"]], h["written"] != h["form"]
                if stands(h, found[other]):
                    line["names"] += [h["ja"]]*(h["ja"] not in line["names"])
                    if wrong:
                        line[key] = line[key][:h["start"]]+h["form"]+line[key][h["end"]:]
                        line["fixed"] += [put]*(put not in line["fixed"])
                elif wrong and h["ja"] in present | leads and h["size"] > (4 if h["sort"] == "word" and h["far"] else 2):
                    line["maybe"] += [put]*(put not in line["maybe"])
        out.append(line)
    return out


# -- what the translator gets -------------------------------------------------

def _official(n, lang):
    return n["zh" if lang == "zh-Hans" else "en"]


def hint(names, most=110):
    """What the first recogniser is told beforehand: the names it may hear and how sentences are marked."""
    told = ""
    for n in sorted(names, key=lambda n: (not n["user"], n["kind"] != "group", not n["lead"])):
        if len(told)+len(n["ja"]) < most:
            told += n["ja"]+"、"
    return (told[:-1]+"。" if told else "")+"はい、そうですね。えっ、本当ですか？ 行きましょう！"


def about(names, lines, lang, most=40):
    """The names a stretch of dialogue needs: those in it, the leads, who are only ever "you", and the schools and teams.
    With everyone in it the model finds people who are not there."""
    text = "\n".join(t for line in lines for t in (line["said"], line["heard"]))
    sure = {ja for line in lines for ja in line["names"]}
    perhaps = {form for line in lines for _, form in line["maybe"]}
    surnames = {n["short"][0] for n in names
                if n["ja"] in sure and n["ja"] not in text and n["kind"] == "person" and n["short"]}
    def turn(n):
        if n["ja"] in sure:
            return 0
        if perhaps & {n["ja"], *n["short"]}:
            return 1
        if n["kind"] == "person" and surnames & {*n["short"][:1]} and n["short"][0] in text:
            return 2        # a surname may be anybody's of the family
        return 3 if n["lead"] else 4 if n["kind"] == "group" else 5
    out = {}
    for n in sorted(names, key=turn):
        if turn(n) < 5 and _official(n, lang) and len(out) < most:
            said = n["read"][0] if n["read"] and not sounds(n["ja"]) else ""
            out[n["ja"]+(f" ({said})" if said else "")] = _official(n, lang)
    return out


def lacks(shown, line, names, lang):
    """[(name, official name)] for what the line says and its translation leaves out. A part of the name will do."""
    out = []
    for n in names:
        official = _official(n, lang)
        # a machine is listed by its type, which nobody says in full
        if n["ja"] not in line["names"] or not official or n["kind"] == "thing" and not n["user"]:
            continue
        if lang == "zh-Hans":
            parts = official, *n["zh_short"].values(), *re.split("[·・ ]", official)
        else:
            usual = "girls|high|school|academy|college|university|team|the|of"
            parts = re.findall(rf"\b(?!(?:{usual})\b)[^\W\d_]{{2,}}", official, re.I)
        if not any(p and p.casefold() in shown.casefold() for p in parts or [official]):
            out.append((n["ja"], official))
    return out


def uses(names, rows):
    """{name: in how many lines}. Rows from before the names were kept with them are searched as they are, and so is every
    row for a word that only the user has, which may be newer than the row."""
    out, words = {}, [n for n in names if n["kind"] == "word"]
    for row in rows:
        text, held = f"{row['said']}\n{row.get('heard') or ''}", row.get("names")
        there = {n["ja"] for n in (names if held is None else words)
                 if any(f in text and _written(f, text) for f in (n["ja"], *n["short"]))}
        for ja in there | {*(held or ())}:
            out[ja] = out.get(ja, 0)+1
    return out
