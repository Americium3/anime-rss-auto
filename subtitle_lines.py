"""From two hearings of an episode to subtitle lines: who said what, when, and where a line ends.

Plain lists and numbers, no model and no graphics card. Times are seconds. A unit is a word with its
punctuation, [start, end, text]; a span is (start, end).
"""
import re
import unicodedata

END = "。．！？!?….♪"
PAUSE = END+"、，,；;：:"
# What no Japanese sentence begins with. A breath in front of one of these is a breath inside a sentence.
LATER = re.compile("[はがをにのともたてだへねよわな]|です|でし|ます|まし|ませ|せん?|せる|れる|られ?|から|まで|って|こと|"
                   "ちゃん|さん|くん|君|様|殿|先輩|たち|達|者|語|的|人")
LONGEST = 7.0       # seconds one line may stay up
WIDE = 34           # and how much it may hold; letters of an alphabet count half
# Raise it by hand when listening changes so that transcripts come out differently. Redo then listens again.
LISTEN = 1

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


def widen(parts, end, most=.4):
    """Room before and after each part, as the first syllable is often too soft to count as speech."""
    out = []
    for i, (a, b) in enumerate(parts):
        before = parts[i-1][1] if i else 0
        after = parts[i+1][0] if i+1 < len(parts) else end
        out.append((a - min(most, max(0, a-before)/2), b + min(most, max(0, after-b)/2)))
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


def trust(aligned, own, limit=1.2):
    """Aligned words, with the recogniser's own times where the aligner lost its way.

    Over noise it gives a whole sentence one and the same moment, or puts a word seconds away. Both lists are
    the same text."""
    edge = []       # when each letter starts by the recogniser's own account, and where the last one ends
    for a, b, text, *_ in own:
        n = len(plain(text))
        edge += [(a+(b-a)*k/n, a+(b-a)*(k+1)/n) for k in range(n)]
    sizes = [len(plain(u[2])) for u in aligned]
    if not edge or sum(sizes) != len(edge):
        return aligned
    out, at, i = [], 0, 0
    bad = [False]*len(aligned)
    while i < len(aligned):     # a run of words without any length
        j, letters = i, sizes[i]
        while j+1 < len(aligned) and aligned[j+1][0]-aligned[i][0] < .03*letters:
            j += 1
            letters += sizes[j]
        if letters >= 6 and aligned[j][1]-aligned[i][0] < .04*letters:
            bad[i:j+1] = [True]*(j+1-i)
        i = j+1
    for i, (a, b, text) in enumerate(aligned):
        if sizes[i]:
            x, y = edge[at][0], edge[at+sizes[i]-1][1]
            if bad[i] or abs(a-x) > limit:
                a, b = x, y
        at += sizes[i]
        a = max(a, out[-1][0]) if out else a
        out.append([a, max(a, b), text])
    for u, v in zip(out, out[1:]):
        u[1] = min(u[1], max(v[0], u[0]))
    return out


def settle(units):
    """No word lasts for seconds. One that seems to was given the silence beside it."""
    out = []
    for i, (a, b, text, *sure) in enumerate(units):
        most = .5 + .22 * max(1, len(plain(text)))
        if b - a > most:
            after = units[i+1][0] - b if i+1 < len(units) else 9
            before = a - units[i-1][1] if i else 9
            a, b = (b - most, b) if after < before else (a, a + most)
        out.append([a, max(b, a + .02), text, *sure])
    return out


def fill(words, more):
    """`words` and those of `more` that lie between them."""
    taken = [(w[0]-.1, w[1]+.1) for w in words]
    more = [w for w in more if not overlap((w[0]+w[1])/2-.01, (w[0]+w[1])/2+.01, taken)]
    # by the start alone: words an aligner gives one and the same moment are in order already
    return sorted([*words, *more], key=lambda w: w[0])


def punctuate(units, marked):
    """Full stops and question marks from the recogniser that writes them, for the one that often does not."""
    ends = [(u[1], plain(u[2])[-1:], m[0]) for u in marked for m in [re.search(r"[。！？.!?]", u[2])] if m]
    out = []
    for u in units:
        mine = plain(u[2])[-1:]
        mark = next((m for t, last, m in ends if abs(t-u[1]) < .4 and last == mine), "") if mine else ""
        out.append([u[0], u[1], u[2]+mark if mark and u[2].rstrip()[-1:] == mine else u[2], *u[3:]])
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


def heard(words, speech):
    """`words` without what the recogniser made up: a phrase with no voice under it, or one that belongs at the
    end of somebody's video."""
    out = []
    for run in runs(words):
        a, b = run[0][0], run[-1][1]
        if not phantom(said(run)) and overlap(a, b, speech) >= .5*(b-a):
            out.extend(run)
    return out


# -- lines --------------------------------------------------------------------

def lines(units, longest=LONGEST, wide=WIDE):
    """Words grouped into lines that end where a sentence or a breath does."""
    groups, cur = [], []
    for u in units:
        if cur:
            gap, mark = u[0]-cur[-1][1], said(cur)[-1:]
            if mark in END:
                done = gap >= .15 or cur[-1][1]-cur[0][0] >= 1
            elif mark in PAUSE:
                done = gap >= .6
            else:
                done = gap >= (2 if LATER.fullmatch(plain(u[2])) else 1)
            if done:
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
                    - .5*bool(LATER.fullmatch(plain(g[i][2]))) - .8*abs(left/total - .5))
        at = max(range(1, len(g)), key=score)
        return split(g[:at]) + split(g[at:])
    groups = [part for g in groups for part in split(g)]

    # a scrap is no line of its own: it goes to the neighbour it was spoken with
    def scrap(g):
        return g[-1][1]-g[0][0] < .6 or len(plain(said(g))) < 3
    i = 0
    while i < len(groups):
        g = groups[i]
        near = [(groups[j][0][0]-groups[j-1][-1][1], j) for j in (i, i+1) if 0 < j < len(groups)]
        # across the end of a sentence only what follows at once: that may be someone else's answer
        near = [(gap, j) for gap, j in near if gap < (.3 if said(groups[j-1])[-1:] in END else 1)
                and fits(groups[j-1]+groups[j])]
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
        stop = min(room, max(b+.45, start+1))
        out.append([start, max(stop, start+.3), *rest])
    # words crowded into the last moment would run past the end: the lines before them make room
    last = end
    for row in reversed(out):
        if row[1] <= last:
            break
        row[1] = last
        row[0] = last = min(row[0], max(0, last-.3))
    return out


def compose(first, second, speech, songs, end):
    """[start ms, end ms, text, what the other recogniser wrote or ""] for the whole episode.

    `first` has the wording that is kept, `second` is the other opinion, and has the better punctuation."""
    second = settle(second)
    first = punctuate(settle(first), second)
    rows = []
    for a, b, text in lines(heard(first, speech)):
        other = said([u for u in second if a-.1 <= (u[0]+u[1])/2 <= b+.1])
        rows.append([a, b, text, "" if plain(other) == plain(text) else other])
    return [[round(a*1000), round(b*1000), text, other] for a, b, text, other in timed(rows, end, songs)]
