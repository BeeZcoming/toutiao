/* 共用：夜读模式 + 工具函数 + 条目渲染（archive.js 也依赖本文件的函数） */
(function () {
  const KEY = 'news-theme';
  const saved = localStorage.getItem(KEY);
  if (saved) document.documentElement.dataset.theme = saved;
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem(KEY, next);
  };
})();

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* 先按原文切段再逐段转义，避免把 HTML 实体内部误高亮 */
function hl(text, kw) {
  const s = String(text == null ? '' : text);
  if (!kw) return esc(s);
  const re = new RegExp(escapeRe(kw), 'gi');
  let out = '', last = 0;
  for (const m of s.matchAll(re)) {
    out += esc(s.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>';
    last = m.index + m[0].length;
  }
  return out + esc(s.slice(last));
}

function bjTime(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return iso || '';
  const p = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
  return `${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

function fillSelect(el, values) {
  if (!el) return;
  values.forEach(v => {
    const o = document.createElement('option');
    o.value = v; o.textContent = v;
    el.appendChild(o);
  });
}

async function getJSON(path) {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}`);
  return r.json();
}

/* 报纸式条目：标题链接到文章页，另有「读报」按钮进入沉浸视图 */
function entryHTML(it, kw, parMap) {
  const local = it.article ? `./${it.article}` : it.link;
  let snippet = '';
  if (kw && parMap) {
    const paras = parMap.get(it.article || '') || [];
    const hit = paras.find(p => p.toLowerCase().includes(kw));
    if (hit) {
      const i = hit.toLowerCase().indexOf(kw);
      const a = Math.max(0, i - 32), b = Math.min(hit.length, i + kw.length + 42);
      snippet = `<p class="hit-snippet">正文命中：${a > 0 ? '…' : ''}${hl(hit.slice(a, b), kw)}${b < hit.length ? '…' : ''}</p>`;
    }
  }
  return `<article class="entry">
    <h3><a href="${esc(local)}">${hl(it.title, kw)}</a></h3>
    ${it.summary ? `<p class="summary">${hl(it.summary, kw)}</p>` : ''}
    ${snippet}
    <div class="entry-foot">
      <span class="source">${hl(it.source, kw)}</span>
      <span class="badge">${esc(it.category)}</span>
      <span>${esc(it.region || '')}</span>
      <span>${esc(bjTime(it.published))}</span>
      <span class="score">★ ${esc(it.score)}</span>
    </div>
    <a class="read-link" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">看原文 ↗</a>
    ${it.article ? `<button class="read-link as-btn" data-read="${esc(it.article)}">读报 →</button>` : ''}
  </article>`;
}

