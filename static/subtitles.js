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
    checking: ["Checking the translation", "正在检查译文"],
    again: ["Redo", "重新生成"],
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
    write: ["Can't save the SRT here.", "无法在此处保存 SRT。"]
  };
  const tr = key => (copy[key] || copy.error)[lang === "zh" ? 1 : 0];
  const working = r => ["listening", "translating"].includes(r.state);
  const waiting = r => ["missing", "failed"].includes(r.state);
  const languages = { en: "English", "zh-Hans": "简体中文" };
  let target, snapshot, last, busy = false, fetching = false;

  let choices = null, selected = null, checked = null, revision = 0;

  function row(r) {
    const pending = waiting(r);
    const actions = pending ? ["skip", "generate"] :
      r.state === "skipped" ? ["restore"] : r.state === "done" ? ["again"] : ["cancel"];
    return `<li><div><div class="sub-file">${esc(r.file)}</div>
      <small>${tr(selected && r.state === "missing" ? "tracks" : r.state === "done" && r.error ? "kept" : working(r) && r.stage || r.state)}${r.lang ? " · " + languages[r.lang] : ""}
      ${r.error ? " · " + tr(r.error) : ""}</small>
      ${actions[0] === "cancel" ? `<progress max="100" value="${r.progress}"></progress>` : ""}</div>
      <div class="sub-actions">${actions.map(a => `<button data-id="${r.id}" data-action="${a}"
        class="btn small ${a === "generate" ? "" : "ghost"}">${tr(a === "generate" && r.state === "failed" ? "retry" : a)}</button>`).join("")}</div></li>`;
  }

  function section(rows) {
    const pending = rows.filter(waiting);
    const done = rows.filter(r => r.state === "done");
    const redo = lang === "zh" ? `已完成的 ${done.length} 集都重新生成` : `Redo all ${done.length} finished`;
    const all = lang === "zh" ? `本作缺字幕的 ${pending.length} 集都生成` : `Generate all ${pending.length} for this show`;
    return `<section><header><h3>${esc(rows[0].show)} <small>${esc(rows[0].cour)}</small></h3>
      ${pending.length > 1 ? `<button class="btn small" data-action="all" data-id="${pending[0].id}">${all}</button>` :
        done.length > 1 ? `<button class="btn ghost small" data-action="again_all" data-id="${done[0].id}">${redo}</button>` : ""}</header>
      <ul>${rows.map(row).join("")}</ul></section>`;
  }

  // What the rest of the page says about subtitles. The desk may be showing one picked show, so this keeps the last
  // look at the whole queue.
  let queue = [];
  const open = r => r.state !== "done" && r.state !== "skipped";
  const say = rows => {
    const of = f => rows.filter(f).length;
    const working = of(r => ["queued", "ready", "listening", "translating"].includes(r.state)), left = of(waiting), done = of(r => r.state === "done");
    const now = rows.find(working);
    return (lang === "zh"
      ? [working && `正在生成 ${working} 集${now ? `，当前 ${now.progress}%` : ""}`, left && `${left} 集待处理`, done && `${done} 集已生成`]
      : [working && `generating ${working}${now ? `, now ${now.progress}%` : ""}`, left && `${left} pending`, done && `${done} done`]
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
    if (!desk.open) return;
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
    const selector = focused.action ? `[data-action="${focused.action}"][data-id="${focused.id}"]` :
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
      if (status) status.textContent = tr("offline");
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
  desk.onclose = () => { sfx("caseshut"); resetSelection(); };
  desk.onclick = async e => {
    const btn = e.target.closest("button");
    if (!btn || busy) return;
    if (btn.hasAttribute("data-close")) return desk.close();
    if (!snapshot) return;
    if (btn.hasAttribute("data-back")) return resetSelection();
    const {lang: choice, action, id} = btn.dataset;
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
