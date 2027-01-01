"""From two hearings of an episode to subtitle lines: who said what, when, and where a line ends.

Plain lists and numbers, no model and no graphics card. Times are seconds. A unit is a word with its
punctuation, [start, end, text]; a span is (start, end).
"""
from difflib import SequenceMatcher
import re
import unicodedata

END = "。．！？!?…"
LONGEST = 7.0       # seconds one line may stay up
WIDE = 34           # and how much it may hold; letters of an alphabet count half

# What recognisers write over music, laughter and silence because their training videos end that way.
_PHANTOM = re.compile(
    r"(ご|御)?(視聴|清聴|覧)(いただき|頂き)?(、)?(まして)?(誠に)?ありがとう(ございま(した|す))?|"
    r"(チャンネル|ちゃんねる)登録.{0,20}|(次回|次の動画)(も)?お楽しみに|字幕.{0,12}|"
    r"thank(s| you)( so much)? for watching|(please )?subscribe.{0,30}|subtitles by.{0,40}|"
    r"(请不吝点赞|字幕|谢谢(大家)?(的)?(观看|收看)).{0,40}", re.I)


def plain(text):
    """Only what is spoken: letters and digits, without case, width or punctuation."""
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if unicodedata.category(c)[0] in "LN")


def width(text):
    return sum(1 if unicodedata.east_asian_width(c) in "WF" else .5 for c in text)


def squeeze(text):
    """A recogniser caught in a loop repeats itself to the end of the sound. Three times is enough.

    Except in numbers, where every repeat counts."""
    return re.sub(r"(.{1,12}?)\1{3,}", lambda m: m[0] if re.fullmatch(r"[\d〇,.，．]*[\d〇][\d〇,.，．]*", m[1]) else m[1]*3, text)


def phantom(text):
    return bool(_PHANTOM.fullmatch(text.strip(" 。.!！♪~〜")))


def alike(a, b):
    a, b = plain(a), plain(b)
    return SequenceMatcher(None, a, b, autojunk=False).ratio() if a and b else 0.0


# -- spans --------------------------------------------------------------------

def join(spans, gap=0.0):
    out = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1] + gap:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


def without(spans, holes):
    for x, y in holes:
        spans = [s for a, b in spans for s in ((a, min(b, x)), (max(a, y), b)) if s[1] > s[0]]
    return sorted(spans)


def overlap(a, b, spans):
    return sum(max(0.0, min(b, y) - max(a, x)) for x, y in spans)


def pieces(speech, longest=25.0, pause=2.0):
    """Speech packed into stretches of uncut sound, each starting and ending in a pause.

    Nothing is taken out of a stretch, so the time of a word is the time in the episode. A longer one is
    cut at its widest pause.
    """
    out = []
    def pack(group):
        if group[-1][1] - group[0][0] > longest and len(group) > 1:
            at = max(range(1, len(group)), key=lambda i: group[i][0] - group[i-1][1])
            pack(group[:at])
            pack(group[at:])
        else:
            out.append((group[0][0], group[-1][1]))
    group = []
    for s in join(speech):
        if group and s[0] - group[-1][1] > pause:
            pack(group)
            group = []
        group.append(s)
    if group:
        pack(group)
    return out


# -- words --------------------------------------------------------------------

def attach(text, items):
    """Timed words with the punctuation back that a forced aligner leaves out."""
    spoken = [i for i, c in enumerate(text) if c == "'" or unicodedata.category(c)[0] in "LN"]
    units, used = [], 0
    for start, end, word in items:
        if used < len(spoken):
            units.append([start, end, spoken[used]])
            used += len(word)
    edges = [0, *(u[2] for u in units[1:]), len(text)]
    return [[a, b, text[edges[i]:edges[i+1]]] for i, (a, b, _) in enumerate(units)]


def borrow(text, words):
    """Times for a text from another hearing of the same sound, for a language without an aligner."""
    mine = [(i, plain(c)) for i, c in enumerate(text) if plain(c)]
    theirs = [(w[0] + (w[1]-w[0])*k/len(p), w[0] + (w[1]-w[0])*(k+1)/len(p), c)
              for w in words for p in [plain(w[2])] for k, c in enumerate(p)]
    if not mine or not theirs:
        return []
    when = {}
    for a, b, n in SequenceMatcher(None, [c for _, c in mine], [c for *_, c in theirs], autojunk=False).get_matching_blocks():
        when.update({a+k: theirs[b+k] for k in range(n)})
    known = sorted(when)
    if not known:
        return []
    def at(i, side):
        if i in when:
            return when[i][side]
        left = max((k for k in known if k < i), default=None)
        right = min((k for k in known if k > i), default=None)
        if left is None:
            return when[right][0]
        if right is None:
            return when[left][1]
        return when[left][1] + (when[right][0]-when[left][1]) * (i-left-1+side)/(right-left-1)
    return attach(text, [[at(i, 0), at(i, 1), c] for i, (_, c) in enumerate(mine)])


