(() => {
  const desk = document.createElement("dialog");
  desk.id = "sub-desk";
  desk.setAttribute("aria-labelledby", "sub-title");
  document.body.append(desk);

  const copy = {
    title: ["Subtitles", "字幕"],
    close: ["Close", "关闭"],
    filter: ["Only ABEMA releases without subtitles appear automatically.", "只自动推荐缺字幕的 ABEMA 片源。"],
    pick: ["Choose a show", "手动选番"],
    choose: ["Select a downloaded show", "选择已下载的番剧"],
    manual: ["Check the picture for burned-in subtitles before you generate an SRT.", "手动选择的片源可能自带压制字幕，生成前请先看一眼画面。"],
    tracks: ["No separate subtitle track or file", "无独立字幕轨或外挂"],
    home: ["Back to queue", "返回字幕队列"],
    looking: ["Checking this show…", "正在检查这部番剧…"],
    clear: ["No missing subtitles found in this show.", "这部番剧没有需要补字幕的集数。"],
    ask: ["No subtitle track or file found. Generate subtitles?", "没找到字幕轨或外挂字幕。要生成吗？"],
    note: ["Check the picture for burned-in text first. This PC writes an SRT beside the video and leaves the video untouched.",
           "先看一眼画面里有没有压好的字幕。生成时只在本机处理，SRT 放在视频旁边，原片不动。"],
    empty: ["No episodes need subtitles right now.", "目前没有需要补字幕的集数。"],
    scanning: ["Checking finished downloads…", "正在检查已下载的剧集…"],
    offline: ["Can't check finished downloads. Check qBittorrent and the library drive.", "暂时读不到下载记录，请检查 qBittorrent 和媒体盘。"],
    game: ["Game running. The queue will resume when you quit.", "游戏运行中，退出后继续。"],
    render: ["Another program is on the graphics card, a render for example. The queue goes on when it closes or has been idle for 10 minutes.",
             "显卡上有别的程序，比如渲染。等它关掉，或者空闲满 10 分钟，就继续。"],
    busy: ["The graphics card is busy. The queue goes on when the load drops.", "显卡正忙，等负载降下来后继续。"],
    memory: ["Not enough free graphics memory. The queue goes on when there is room.", "显存不够，等空出来后继续。"],
    psutil: ["The Python package psutil is missing, so a running game or render can't be seen. Run: python3.11 -m pip install psutil",
             "缺少 Python 包 psutil，看不出有没有游戏或渲染在跑。请运行：python3.11 -m pip install psutil"],
    reading: ["nvidia-smi gives no reading of the graphics card. Run nvidia-smi in a terminal to see why. The queue goes on when it answers.",
              "nvidia-smi 读不到显卡状态。在终端里运行 nvidia-smi 看原因，恢复后自动继续。"],
    look: ["Making sure the graphics card stays free…", "正在确认显卡确实空着…"],
    missing: ["No subtitles found", "未找到字幕"],
    failed: ["Needs attention", "未完成"],
    skip: ["Skip", "跳过"],
    restore: ["Bring back", "恢复"],
    skipped: ["Skipped", "已跳过"],
    generate: ["Generate", "生成本集"],
    retry: ["Retry", "重试"],
    cancel: ["Cancel", "取消"],
    queued: ["Queued", "排队中"],
    ready: ["Waiting for translation", "等待翻译"],
    listening: ["Listening", "语音识别中"],
    translating: ["Translating", "翻译中"],
    songs: ["Finding the opening and ending", "正在找片头片尾"],
    voices: ["Separating voices from music", "正在分离人声"],
    first: ["Listening", "正在听写"],
    second: ["Listening again and timing each line", "正在复听并对时间轴"],
    names: ["Checking the names", "正在核对名字"],
    again: ["Redo", "重新生成"],
    anew: ["Translate again", "重新翻译"],
    spare: ["Where the transcript is kept, translating again skips the listening and takes less time.",
            "留有听写稿的集数只需重新翻译，不用重听，能省下听写的时间。"],
    reuse: ["uses the kept transcript", "沿用留下的听写稿"],
    kept: ["Redo failed, the old SRT is still there", "重新生成没成功，原来的字幕还在"],
    edited: ["The SRT was edited by hand.", "这份字幕被手动改过。"],
    done: ["SRT saved", "已保存 SRT"],
    error: ["Couldn't update the queue. Try again.", "队列更新失败，请重试。"],
    tools: ["Install FFmpeg and FFprobe.", "请安装 FFmpeg 和 FFprobe。"],
    setup: ["Run scripts/setup_subtitles.ps1 first.", "请先运行 scripts/setup_subtitles.ps1。"],
    speech: ["Check the speech model and free GPU memory.", "请检查语音模型和剩余显存。"],
    silent: ["No speech detected.", "没听到对白。"],
    model: ["Check Ollama and the local translation model.", "请检查 Ollama 和本机翻译模型。"],
    translation: ["Some lines came back empty.", "部分对白没有译文。"],
    probe: ["Couldn't read the video.", "无法读取视频。"],
    audio: ["No audio track found.", "没有找到音轨。"],
    timing: ["Couldn't align the dialogue.", "对白时间轴无法对齐。"],
    changed: ["The video moved or changed.", "文件已移动或替换。"],
    write: ["Can't save the SRT here.", "无法在此处保存 SRT。"],
    book: ["Names", "词表"],
    leave: ["Back to episodes", "返回剧集"],
    applies: ["Changes apply the next time a Chinese subtitle is generated or redone.", "改动从下次生成或重新生成中文字幕起生效。"],
    own: ["Your own", "自己定的译名"],
    unnamed: ["No names of your own yet.", "还没有自己定的译名。"],
    found: ["Found in this show", "这部番里出现的名字"],
    source: ["from Bangumi", "来自 Bangumi"],
    take: ["Press a name to correct its Chinese.", "点一个名字，就能改它的中文。"],
    unheard: ["Bangumi's names are listed here once they turn up in a generated subtitle.", "Bangumi 收录的名字在生成的字幕里出现后，会列在这里。"],
    unknown: ["No Chinese name", "没有中文名"],
    group: ["Group", "团体"],
    unread: ["Couldn't read the list.", "词表没读出来。"],
    ja: ["Japanese", "日文"],
    zh: ["Chinese", "中文"],
    read: ["Reading (optional)", "读音（可不填）"],
    kana: ["kana", "假名"],
    add: ["Add a name", "添一条译名"],
    put: ["Add", "添加"],
    save: ["Save", "保存"],
    edit: ["Edit", "修改"],
    remove: ["Remove", "删除"],
    saving: ["Saving…", "正在保存…"],
    saved: ["Saved.", "已保存。"],
    removed: ["Removed.", "已删除。"],
    blank: ["Fill in the Japanese and the Chinese.", "日文和中文都要填。"],
    unkana: ["Write the reading in kana.", "读音要写成假名。"],
    full: ["A list holds 200 names and this one is full. Remove one first.", "词表最多 200 条，已经满了。先删一条再加。"],
    refused: ["Not saved. Keep each field to 60 characters, without control characters.", "没存上。每栏最多 60 个字，也不能有控制字符。"],
    unsaved: ["Couldn't save. What you typed is still here, so try again.", "没存上。填的内容还在，请再试一次。"],
    unremoved: ["Couldn't remove it. Try again.", "没删掉，请再试一次。"]
  };
  const tr = key => (copy[key] || copy.error)[lang === "zh" ? 1 : 0];
  const working = r => ["listening", "translating"].includes(r.state);
  const waiting = r => ["missing", "failed"].includes(r.state);
  const languages = { en: "English", "zh-Hans": "简体中文" };
  let target, snapshot, last, busy = false, fetching = false;

  let choices = null, selected = null, checked = null, revision = 0;
  let book = null;    // the word list that is open: {show, y, was, saving, saves, words, names}

  function row(r) {
    const pending = waiting(r);
    const actions = pending ? ["skip", "generate"] :
      r.state === "skipped" ? ["restore"] : r.state === "done" ? ["again"] : ["cancel"];
    return `<li><div><div class="sub-file">${esc(r.file)}</div>
      <small>${tr(selected && r.state === "missing" ? "tracks" : r.state === "done" && r.error ? "kept" : working(r) && r.stage || r.state)}${r.lang ? " · " + languages[r.lang] : ""}
      ${r.error ? " · " + tr(r.error) : ""}${r.reuse && actions[0] === "cancel" ? " · " + tr("reuse") : ""}</small>
      ${actions[0] === "cancel" ? `<progress max="100" value="${r.progress}"></progress>` : ""}</div>
      <div class="sub-actions">${actions.map(a => `<button data-id="${r.id}" data-action="${a}"
        class="btn small ${a === "generate" ? "" : "ghost"}">${tr(a === "generate" && r.state === "failed" ? "retry" : a === "again" && r.reuse ? "anew" : a)}</button>`).join("")}</div></li>`;
  }

  function section(rows) {
    const pending = rows.filter(waiting);
    const done = rows.filter(r => r.state === "done");
    const spared = done.filter(r => r.reuse).length, group = rows[0].cour + "/" + rows[0].show;
    const redo = spared && spared === done.length
      ? (lang === "zh" ? `已完成的 ${done.length} 集都重新翻译` : `Translate all ${done.length} finished again`)
      : lang === "zh" ? `已完成的 ${done.length} 集都重新生成` : `Redo all ${done.length} finished`;
    const all = lang === "zh" ? `本作缺字幕的 ${pending.length} 集都生成` : `Generate all ${pending.length} for this show`;
    return `<section><header><h3>${esc(rows[0].show)} <small>${esc(rows[0].cour)}</small></h3><div class="sub-actions">
      ${pending.length > 1 ? `<button class="btn small" data-action="all" data-id="${pending[0].id}">${all}</button>` :
        done.length > 1 ? `<button class="btn ghost small" data-action="again_all" data-id="${done[0].id}">${redo}</button>` : ""}
      <button class="btn ghost small" data-action="words" data-id="${rows[0].id}" data-show="${esc(group)}"
        aria-label="${tr("book")}: ${esc(rows[0].show)}">${tr("book")}</button></div></header>
      ${spared ? `<p class="sub-aside">${tr("spare")}</p>` : ""}
      <ul>${rows.map(row).join("")}</ul></section>`;
  }

  // What the rest of the page says about subtitles. The desk may be showing one picked show, so this keeps the last
  // look at the whole queue.
  let queue = [];
  const open = r => r.state !== "done" && r.state !== "skipped";
  const say = rows => {
    const of = f => rows.filter(f).length;
    const queued = of(r => ["queued", "ready"].includes(r.state) || working(r)), left = of(waiting), done = of(r => r.state === "done");
    const now = rows.find(working);
    return (lang === "zh"
      ? [queued && `正在生成 ${queued} 集${now ? `，当前 ${now.progress}%` : ""}`, left && `${left} 集待处理`, done && `${done} 集已生成`]
      : [queued && `generating ${queued}${now ? `, now ${now.progress}%` : ""}`, left && `${left} pending`, done && `${done} done`]
    ).filter(Boolean).join(lang === "zh" ? "，" : ", ");
  };
  // the number on the station's sign: episodes that wait for a press or are being worked on
  window.subtitleSign = () => String(queue.filter(open).length || "");
  // A folder can hold the episodes of several shows (one release, several acts); each card counts its own.
  window.subtitleWords = (folder, id) => say(queue.filter(r => r.cour + "/" + r.show === folder && (!r.bgm_id || r.bgm_id === Number(id))));
  let told = "";
  function tell() {
    document.getElementById("subtitle-count").textContent = say(queue);
    for (const el of document.querySelectorAll(".sub-words")) el.textContent = subtitleWords(el.dataset.folder, el.dataset.show);
    const sign = lang + subtitleSign();
    if (sign !== told) { told = sign; renderCards(); }
  }

  function render() {
    const { jobs, scan, paused } = snapshot;
    if (!selected && scan !== "offline") queue = jobs;
    tell();
    if (!desk.open || book) return;     // nothing that is being typed into the word list is ever drawn over
    const key = JSON.stringify([lang,snapshot,choices,selected]);
    if (key === last) return;
    last = key;
    const groups = new Map();
    for (const r of jobs) {
      const group = r.cour + "/" + r.show;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(r);
    }
    const y = desk.querySelector(".sub-list")?.scrollTop || 0;
    const focused = document.activeElement.dataset;
    desk.innerHTML = `<div class="slate"><i class="glaze"></i>
      <button class="shut" aria-label="${tr("close")}" autofocus data-close>✕</button>
      <header><h2 id="sub-title">${tr("title")}</h2>
      <div class="seg" role="group" aria-label="${tr("title")}">${Object.entries(languages).map(([code, name]) =>
        `<button data-lang="${code}" aria-pressed="${target === code}">${name}</button>`).join("")}</div></header>
      <div class="band"></div>
      <div class="sub-picker">
        <label for="sub-choice">${tr("pick")}</label>
        <select id="sub-choice" ${choices ? "" : "disabled"}>
          <option value="">${tr("choose")}</option>
          ${[...new Set([...(selected ? [selected] : []), ...(choices || [])])].map(k => `<option value="${esc(k)}" ${selected === k ? "selected" : ""}>${esc(k.slice(8))} · ${esc(k.slice(0,7))}</option>`).join("")}
        </select>
        ${selected ? `<button class="btn ghost small" data-back>${tr("home")}</button>` : ""}
      </div>
      ${selected ? "" : `<p>${tr("filter")}</p>`}
      ${!selected && jobs.some(r => r.state==="missing") ? `<strong>${tr("ask")}</strong>` : ""}
      <p>${tr(selected ? "manual" : "note")}</p>
      <div role="status">${scan !== "ok" ? tr(scan) : paused ? tr(paused) : !jobs.length ? tr(selected ? "clear" : "empty") : ""}</div>
      <div class="sub-list">${[...groups.values()].sort((a,b) => +b.some(waiting)-a.some(waiting)).map(section).join("")}</div>
      </div>`;
    desk.querySelector(".sub-list").scrollTop = y;
    const selector = focused.action === "words" ? keyOf(focused.show) : focused.action ? `[data-action="${focused.action}"][data-id="${focused.id}"]` :
      focused.lang ? `[data-lang="${focused.lang}"]` : "[data-close]";
    (desk.querySelector(selector) || desk.querySelector("[data-close]")).focus({preventScroll:true});
  }

  async function refresh() {
    if (fetching) return;
    const rev = revision;
    fetching = true;
    try {
      const query = selected ? "?selected=" + encodeURIComponent(selected) : "";
      const res = await fetch("/api/subtitles"+query, {cache:"no-store"});
      if (!res.ok) throw Error();
      const result = await res.json();
      if (rev !== revision) return;
      if (checked) result.jobs = result.jobs.filter(r => checked.has(r.id));
      snapshot = result;
    } catch {
      if (rev === revision) snapshot = {scan:"offline",jobs:[]};
    } finally {
      fetching = false;
      if (rev !== revision) refresh();
    }
    render();
  }

  async function loadChoices() {
    try {
      const res = await fetch("/api/subtitles/shows", {cache:"no-store"});
      if (!res.ok) throw Error();
      choices = await res.json();
      if (snapshot && desk.open) render();
    } catch {
      const status = desk.querySelector("[role=status]");
      if (status && !book) status.textContent = tr("offline");
    }
  }

  function resetSelection() {
    revision++;
    selected = checked = snapshot = last = null;
    refresh();
  }

  desk.onchange = e => {
    if (e.target.id === "sub-choice") pick(e.target.value);
  };
  async function pick(title) {
    if (busy) return;
    if (!title) return resetSelection();
    busy = true;
    const box = () => desk.querySelector("#sub-choice") || {}, line = () => desk.querySelector("[role=status]") || {};
    box().disabled = true;
    const rev = ++revision;
    line().textContent = tr("looking");
    try {
      const res = await fetch("/api/subtitles/check", {
        method:"POST", headers:{"Content-Type":"application/json", "X-Subtitles":"1"},
        body:JSON.stringify({selected:title})
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (rev !== revision) return;
      selected = title;
      checked = new Set(data.ids);
      revision++;
      await refresh();
    } catch {
      box().value = selected || "";
      line().textContent = tr("offline");
    } finally {
      busy = false;
      box().disabled = !choices;
    }
  }

  // -- the word list of one show ------------------------------------------------
  // It takes the place of the queue. Its frame is drawn once, and after that only the two lists in it.
  const part = name => desk.querySelector(`[data-part="${name}"]`);
  const field = name => desk.querySelector(`.sub-entry [name="${name}"]`);
  const lines = n => !n ? (lang === "zh" ? "还没用到" : "not used yet") : lang === "zh" ? `用在 ${n} 句` : `in ${n} line${n > 1 ? "s" : ""}`;

  // the key of a show, by its name: an episode that arrives meanwhile may take its first row
  const keyOf = show => `[data-action="words"][data-show="${CSS.escape(show)}"]`;

  function openBook(show) {
    book = {show, y: desk.querySelector(".sub-list").scrollTop, was: "", words: [], names: []};
    const input = (name, hint) => `<label>${tr(name)}<input type="text" name="${name}" lang="${name === "zh" ? "zh-Hans" : "ja"}"
      maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="sub-said" placeholder="${hint}"></label>`;
    desk.innerHTML = `<div class="slate"><i class="glaze"></i>
      <button class="shut" aria-label="${tr("close")}" data-close>✕</button>
      <header><h2 id="sub-title">${tr("book")} <small>${esc(show.slice(8))}</small></h2>
      <button class="btn ghost small" data-leave>${tr("leave")}</button></header>
      <div class="band"></div>
      <p>${tr("applies")}</p>
      <div class="sub-list">
        <section aria-labelledby="sub-own"><header><h3 id="sub-own">${tr("own")}</h3></header><div data-part="own"></div></section>
        <form class="sub-entry" novalidate aria-labelledby="sub-mode">
          <div class="sub-said"><strong id="sub-mode" data-part="mode">${tr("add")}</strong><span id="sub-said" role="status" data-part="said"></span></div>
          <fieldset data-part="fields">${input("ja", "")}${input("zh", "")}${input("read", tr("kana"))}
            <div class="sub-actions"><button class="btn small" data-part="put">${tr("put")}</button>
            <button type="button" class="btn ghost small" data-part="drop" data-drop hidden>${tr("cancel")}</button></div></fieldset>
        </form>
        <section aria-labelledby="sub-found"><header><h3 id="sub-found">${tr("found")} <small>${tr("source")}</small></h3></header><div data-part="found"></div></section>
      </div></div>`;
    desk.querySelector("[data-leave]").focus({preventScroll:true});
    readBook();
  }

  async function readBook() {
    const at = book, {saves} = at;
    let list = null;
    part("own").innerHTML = part("found").innerHTML = `<div class="skel-row"><i class="skel"></i><i class="skel"></i></div>`;
    try {
      const res = await fetch("/api/subtitles/words?show=" + encodeURIComponent(at.show), {cache:"no-store"});
      if (res.ok) list = await res.json();
    } catch { /* told below */ }
    if (book !== at || at.saves !== saves) return;      // a save since then has drawn a newer list
    if (list) return drawBook(list);
    part("found").innerHTML = "";
    part("own").innerHTML = `<div class="faultbar" role="alert">${tr("unread")}<button class="btn ghost small" data-reread>${tr("retry")}</button></div>`;
  }

  function drawBook(list) {
    const {words, names} = Object.assign(book, list);
    part("own").innerHTML = words.length ? `<ul>${words.map((w, i) => `<li><div class="sub-sign">
        <span lang="ja">${w.read ? `<ruby>${esc(w.ja)}<rt>${esc(w.read)}</rt></ruby>` : esc(w.ja)}</span><i></i>
        <b lang="zh-Hans">${esc(w.zh)}</b><small>${lines(w.lines)}</small></div>
        <div class="sub-actions">${["edit", "remove"].map(a => `<button class="btn ghost small" data-${a}="${i}"
          aria-label="${tr(a)}: ${esc(w.ja)}">${tr(a)}</button>`).join("")}</div></li>`).join("")}</ul>`
      : `<div class="sub-sign sub-unnamed"><i></i><span>${tr("unnamed")}</span></div>`;
    part("found").innerHTML = names.length ? `<p class="sub-aside">${tr("take")}</p><ul class="sub-names">${names.map((n, i) =>
        `<li><button class="sub-plate" data-take="${i}"><b lang="zh-Hans" ${n.zh ? "" : `class="sub-none"`}>${n.zh ? esc(n.zh) : tr("unknown")}</b>
        <small>${lines(n.lines)}</small><span lang="ja">${esc(n.ja)}</span>${n.kind === "group" ? `<em>${tr("group")}</em>` : ""}</button></li>`).join("")}</ul>`
      : `<p class="sub-aside">${tr("unheard")}</p>`;
  }

  function report(key, bad = false) {
    part("said").textContent = key ? tr(key) : "";
    part("said").classList.toggle("bad", bad);
  }

  // `was` is the Japanese of the pair being changed, if it is one of the user's own
  function fill(w, was = "") {
    book.was = was;
    for (const name of ["ja", "zh", "read"]) {
      field(name).value = w?.[name] || "";
      field(name).removeAttribute("aria-invalid");
    }
    part("mode").textContent = !w ? tr("add") : lang === "zh" ? `改「${w.ja}」` : `Edit ${w.ja}`;
    part("put").textContent = tr(w ? "save" : "put");
    part("drop").hidden = !w;
    report();
  }

  // True when the list is saved and drawn again. A pair without Chinese is taken out.
  async function save(pair, failed) {
    const at = book;
    let list = null;
    at.saving = part("fields").disabled = true;
    report("saving");
    try {
      const res = await fetch("/api/subtitles/words", {
        method:"POST", headers:{"Content-Type":"application/json", "X-Subtitles":"1"},
        body:JSON.stringify({show:at.show, ...pair})
      });
      if (res.status === 409) failed = "full";
      if (res.status === 400) failed = "refused";
      if (res.ok) list = await res.json();
    } catch { /* told below */ }
    if (book !== at) return false;
    at.saving = part("fields").disabled = false;
    if (list) { at.saves = (at.saves || 0) + 1; drawBook(list); }
    else report(failed, true);
    return Boolean(list);
  }

  desk.oninput = e => e.target.removeAttribute("aria-invalid");
  desk.onsubmit = async e => {
    e.preventDefault();
    if (!book || book.saving) return;
    const at = book, held = document.activeElement;
    const pair = Object.fromEntries(["ja", "zh", "read"].map(name => [name, field(name).value.trim().replace(/\s+/g, " ")]));
    const wrong = !pair.ja ? "ja" : !pair.zh ? "zh" : /^[ぁ-ゖァ-ヺー・\s]*$/.test(pair.read) ? "" : "read";
    if (wrong) {
      report(wrong === "read" ? "unkana" : "blank", true);
      field(wrong).setAttribute("aria-invalid", "true");
      return field(wrong).focus();
    }
    const done = await save({...pair, was:at.was}, "unsaved");
    if (book !== at) return;
    if (done) { fill(); report("saved"); }
    (done && held.name ? field("ja") : held).focus();     // typed with Enter: on to the next one
  };

  async function press(btn) {
    const {edit, take, remove} = btn.dataset, at = book;
    if (btn.hasAttribute("data-leave")) return leaveBook();
    if (at.saving) return;
    if (btn.hasAttribute("data-reread")) { readBook(); return desk.querySelector("[data-leave]").focus(); }
    if (btn.hasAttribute("data-drop")) { fill(); return field("ja").focus(); }
    if (edit || take) {
      const w = edit ? at.words[edit] : at.names[take];
      fill(w, edit ? w.ja : "");
      field("zh").focus();
      return field("zh").select();
    }
    if (!remove) return;
    const {ja} = at.words[remove];
    if (!await save({ja, zh:""}, "unremoved") || book !== at) return;
    if (at.was === ja) fill();
    report("removed");
    (desk.querySelector(`[data-remove="${Math.min(remove, at.words.length - 1)}"]`) || desk.querySelector("[data-leave]")).focus();
  }

  function leaveBook() {
    const {show, y} = book;
    book = last = null;
    render();
    desk.querySelector(".sub-list").scrollTop = y;
    desk.querySelector(keyOf(show))?.focus({preventScroll:true});
  }

  // With a folder ("2026.10/Show") it opens on that show, otherwise on the queue.
  window.openSubtitles = async folder => {
    target ||= lang === "zh" ? "zh-Hans" : "en";
    last = null;
    desk.showModal();
    sfx("caseopen");
    snapshot ||= { scan: "scanning", jobs: [] };
    render();
    loadChoices();
    if (folder) await pick(folder);
    else refresh();
  };
  desk.onclose = () => { sfx("caseshut"); book = null; resetSelection(); };
  // Escape, or the back gesture of a phone
  desk.oncancel = e => {
    if (!book) return;
    e.preventDefault();
    leaveBook();
  };
  desk.onclick = async e => {
    const btn = e.target.closest("button");
    if (!btn || busy) return;
    if (btn.hasAttribute("data-close")) return desk.close();
    if (book) return press(btn);
    if (!snapshot) return;
    if (btn.hasAttribute("data-back")) return resetSelection();
    const {lang: choice, action, id, show} = btn.dataset;
    if (action === "words") return openBook(show);
    const ids = action === "all" ? Array.from(btn.closest("section").querySelectorAll('[data-action="generate"]'), b => Number(b.dataset.id)) : [Number(id)];
    if (choice) {
      target = choice;
      desk.querySelectorAll("[data-lang]").forEach(b => b.setAttribute("aria-pressed", b === btn));
      return;
    }
    busy = true;
    try {
      const res = await fetch("/api/subtitles/"+id, {
        method:"POST", headers:{"Content-Type":"application/json", "X-Subtitles":"1"},
        body:JSON.stringify({action,lang:target,selected,ids})
      });
      if (!res.ok) throw Error();
      await refresh();
    } catch {
      desk.querySelector("[role=status]").textContent = tr("error");
    } finally {
      busy = false;
    }
  };
  async function poll() {
    if (!document.hidden && !busy) await refresh();
    setTimeout(poll, desk.open ? 3000 : 20000);
  }
  if (new URLSearchParams(location.search).has("subtitles")) window.openSubtitles();
  poll();
})();