async function initIndex() {
  const list = document.getElementById('list');
  if (!list) return;
  let data, health, reading;
  try {
    [data, health, reading] = await Promise.all([
      getJSON('./data/news.json'),
      getJSON('./data/health.json').catch(() => null),
      getJSON('./data/reading.json').catch(() => null),
    ]);
  } catch (e) {
    document.getElementById('list-meta').textContent = '数据加载失败：' + e.message;
    return;
  }
  const items = data.items || [];
  const sources = [...new Set(items.map(i => i.source))].sort();
  const regions = [...new Set(items.map(i => i.region).filter(Boolean))].sort();
  const cats = [...new Set(items.map(i => i.category))];
  const parMap = new Map((reading?.items || []).map(r => [r.article, r.paragraphs || []]));

  // 报头日期与期号
  const dt = new Date(data.generated_at || Date.now());
  const cnDate = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'
  }).format(dt);
  document.getElementById('mast-date').textContent = cnDate;
  document.getElementById('mast-edition').textContent =
    `第 ${data.date ? data.date.replace(/-/g, '') : '—'} 期 · 共 ${items.length} 条`;

  if (data.demo) document.getElementById('demo-banner').classList.remove('hidden');
  const notices = [];
  if (data.stale) notices.push('本次抓取未取得新条目，当前展示上次归档数据');
  if (health && health.failed) notices.push(`有 ${health.failed}/${health.total_sources} 个源失败`);
  if (notices.length) {
    const n = document.getElementById('health-notice');
    n.textContent = notices.join('；') + '，详见 data/health.json。';
    n.classList.remove('hidden');
  }

  // 头条
  if (items.length) {
    const lead = items[0];
    const local = lead.article ? `./${lead.article}` : lead.link;
    document.getElementById('lead-section').innerHTML = `
      <div class="lead-kicker">◆ 今 日 头 条 ◆ ${esc(lead.category)} · ${esc(lead.region || '')}</div>
      <h2 class="lead-title"><a href="${esc(local)}">${esc(lead.title)}</a></h2>
      <div class="lead-deck">
        <div class="lead-summary">${esc(lead.summary || '（本条无摘要，请点击标题阅读正文）')}</div>
        <div class="lead-meta">
          <span class="source">${esc(lead.source)}</span>
          <span>发布时间 ${esc(bjTime(lead.published))}</span>
          <span>重要度 ★ ${esc(lead.score)}</span>
          <span><a href="${esc(lead.link)}" target="_blank" rel="noopener noreferrer">原文出处 ↗</a></span>
          ${lead.article ? `<button class="read-lead" data-read="${esc(lead.article)}">读报 →</button>` : ''}
        </div>
      </div>`;
  }

  fillSelect(document.getElementById('source-filter'), sources);
  fillSelect(document.getElementById('region-filter'), regions);

  const chips = document.getElementById('chips');
  ['全部', ...cats].forEach((c, idx) => {
    const b = document.createElement('button');
    b.className = 'chip' + (idx === 0 ? ' active' : '');
    b.textContent = c;
    b.dataset.cat = c;
    b.onclick = () => {
      chips.querySelectorAll('.chip').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      render();
    };
    chips.appendChild(b);
  });

  const q = document.getElementById('search');
  const clear = document.getElementById('search-clear');
  const sf = document.getElementById('source-filter');
  const rf = document.getElementById('region-filter');
  const sort = document.getElementById('sort');
  [q, sf, rf, sort].forEach(el => el.addEventListener('input', render));
  clear.onclick = () => { q.value = ''; render(); q.focus(); };

  let out = [];
  let readIndex = 0;

  /* —— 浏览器本地 TTS 朗读（Web Speech API，无第三方服务、不上传文本） —— */
  const synth = window.speechSynthesis;
  const Utter = window.SpeechSynthesisUtterance;
  const ttsSupported = !!(synth && Utter);
  const ttsDock = document.getElementById('tts-dock');
  const statusEl = document.getElementById('tts-status');
  const statusM = document.getElementById('tts-status-m');
  const toggles = [...document.querySelectorAll('[data-tts="toggle"]')];
  const pauses = [...document.querySelectorAll('[data-tts="pause"]')];
  const rateSels = [...document.querySelectorAll('[data-tts-rate]')];
  const voiceSel = document.getElementById('tts-voice');
  const mobileMQ = window.matchMedia('(max-width: 560px)');
  let voices = [];
  let chunks = [];
  let ci = 0, active = false, paused = false, watchdog = null, lastP = -2;
  let rate = Number(localStorage.getItem('news-tts-rate') || 1) || 1;
  rateSels.forEach(s => { s.value = String(rate); });

  function setStatus(msg, warn = false) {
    [statusEl, statusM].forEach(el => {
      if (!el) return;
      el.textContent = msg;
      el.classList.toggle('warn', warn);
    });
  }
  function syncButtons() {
    toggles.forEach(b => {
      b.classList.toggle('on', active);
      b.textContent = active ? '⏹ 停止' : '▶ 朗读';
      b.setAttribute('aria-pressed', String(active));
    });
    pauses.forEach(b => {
      b.disabled = !active;
      b.textContent = paused ? '▶ 继续' : '⏸';
      b.setAttribute('aria-label', paused ? '继续朗读' : '暂停朗读');
    });
  }
  function refreshVoices() {
    if (!ttsSupported) return;
    voices = synth.getVoices().filter(v =>
      /^zh[-_]/i.test(v.lang) || /Chinese|中文|普通话|國語/i.test(v.name));
    if (!voiceSel) return;
    const cur = voiceSel.value;
    voiceSel.innerHTML = '<option value="">自动音色</option>' +
      voices.map((v, i) => `<option value="${i}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
    voiceSel.value = cur;
  }
  function pickVoice() {
    if (voiceSel && voiceSel.value !== '' && voices[Number(voiceSel.value)])
      return voices[Number(voiceSel.value)];
    return voices.find(v => /zh[-_]CN/i.test(v.lang)) || voices[0] || null;
  }
  function clearHighlight() {
    sheet.querySelectorAll('.speaking-now').forEach(e => e.classList.remove('speaking-now'));
    lastP = -2;
  }
  function highlight(p) {
    const ps = sheet.querySelectorAll('.read-body p');
    ps.forEach(el => el.classList.toggle('speaking-now', Number(el.dataset.p) === p));
    if (p !== lastP && p >= 0 && ps[p]) {
      ps[p].scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    lastP = p;
  }
  /* 长段按标点切成短块：规避 Chrome 长文本朗读中断，也便于逐段跟随 */
  function buildChunks(paras, title) {
    const outc = title ? [{ text: title, p: -1 }] : [];
    paras.forEach((para, pi) => {
      const parts = String(para).match(/[^。！？；\n.!?;]+[。！？；.!?;]?/g) || [String(para)];
      let buf = '';
      for (const s of parts) {
        if (s.length > 110) {
          if (buf.trim()) { outc.push({ text: buf.trim(), p: pi }); buf = ''; }
          for (let i = 0; i < s.length; i += 110) outc.push({ text: s.slice(i, i + 110), p: pi });
          continue;
        }
        if ((buf + s).length > 110) {
          if (buf.trim()) outc.push({ text: buf.trim(), p: pi });
          buf = s;
        } else buf += s;
      }
      if (buf.trim()) outc.push({ text: buf.trim(), p: pi });
    });
    return outc.filter(c => c.text.length >= 2);
  }
  function speakAt(i) {
    if (!active) return;
    if (i >= chunks.length) { stop(); setStatus('本篇朗读完毕'); return; }
    ci = i;
    const c = chunks[i];
    highlight(c.p);
    setStatus(`朗读中 ${i + 1}/${chunks.length}`);
    const u = new Utter(c.text);
    u.lang = 'zh-CN'; u.rate = rate; u.pitch = 1; u.volume = 1;
    const v = pickVoice();
    if (v) u.voice = v;
    let done = false;
    const next = () => {
      if (done) return;
      done = true; clearTimeout(watchdog);
      if (active) speakAt(i + 1);
    };
    u.onend = next;
    u.onerror = ev => {
      if (ev && (ev.error === 'canceled' || ev.error === 'interrupted')) return;
      done = true; clearTimeout(watchdog);
      stop(); setStatus('朗读被浏览器中断，可重试', true);
    };
    clearTimeout(watchdog);
    // 部分移动浏览器 onend 不触发，用估算时长兜底推进
    watchdog = setTimeout(() => {
      if (done || !active) return;
      done = true;
      try { synth.cancel(); } catch (e) { /* 忽略 */ }
      setTimeout(() => { if (active) speakAt(i + 1); }, 80);
    }, Math.max(4000, (c.text.length / (4.2 * rate)) * 1000 + 5000));
    try { synth.speak(u); } catch (e) { stop(); setStatus('朗读启动失败', true); }
  }
  function start(from = 0) {
    if (!ttsSupported || !chunks.length) return;
    // 首次调用必须落在用户点击的同步调用栈内，iOS Safari 才允许发声
    try { synth.cancel(); synth.resume(); } catch (e) { /* 忽略 */ }
    active = true; paused = false;
    syncButtons();
    speakAt(Math.max(0, Math.min(from, chunks.length - 1)));
  }
  function stop() {
    active = false; paused = false;
    clearTimeout(watchdog);
    try { synth.cancel(); } catch (e) { /* 忽略 */ }
    clearHighlight();
    syncButtons();
    setStatus('待朗读 · 本机合成');
  }
  function togglePause() {
    if (!active) return;
    if (paused) {
      try { synth.resume(); } catch (e) { /* 忽略 */ }
      paused = false; setStatus(`朗读中 ${ci + 1}/${chunks.length}`);
    } else {
      try { synth.pause(); } catch (e) { /* 忽略 */ }
      paused = true; setStatus('已暂停');
    }
    syncButtons();
  }
  function syncDock() {
    if (!ttsDock) return;
    const show = ttsSupported && mobileMQ.matches && !readView.classList.contains('hidden');
    ttsDock.classList.toggle('hidden', !show);
    document.body.classList.toggle('dock-on', show);
  }
  const tts = { start, stop, syncDock, buildChunks, togglePause,
    load(cs) { chunks = cs; }, get active() { return active; } };

  if (ttsSupported) {
    refreshVoices();
    try { synth.addEventListener('voiceschanged', refreshVoices); }
    catch (e) { synth.onvoiceschanged = refreshVoices; }
  } else {
    [...document.querySelectorAll('[data-tts], [data-tts-rate], [data-tts-voice]')]
      .forEach(el => { el.disabled = true; });
    setStatus('当前浏览器不支持本地朗读', true);
  }
  syncButtons();

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tts]');
    if (!b || b.disabled) return;
    const act = b.dataset.tts;
    if (act === 'toggle') active ? stop() : start(0);
    else if (act === 'pause') togglePause();
    else if (act === 'stop') stop();
  });
  rateSels.forEach(s => s.addEventListener('change', () => {
    rate = Number(s.value) || 1;
    localStorage.setItem('news-tts-rate', String(rate));
    rateSels.forEach(x => { x.value = String(rate); });
    if (active) start(ci);   // 重启当前块以应用新语速
  }));
  // 点正文段落从该段开始朗读（选中文字时不触发，避免打断复制）
  document.addEventListener('click', e => {
    const p = e.target.closest('.read-body p[data-p]');
    if (!p || !ttsSupported) return;
    if (String(window.getSelection() || '').trim()) return;
    const pi = Number(p.dataset.p);
    const idx = chunks.findIndex(c => c.p === pi);
    if (idx >= 0) start(idx);
  });
  // 切后台自动暂停，回来由用户点「继续」（移动浏览器后台恢复不可靠）
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && active && !paused) {
      try { synth.pause(); } catch (e) { /* 忽略 */ }
      paused = true; syncButtons(); setStatus('页面切到后台，朗读已暂停');
    }
  });
  window.addEventListener('beforeunload', () => { try { synth?.cancel(); } catch (e) { /* 忽略 */ } });

  function filtered() {
    const active = chips.querySelector('.chip.active');
    const cat = active ? active.dataset.cat : '全部';
    const kw = q.value.trim().toLowerCase();
    let arr = items.filter(i => {
      if (cat !== '全部' && i.category !== cat) return false;
      if (sf.value && i.source !== sf.value) return false;
      if (rf.value && i.region !== rf.value) return false;
      if (!kw) return true;
      const hay = [i.title, i.summary || '', i.source,
        ...(parMap.get(i.article || '') || [])].join(' ').toLowerCase();
      return hay.includes(kw);
    });
    const mode = sort.value;
    arr.sort((a, b) => mode === 'time' ? b.published.localeCompare(a.published)
      : mode === 'source' ? a.source.localeCompare(b.source, 'zh') || b.score - a.score
      : b.score - a.score);
    return { arr, kw, mode };
  }

  function render() {
    const r = filtered();
    out = r.arr;
    clear.classList.toggle('hidden', !q.value);
    list.innerHTML = out.map(i => entryHTML(i, r.kw, parMap)).join('');
    const hit = r.kw ? ` · 「${q.value.trim()}」命中 ${out.length} 条` : '';
    document.getElementById('list-meta').textContent =
      `本期 ${items.length} 条 · 显示 ${out.length} 条 · 按${r.mode === 'time' ? '时间' : r.mode === 'source' ? '来源' : '重要度'}编排${hit}`;
    document.getElementById('empty').classList.toggle('hidden', out.length !== 0);
    if (document.getElementById('reading-view').classList.contains('hidden') === false) {
      readIndex = Math.min(readIndex, Math.max(0, out.length - 1));
      showRead();
    }
  }

  /* —— 视图切换 —— */
  const frontView = document.getElementById('front-view');
  const readView = document.getElementById('reading-view');
  const tabFront = document.getElementById('tab-front');
  const tabRead = document.getElementById('tab-read');
  function setView(v) {
    const isRead = v === 'read';
    if (!isRead) tts.stop();          // 离开读报视图立即停读，避免后台继续发声
    frontView.classList.toggle('hidden', isRead);
    readView.classList.toggle('hidden', !isRead);
    tabFront.classList.toggle('active', !isRead);
    tabRead.classList.toggle('active', isRead);
    tts.syncDock();
    if (isRead) showRead();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  tabFront.onclick = () => setView('front');
  tabRead.onclick = () => setView('read');
  document.getElementById('read-back').onclick = () => setView('front');
  // 手机横竖屏 / 窗口缩放时重新决定底栏显隐
  if (mobileMQ.addEventListener) mobileMQ.addEventListener('change', tts.syncDock);
  else if (mobileMQ.addListener) mobileMQ.addListener(tts.syncDock);

  /* —— 字号 —— */
  const SIZES = [17, 18, 20, 22];
  let fs = Number(localStorage.getItem('news-read-size') || 1);
  fs = Math.max(0, Math.min(SIZES.length - 1, fs));
  const sheet = document.getElementById('reading-body');
  function applyFont() {
    sheet.style.setProperty('--read-size', SIZES[fs] + 'px');
    localStorage.setItem('news-read-size', String(fs));
  }
  applyFont();
  document.getElementById('font-minus').onclick = () => { fs = Math.max(0, fs - 1); applyFont(); };
  document.getElementById('font-plus').onclick = () => { fs = Math.min(SIZES.length - 1, fs + 1); applyFont(); };

  /* —— 读报翻页 —— */
  function showRead() {
    tts.stop();                  // 翻页 / 重绘一律停读，避免读到已销毁的段落
    const kw = q.value.trim().toLowerCase();
    const total = out.length;
    if (!total) {
      document.getElementById('read-progress').textContent = '0 / 0';
      sheet.innerHTML = '<div class="no-content">当前筛选条件下没有可阅读的条目。</div>';
      document.getElementById('read-prev').disabled = true;
      document.getElementById('read-next').disabled = true;
      tts.load([]);
      return;
    }
    readIndex = Math.max(0, Math.min(readIndex, total - 1));
    const it = out[readIndex];
    const paras = parMap.get(it.article || '') || [];
    tts.load(tts.buildChunks(paras, it.title));
    const body = paras.length
      ? `<div class="read-body">${paras.map((p, i) => `<p data-p="${i}">${hl(p, kw)}</p>`).join('')}</div>`
      : `<div class="no-content" style="margin:26px 0">本篇正文未能获取（源站反爬、改版或需登录），请点击上方原文链接阅读。本站不缓存原文图片、不改写原文。</div>`;
    sheet.innerHTML = `
      <div class="read-kicker">${esc(it.category)} · ${esc(it.region || '')} · 第 ${readIndex + 1} 版</div>
      <h2 class="read-title"><a href="./${esc(it.article)}">${hl(it.title, kw)}</a></h2>
      <div class="read-byline">
        <span class="source">${esc(it.source)}</span>
        <span>${esc(bjTime(it.published))}</span>
        <span>重要度 ★ ${esc(it.score)}</span>
      </div>
      <div class="mast-rule thin" style="margin-top:14px"></div>
      <p class="read-original">原文出处：<a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">${esc(it.link)}</a> ↗</p>
      ${body}
      <div class="read-note">以上正文自动采集自第三方公开来源，版权归原作者及原媒体所有；如与原文有出入，请以原文链接为准。本页不缓存原文图片。</div>
      <div class="read-bottom"><button class="read-btn" id="read-next-bottom">下一篇 →</button></div>`;
    const nb = document.getElementById('read-next-bottom');
    if (nb) nb.onclick = () => go(1);
    document.getElementById('read-progress').textContent = `${readIndex + 1} / ${total}`;
    document.getElementById('read-prev').disabled = readIndex === 0;
    document.getElementById('read-next').disabled = readIndex === total - 1;
  }
  function go(delta) {
    const next = readIndex + delta;
    if (next < 0 || next >= out.length) return;
    readIndex = next;
    showRead();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.getElementById('read-prev').onclick = () => go(-1);
  document.getElementById('read-next').onclick = () => go(1);

  /* 条目上的「读报」按钮：在筛选结果中定位该篇 */
  function openArticle(article) {
    const idx = out.findIndex(i => i.article === article);
    if (idx >= 0) { readIndex = idx; setView('read'); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-read]');
    if (b) openArticle(b.dataset.read);
  });

  /* —— 版面疏密 —— */
  const densBtn = document.getElementById('density-toggle');
  let loose = localStorage.getItem('news-density') !== 'compact';
  function applyDensity() {
    document.body.dataset.density = loose ? 'loose' : 'compact';
    densBtn.textContent = loose ? '疏朗' : '紧凑';
    localStorage.setItem('news-density', loose ? 'loose' : 'compact');
  }
  applyDensity();
  densBtn.onclick = () => { loose = !loose; applyDensity(); };

  /* —— 键盘 —— */
  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    const inRead = !readView.classList.contains('hidden');
    if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      if (inRead) setView('front');   // 读报视图没有搜索框，先回头版
      q.focus(); q.select();
      return;
    }
    if (e.key === 'Escape') {
      if (typing && e.target === q) { q.value = ''; render(); q.blur(); }
      else if (inRead) setView('front');
      return;
    }
    if (typing || !inRead) return;
    if (e.code === 'Space' && tts.active) { e.preventDefault(); tts.togglePause?.(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  });

  render();
}

initIndex();
