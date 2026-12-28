(() => {
  const desk = document.createElement("dialog");
  desk.id = "sub-desk";
  desk.setAttribute("aria-labelledby", "sub-title");
  const bell = document.createElement("button");
  bell.className = "btn ghost small";
  bell.id = "sub-bell";
  bell.hidden = true;
  document.body.append(desk, bell);

  const copy = {
    title: ["Subtitles", "字幕"],
    close: ["Close", "关闭"],
    ask: ["No subtitle track or file found. Generate subtitles?", "没找到字幕轨或外挂字幕。要生成吗？"],
    note: ["Check the picture for burned-in text first. This PC writes an SRT beside the video and leaves the video untouched.",
           "先看一眼画面里有没有压好的字幕。生成时只在本机处理，SRT 放在视频旁边，原片不动。"],
    empty: ["No episodes need subtitles right now.", "目前没有需要补字幕的集数。"],
    scanning: ["Checking finished downloads…", "正在检查已下载的剧集…"],
    offline: ["Can't check finished downloads. Check qBittorrent and the library drive.", "暂时读不到下载记录，请检查 qBittorrent 和媒体盘。"],
    paused: ["Game running. The queue will resume when you quit.", "游戏运行中，退出后继续。"],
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
  const waiting = r => ["missing", "failed"].includes(r.state);
  const languages = { en: "English", "zh-Hans": "简体中文" };
  let target, snapshot, last, busy = false, fetching = false;

  function row(r) {
    const pending = waiting(r);
    const actions = pending ? ["skip", "generate"] :
      r.state === "skipped" ? ["restore"] : r.state === "done" ? [] : ["cancel"];
    return `<li><div><div class="sub-file">${esc(r.file)}</div>
      <small>${tr(r.state)}${r.lang ? " · " + languages[r.lang] : ""}
      ${r.error ? " · " + tr(r.error) : ""}</small>
      ${actions[0] === "cancel" ? `<progress max="100" value="${r.progress}"></progress>` : ""}</div>
      <div class="sub-actions">${actions.map(a => `<button data-id="${r.id}" data-action="${a}"
        class="btn small ${a === "generate" ? "" : "ghost"}">${tr(a === "generate" && r.state === "failed" ? "retry" : a)}</button>`).join("")}</div></li>`;
  }

  function section(rows) {
    const pending = rows.filter(waiting);
    const all = lang === "zh" ? `本作缺字幕的 ${pending.length} 集都生成` : `Generate all ${pending.length} for this show`;
    return `<section><header><h3>${esc(rows[0].show)} <small>${esc(rows[0].cour)}</small></h3>
      ${pending.length > 1 ? `<button class="btn small" data-action="all" data-id="${pending[0].id}">${all}</button>` : ""}</header>
      <ul>${rows.map(row).join("")}</ul></section>`;
  }

  function render() {
    const { jobs, scan, paused } = snapshot;
    const n = jobs.filter(waiting).length;
    const count = lang === "zh" ? `${n} 集待处理` : `${n} pending`;
    document.getElementById("subtitle-count").textContent = n ? count : "";
    bell.hidden = !n || desk.open;
    bell.textContent = `${tr("title")} · ${count} ›`;
    if (!desk.open) return;
    const key = JSON.stringify([lang,snapshot]);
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
      ${jobs.some(r => r.state==="missing") ? `<strong>${tr("ask")}</strong>` : ""}
      <p>${tr("note")}</p>
      <div role="status">${scan !== "ok" ? tr(scan) : paused ? tr("paused") : !jobs.length ? tr("empty") : ""}</div>
      <div class="sub-list">${[...groups.values()].sort((a,b) => +b.some(waiting)-a.some(waiting)).map(section).join("")}</div>
      </div>`;
    desk.querySelector(".sub-list").scrollTop = y;
    const selector = focused.action ? `[data-action="${focused.action}"][data-id="${focused.id}"]` :
      focused.lang ? `[data-lang="${focused.lang}"]` : "[data-close]";
    (desk.querySelector(selector) || desk.querySelector("[data-close]")).focus({preventScroll:true});
  }

  async function refresh() {
    if (fetching) return;
    fetching = true;
    try {
      const res = await fetch("/api/subtitles", {cache:"no-store"});
      if (!res.ok) throw Error();
      snapshot = await res.json();
    } catch {
      snapshot = {scan:"offline",jobs:[]};
    } finally {
      fetching = false;
    }
    render();
  }

  window.openSubtitles = bell.onclick = () => {
    target ||= lang === "zh" ? "zh-Hans" : "en";
    last = null;
    desk.showModal();
    sfx("caseopen");
    if (snapshot) render();
    refresh();
  };
  desk.onclose = () => { sfx("caseshut"); refresh(); };
  desk.onclick = async e => {
    const btn = e.target.closest("button");
    if (!btn || busy) return;
    if (btn.hasAttribute("data-close")) return desk.close();
    const {lang: choice, action, id} = btn.dataset;
    if (choice) {
      target = choice;
      desk.querySelectorAll("[data-lang]").forEach(b => b.setAttribute("aria-pressed", b === btn));
      return;
    }
    busy = true;
    try {
      const res = await fetch("/api/subtitles/"+id, {
        method:"POST", headers:{"Content-Type":"application/json", "X-Subtitles":"1"},
        body:JSON.stringify({action,lang:target})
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