def settle(units):
    """No word lasts for seconds. One that seems to was given the silence beside it."""
    out = []
    for i, (a, b, text) in enumerate(units):
        most = .5 + .22 * max(1, len(plain(text)))
        if b - a > most:
            after = units[i+1][0] - b if i+1 < len(units) else 9
            before = a - units[i-1][1] if i else 9
            a, b = (b - most, b) if after < before else (a, a + most)
        out.append([a, max(b, a + .02), text])
    return out


def runs(units, gap=.6):
    out = []
    for u in units:
        if out and u[0] - out[-1][-1][1] <= gap:
            out[-1].append(u)
        else:
            out.append([u])
    return out


def said(units):
    return "".join(u[2] for u in units).strip()


def merge(first, second, speech):
    """`first` with what only `second` caught put into its gaps.

    A stretch that only one of them heard is kept when there is a voice under it. A third entry in a word
    is the text, a fourth how sure the recogniser was (absent: it does not say).
    """
    taken = [(u[0]-.15, u[1]+.15) for u in first]
    found = [u for u in second if not overlap((u[0]+u[1])/2-.01, (u[0]+u[1])/2+.01, taken)]
    extra = []
    for run in runs(found):
        a, b, text = run[0][0], run[-1][1], said(run)
        near = plain(said([u for u in first if u[1] > a-3 and u[0] < b+3]))
        sure = [u[3] for u in run if len(u) > 3]
        if (len(plain(text)) >= 2 and not phantom(text) and plain(text) not in near
                and overlap(a, b, speech) >= .5*(b-a) and (not sure or sum(sure)/len(sure) >= .5)):
            extra.extend(run)
    lone = []
    for run in runs(first):
        a, b, text = run[0][0], run[-1][1], said(run)
        backed = overlap(a-.3, b+.3, [(u[0], u[1]) for u in second])
        if not backed and (phantom(text) or overlap(a, b, speech) < .5*(b-a)):
            continue
        lone.extend(run)
    return sorted(([u[0], u[1], u[2]] for u in lone + extra), key=lambda u: u[0])


# -- lines --------------------------------------------------------------------

def lines(units, longest=LONGEST, wide=WIDE):
    """Words grouped into lines that end where a sentence or a breath does."""
    groups, cur = [], []
    for u in units:
        if cur:
            gap = u[0] - cur[-1][1]
            done = said(cur)[-1:] in END
            if gap >= .7 or done and (gap >= .15 or cur[-1][1]-cur[0][0] >= 1):
                groups.append(cur)
                cur = []
        cur.append(u)
    if cur:
        groups.append(cur)

    def fits(g):
        return g[-1][1]-g[0][0] <= longest and width(said(g)) <= wide
    def split(g):
        if fits(g) or len(g) < 2:
            return [g]
        total = width(said(g))
        def score(i):
            left = width(said(g[:i]))
            mark = said(g[:i])[-1:]
            return (min(g[i][0]-g[i-1][1], 1) + (.5 if mark in END else .3 if mark in "、，," else 0)
                    - .8*abs(left/total - .5))
        at = max(range(1, len(g)), key=score)
        return split(g[:at]) + split(g[at:])
    groups = [part for g in groups for part in split(g)]

    # a scrap is no line of its own: it goes to the neighbour it was spoken with
    def scrap(g):
        return g[-1][1]-g[0][0] < .45 or len(plain(said(g))) < 2
    i = 0
    while i < len(groups):
        g = groups[i]
        near = [(groups[j][0][0]-groups[j-1][-1][1], j) for j in (i, i+1) if 0 < j < len(groups)]
        near = [(gap, j) for gap, j in near if gap < .4 and fits(groups[j-1]+groups[j])]
        if scrap(g) and near:
            j = min(near)[1]
            groups[j-1:j+1] = [groups[j-1]+groups[j]]
            i = max(0, j-1)
        else:
            i += 1
    return [[g[0][0], g[-1][1], squeeze(said(g))] for g in groups if plain(said(g))]


def timed(rows, end, songs=()):
    """When each line is on screen: with the first word, a little after the last, never into the next
    line or a song, and long enough to read where there is room."""
    out = []
    for i, (a, b, *rest) in enumerate(rows):
        room = min([end, *(s for s, _ in songs if s >= b-.5), *([rows[i+1][0]-.04] if i+1 < len(rows) else [])])
        start = max(out[-1][1] if out else 0, a-.05)
        stop = min(room, max(b+.25, start+.9))
        out.append([start, max(stop, start+.3), *rest])
    return out


def compose(first, second, speech, songs, end):
    """[start ms, end ms, text, what the other recogniser wrote or ""] for the whole episode.

    `first` has the wording that is kept, `second` fills its gaps and is the other opinion."""
    first, second = settle(first), [[*u, *v[3:]] for u, v in zip(settle([w[:3] for w in second]), second)]
    rows = []
    for a, b, text in lines(merge(first, second, speech)):
        other = said([u for u in second if a-.1 <= (u[0]+u[1])/2 <= b+.1])
        rows.append([a, b, text, "" if plain(other) == plain(text) else other])
    return [[round(a*1000), round(b*1000), text, other] for a, b, text, other in timed(rows, end, songs)]
