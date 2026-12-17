/*
 * 详情页脚本：字体/字号/夜读 + 听报（Web Speech API）+ 翻篇/连读/定时 + 手机底栏。
 * 朗读内容严格限定为「标题 → 正文段落」，不读摘要、不读来源/原文链接/版权说明。
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const page = $('.article-page');
  if (!page) return;

  /* 从某个分类进入文章时（链接带 ?cat=），读报/听报连读、翻篇、目录
     一律限定在该分类内，不串到全站其它版面。catMode 由 news.json 校验后确认：
     分类参数与本篇实际版别不符（旧会话、随手分享）时静默回退全站行为。 */
  const CAT_PARAM = new URLSearchParams(location.search).get('cat') || '';
  let catMode = '';

  /* —— 偏好：夜读 / 字体 / 字号 —— */
  const themeBtn = $('#theme-toggle');
  const KEY_THEME = 'news-theme', KEY_FONT = 'news-font-family', KEY_SIZE = 'news-read-size';
  if (localStorage.getItem(KEY_THEME)) document.documentElement.dataset.theme = localStorage.getItem(KEY_THEME);
  if (themeBtn) themeBtn.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem(KEY_THEME, next);
  };

  const FONTS = ['song', 'hei', 'kai', 'system'];
  const fontSels = $$('[data-font-family]');
  let fontFamily = localStorage.getItem(KEY_FONT) || 'song';
  if (!FONTS.includes(fontFamily)) fontFamily = 'song';
  function applyFontFamily() {
    document.body.dataset.font = fontFamily;
    fontSels.forEach(s => { s.value = fontFamily; });
    localStorage.setItem(KEY_FONT, fontFamily);
  }
  applyFontFamily();
  fontSels.forEach(s => s.addEventListener('change', () => { fontFamily = s.value; applyFontFamily(); }));

  const SIZES = [16.5, 18, 20, 22, 25];
  let fs = Number(localStorage.getItem(KEY_SIZE) || 1);
  fs = Math.max(0, Math.min(SIZES.length - 1, fs));
  function applySize() {
    page.style.setProperty('--article-size', SIZES[fs] + 'px');
    localStorage.setItem(KEY_SIZE, String(fs));
  }
  applySize();
  $$('[data-font-size]').forEach(b => b.addEventListener('click', () => {
    fs = Math.max(0, Math.min(SIZES.length - 1, fs + Number(b.dataset.fontSize)));
    applySize();
  }));

  /* —— 朗读文本：只取标题 + 正文段落 —— */
  const titleText = ($('.article-title')?.textContent || '').trim();
  const paras = $$('.article-body p').map(p => p.textContent.trim()).filter(t => t.length >= 2);
  const bodyParas = $$('.article-body p');
  const chunks = buildChunks(titleText, paras);
  let ci = 0, active = false, paused = false, watchdog = null;
  let rate = Number(localStorage.getItem('news-tts-rate') || 1) || 1;
  let autoNext = localStorage.getItem('news-auto-next') === '1';
  let sleepTimer = null, sleepEnds = 0, wakeLock = null, toastTimer = null;
  let resumeTimer = null, resumePending = false;

  const synth = window.speechSynthesis;
  const Utter = window.SpeechSynthesisUtterance;
  const supported = !!(synth && Utter);
  const statusEl = $('#tts-status'), statusM = $('#tts-status-m');
  const toggles = $$('[data-tts="toggle"]');
  const pauses = $$('[data-tts="pause"]');
  const listenBtns = $$('[data-listen]');
  const rateSels = $$('[data-tts-rate]');
  const voiceSels = $$('[data-tts-voice]');
  const autoBtns = $$('[data-listen-auto]');
  const sleepSels = $$('[data-sleep-timer]');
  const jumpSels = $$('[data-jump]');
  const bar = $('#read-progress-bar');
  const toastEl = $('#listen-toast');
  const resumeHint = $('#resume-hint');
  let voices = [];
  rateSels.forEach(s => { s.value = String(rate); });

  function setStatus(msg, warn) {
    const left = sleepEnds && active ? Math.ceil((sleepEnds - Date.now()) / 60000) : 0;
    const tail = left > 0 ? ` · 定时还剩 ${left} 分` : '';
    [statusEl, statusM].forEach(el => {
      if (!el) return;
      el.textContent = msg + tail;
      el.classList.toggle('warn', !!warn);
    });
  }
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg; toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2800);
  }
  /* 连读跳转提示：只在确实启动失败时短暂出现，绝不常驻悬浮 */
  function hideResumeHint() {
    clearTimeout(resumeTimer);
    if (resumeHint) resumeHint.classList.add('hidden');
  }
  function showResumeHint() {
    if (!resumeHint) return;
    resumeHint.classList.remove('hidden');
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(hideResumeHint, 3500);
  }
  function syncUI() {
    toggles.forEach(b => {
      b.classList.toggle('on', active);
      b.textContent = active ? '⏹ 停止' : '▶ 朗读';
      b.setAttribute('aria-pressed', String(active));
    });
    listenBtns.forEach(b => {
      const on = document.body.classList.contains('listen-on');
      b.classList.toggle('on', on);
      b.textContent = on ? '⏹ 结束听报' : '🎧 听报';
      b.setAttribute('aria-pressed', String(on));
    });
    pauses.forEach(b => {
      b.disabled = !active;
      b.textContent = paused ? '▶ 继续' : '⏸';
      b.setAttribute('aria-label', paused ? '继续朗读' : '暂停朗读');
    });
    autoBtns.forEach(b => {
      b.classList.toggle('on', autoNext);
      b.setAttribute('aria-pressed', String(autoNext));
    });
    if (bar) bar.style.width = (active && chunks.length ? Math.round((ci + 1) / chunks.length * 100) : 0) + '%';
  }
  function clearHighlight() {
    $$('.speaking-now').forEach(e => e.classList.remove('speaking-now'));
  }
  function highlight(p) {
    bodyParas.forEach((el, i) => el.classList.toggle('speaking-now', i === p));
    if (p >= 0 && bodyParas[p]) bodyParas[p].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function refreshVoices() {
    if (!supported) return;
    voices = synth.getVoices().filter(v => /^zh[-_]/i.test(v.lang) || /Chinese|中文|普通话|國語/i.test(v.name));
    const cur = voiceSels.map(s => s.value).find(v => v !== '') || '';
    voiceSels.forEach(s => {
      s.innerHTML = '<option value="">自动</option>' +
        voices.map((v, i) => `<option value="${i}">${v.name} (${v.lang})</option>`).join('');
      s.value = cur;
    });
  }
  function pickVoice() {
    const chosen = voiceSels.map(s => s.value).find(v => v !== '');
    if (chosen !== undefined && voices[Number(chosen)]) return voices[Number(chosen)];
    return voices.find(v => /zh[-_]CN/i.test(v.lang)) || voices[0] || null;
  }
  async function keepAwake(on) {
    try {
      if (on && !wakeLock && navigator.wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        if (wakeLock.addEventListener) wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!on && wakeLock) {
        const wl = wakeLock; wakeLock = null; await wl.release();
      }
    } catch (e) { /* 浏览器不支持或拒绝，静默降级 */ }
  }

  /* 标题作为第 0 块；之后只放正文段落，摘要与元信息一概不进队 */
  function buildChunks(title, paragraphs) {
    const out = title ? [{ text: title, p: -1 }] : [];
    paragraphs.forEach((para, pi) => {
      const parts = String(para).match(/[^。！？；\n.!?;]+[。！？；.!?;]?/g) || [String(para)];
      let buf = '';
      for (const s of parts) {
        if (s.length > 110) {
          if (buf.trim()) { out.push({ text: buf.trim(), p: pi }); buf = ''; }
          for (let i = 0; i < s.length; i += 110) out.push({ text: s.slice(i, i + 110), p: pi });
          continue;
        }
        if ((buf + s).length > 110) {
          if (buf.trim()) out.push({ text: buf.trim(), p: pi });
          buf = s;
        } else buf += s;
      }
      if (buf.trim()) out.push({ text: buf.trim(), p: pi });
    });
    return out.filter(c => c.text.length >= 2);
  }

  function speakAt(i) {
    if (!active) return;
    if (i >= chunks.length) { finish(); return; }
    ci = i;
    const c = chunks[i];
    highlight(c.p);
    syncUI();
    setStatus(`朗读中 ${i + 1}/${chunks.length}`);
    const u = new Utter(c.text);
    u.lang = 'zh-CN'; u.rate = rate; u.pitch = 1; u.volume = 1;
    const v = pickVoice(); if (v) u.voice = v;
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
      if (resumePending) showResumeHint();
    };
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (done || !active) return;
      done = true;
      try { synth.cancel(); } catch (e) { /* 忽略 */ }
      setTimeout(() => { if (active) speakAt(i + 1); }, 80);
    }, Math.max(4000, (c.text.length / (4.2 * rate)) * 1000 + 5000));
    try { synth.speak(u); } catch (e) {
      stop(); setStatus('朗读启动失败', true);
      if (resumePending) showResumeHint();
    }
  }
  function start(from) {
    if (!supported || !chunks.length) return;
    hideResumeHint();                 // 用户主动开读，旧提示立刻让位
    try { synth.cancel(); synth.resume(); } catch (e) { /* 忽略 */ }
    active = true; paused = false;
    syncUI(); keepAwake(true);
    speakAt(Math.max(0, Math.min(from || 0, chunks.length - 1)));
  }
  function stop() {
    active = false; paused = false;
    hideResumeHint();
    clearTimeout(watchdog);
    try { synth.cancel(); } catch (e) { /* 忽略 */ }
    clearHighlight(); keepAwake(false);
    syncUI(); setStatus('待朗读 · 本机合成');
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
    syncUI();
  }
  function finish() {
    // 连读按事件去重：优先跳到下一个不同事件的簇代表，避免连着读同题的多个版本。
    // 旧构建没有 data-next-story 时回退到原来的「下一篇」，行为不倒退。
    const hasStoryAttr = page.hasAttribute('data-next-story');
    const nextUrl = autoNext
      ? (hasStoryAttr ? (page.dataset.nextStory || '') : (page.dataset.next || ''))
      : (page.dataset.next || '');
    if (autoNext && nextUrl && !document.hidden) {
      // 静态站没有 SPA 路由，连读靠跳转到下一篇并在新页续播
      try { sessionStorage.setItem('news-listen-continue', '1'); } catch (e) { /* 忽略 */ }
      stop();
      location.href = nextUrl;
      return;
    }
    stop();
    const doneMsg = catMode ? `「${catMode}」版已读完` : '本期已读完';
    setStatus(autoNext ? doneMsg : '本篇朗读完毕');
    toast(autoNext ? doneMsg : '本篇朗读完毕');
  }
  function enterListen() {
    document.body.classList.add('listen-on');
    autoNext = true; syncAuto();
    start(0);
    syncUI();
  }
  function exitListen() {
    document.body.classList.remove('listen-on');
    stop(); syncUI();
  }
  function syncAuto() {
    autoBtns.forEach(b => {
      b.classList.toggle('on', autoNext);
      b.setAttribute('aria-pressed', String(autoNext));
    });
    localStorage.setItem('news-auto-next', autoNext ? '1' : '0');
  }
  function setSleep(minutes) {
    clearTimeout(sleepTimer); sleepEnds = 0;
    if (!minutes) { setStatus('定时已取消'); return; }
    sleepEnds = Date.now() + minutes * 60000;
    sleepTimer = setTimeout(() => {
      sleepEnds = 0; exitListen(); toast(`${minutes} 分钟定时到，已停止朗读`);
    }, minutes * 60000);
    sleepSels.forEach(s => { s.value = String(minutes); });
    setStatus(active ? '朗读中' : '待朗读');   // 立刻显示剩余分钟，不用等下一句
    toast(`已设 ${minutes} 分钟后自动停止`);
  }

  /* —— 控件绑定（桌面工具条 + 手机底栏共用 data-* 属性） —— */
  document.addEventListener('click', e => {
    const b = e.target.closest('button[data-tts], button[data-listen], button[data-listen-auto], button[data-nav]');
    if (!b || b.disabled) return;
    if (b.dataset.tts === 'toggle') active ? stop() : start(0);
    else if (b.dataset.tts === 'pause') togglePause();
    else if (b.dataset.tts === 'stop') stop();
    else if ('listen' in b.dataset) document.body.classList.contains('listen-on') ? exitListen() : enterListen();
    else if ('listenAuto' in b.dataset) { autoNext = !autoNext; syncAuto(); toast(autoNext ? '连读已开' : '连读已关'); }
    else if (b.dataset.nav) {
      const url = b.dataset.nav === 'prev' ? page.dataset.prev : page.dataset.next;
      if (url) location.href = url;
    }
    // data-font 字号按钮单独在上面绑定，不在这里重复
  });
  rateSels.forEach(s => s.addEventListener('change', () => {
    rate = Number(s.value) || 1;
    localStorage.setItem('news-tts-rate', String(rate));
    rateSels.forEach(x => { x.value = String(rate); });
    if (active) start(ci);
  }));
  sleepSels.forEach(s => s.addEventListener('change', () => setSleep(Number(s.value) || 0)));
  voiceSels.forEach(s => s.addEventListener('change', () => {
    const v = s.value;
    voiceSels.forEach(x => { x.value = v; });   // 桌面工具条与手机底栏同步
    if (active) start(ci);                      // 立刻用新音色重读当前段
  }));
  syncAuto(); syncUI();

  /* 点正文段落从该段开始朗读；选中文字时不触发 */
  document.addEventListener('click', e => {
    const p = e.target.closest('.article-body p');
    if (!p || !supported || String(window.getSelection() || '').trim()) return;
    const idx = chunks.findIndex(c => c.p === bodyParas.indexOf(p));
    if (idx >= 0) start(idx);
  });

  /* 本期目录：从轻量归档读取，桌面/手机两个下拉同步。
     同时据此确认分类模式，把连读队列、翻篇、目录、进度都收敛到该分类。 */
  (async function loadTOC() {
    try {
      const r = await fetch('../data/news.json', { cache: 'no-store' });
      if (!r.ok) return;
      const data = await r.json();
      const items = data.items || [];
      const cur = location.pathname.split('/').pop();
      const fname = it => (it.article || '').split('/').pop();

      let wanted = CAT_PARAM;
      if (!wanted) {
        try {
          const s = JSON.parse(sessionStorage.getItem('news-front-state') || 'null');
          wanted = (s && s.cat) || '';
        } catch (e) { /* 隐私模式下不可用 */ }
      }
      let pool = items, q = '', idx = items.findIndex(it => fname(it) === cur);
      const curItem = idx >= 0 ? items[idx] : null;
      if (wanted && wanted !== '全部' && curItem && curItem.category === wanted) {
        catMode = wanted;
        q = '?cat=' + encodeURIComponent(wanted);
        pool = items.filter(it => it.category === wanted);
        idx = pool.findIndex(it => fname(it) === cur);
        page.dataset.cat = wanted;
        // 手动翻篇 / 键盘 / 滑动：分类内完整顺序（含同题副条），与原语义一致
        page.dataset.prev = idx > 0 ? './' + fname(pool[idx - 1]) + q : '';
        page.dataset.next = idx + 1 < pool.length ? './' + fname(pool[idx + 1]) + q : '';
        // 连读：分类内按事件去重，只跳下一个不同事件的簇代表
        const nextPrimary = pool.slice(idx + 1).find(it => it.is_primary !== false);
        page.dataset.nextStory = nextPrimary ? './' + fname(nextPrimary) + q : '';
        // 文末翻篇块是静态 HTML，同步改掉，避免点它跳出本版
        syncArticleNav(pool, idx, q);
        // 进度文本也以本版为口径
        const prog = `「${wanted}」版 第 ${idx + 1} / ${pool.length} 篇`;
        ['#read-progress', '#read-progress-m'].forEach(s => {
          const el = $(s); if (el) el.textContent = prog;
        });
        if (statusEl && !active) setStatus(`「${wanted}」版 · 待朗读`);
      }
      jumpSels.forEach(sel => {
        sel.innerHTML = '<option value="">' + (catMode ? `${catMode}版目录…` : '本期目录…') + '</option>' +
          pool.map((it, i) => {
            const label = `${i + 1}. ${it.title.slice(0, 20)}${it.title.length > 20 ? '…' : ''}`;
            return `<option value="${fname(it)}">${label}</option>`;
          }).join('');
        sel.value = cur;
      });
      jumpSels.forEach(sel => sel.addEventListener('change', () => {
        if (sel.value) location.href = './' + sel.value + q;
      }));
    } catch (e) { /* 目录不可用不影响阅读，回退全站连读 */ }
  })();

  /* 文末翻篇块与 dataset 保持同一套分类内顺序；边界回落到该分类页而非全站头版 */
  function syncArticleNav(pool, idx, q) {
    const nav = $('.article-nav');
    if (!nav) return;
    const short = t => (t || '').slice(0, 42) + ((t || '').length > 42 ? '…' : '');
    const prev = nav.querySelector('.anav.prev'), next = nav.querySelector('.anav.next');
    if (prev) {
      if (idx > 0) {
        prev.setAttribute('href', './' + (pool[idx - 1].article || '').split('/').pop() + q);
        const st = prev.querySelector('strong'); if (st) st.textContent = short(pool[idx - 1].title);
      } else {
        prev.setAttribute('href', '../index.html' + q);
        const k = prev.querySelector('.anav-kicker'); if (k) k.textContent = `← 已是「${catMode}」版第一篇`;
        const st = prev.querySelector('strong'); if (st) st.textContent = `返回「${catMode}」版`;
      }
    }
    if (next) {
      if (idx + 1 < pool.length) {
        if (next.tagName === 'A') {
          next.setAttribute('href', './' + (pool[idx + 1].article || '').split('/').pop() + q);
          const st = next.querySelector('strong'); if (st) st.textContent = short(pool[idx + 1].title);
        }
      } else {
        const k = next.querySelector('.anav-kicker');
        if (k) k.textContent = `← 已读完「${catMode}」版`;
        const st = next.querySelector('strong'); if (st) st.textContent = `回到「${catMode}」版目录`;
      }
    }
  }

  /* 手机底栏显隐（窄屏且是详情页才出现）；内部控件全部常显，无抽屉 */
  const dock = $('#tts-dock');
  const mq = window.matchMedia('(max-width: 560px)');
  function syncDock() {
    if (!dock) return;
    const show = mq.matches;
    dock.classList.toggle('hidden', !show);
    document.body.classList.toggle('dock-on', show);
  }
  syncDock();
  if (mq.addEventListener) mq.addEventListener('change', syncDock);
  else if (mq.addListener) mq.addListener(syncDock);

  if (supported) {
    refreshVoices();
    try { synth.addEventListener('voiceschanged', refreshVoices); }
    catch (e) { synth.onvoiceschanged = refreshVoices; }
  } else {
    $$('[data-tts], [data-listen], [data-tts-rate], [data-tts-voice]').forEach(el => { el.disabled = true; });
    setStatus('当前浏览器不支持本地朗读', true);
  }

  /* 键盘：← → 翻篇 · 空格 暂停 · L 朗读 · H 听报 · K 暂停 · S 停止 · Esc 退出 */
  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if (typing) return;
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowLeft') { e.preventDefault(); if (page.dataset.prev) location.href = page.dataset.prev; }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (page.dataset.next) location.href = page.dataset.next; }
    else if (e.code === 'Space' && active) { e.preventDefault(); togglePause(); }
    else if (k === 'l') { e.preventDefault(); active ? stop() : start(0); }
    else if (k === 'h') { e.preventDefault(); document.body.classList.contains('listen-on') ? exitListen() : enterListen(); }
    else if (k === 'k') { e.preventDefault(); if (active) togglePause(); }
    else if (k === 's') { e.preventDefault(); stop(); }
    else if (e.key === 'Escape') { if (document.body.classList.contains('listen-on')) exitListen(); else location.href = '../index.html'; }
  });

  /* 后台暂停 + 释放常亮 */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (active && !paused) { try { synth.pause(); } catch (e) { /* 忽略 */ } paused = true; syncUI(); setStatus('页面切到后台，朗读已暂停'); }
      keepAwake(false);
    } else if (active && !paused) keepAwake(true);
  });
  window.addEventListener('beforeunload', () => { try { if (synth) synth.cancel(); } catch (e) { /* 忽略 */ } });

  /* 连读跳转到下一篇后的自动续播。
     旧版会无条件显示「再点一次朗读」提示且从不隐藏，导致手机上一直挂着一条浮层。
     现在默认不提示：只有本次续播确实被浏览器拒绝时，才短暂显示 3.5 秒。 */
  try {
    if (sessionStorage.getItem('news-listen-continue') === '1') {
      sessionStorage.removeItem('news-listen-continue');
      document.body.classList.add('listen-on');
      syncUI();
      hideResumeHint();
      resumePending = true;
      setTimeout(() => {
        if (!active) start(0);
        // 给 onerror / speak 抛错一个窗口，之后结束续播观察期
        setTimeout(() => { resumePending = false; }, 1500);
      }, 120);
    }
  } catch (e) { /* 忽略 */ }
  if (resumeHint) resumeHint.addEventListener('click', hideResumeHint);

  /* —— 手机端：正文区域左右滑动翻篇（避开控件与文字选择） —— */
  (function swipePages() {
    let x0 = 0, y0 = 0, t0 = 0;
    page.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) return;
      const t = e.target;
      if (t.closest('button, select, a, .read-toolbar, .tts-dock')) { x0 = y0 = 0; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
    }, { passive: true });
    page.addEventListener('touchend', e => {
      if (!x0 || !t0 || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      const dt = Date.now() - t0;
      x0 = y0 = t0 = 0;
      if (dt > 900 || Math.abs(dy) > 70 || Math.abs(dx) < 90) return;
      if (String(window.getSelection() || '').trim()) return;
      const url = dx < 0 ? page.dataset.next : page.dataset.prev;
      if (url) location.href = url;
    }, { passive: true });
    // 首次在手机上打开详情页，提示一次手势
    try {
      if (window.matchMedia && window.matchMedia('(max-width: 560px)').matches &&
          localStorage.getItem('news-swipe-hinted') !== '1') {
        localStorage.setItem('news-swipe-hinted', '1');
        setTimeout(() => toast('← 左右滑动可翻篇 →'), 900);
      }
    } catch (e) { /* 忽略 */ }
  })();

  /* 暴露给测试与调试 */
  window.__article = { buildChunks, start, stop, enterListen, exitListen, togglePause,
    get chunks() { return chunks; }, get active() { return active; }, get autoNext() { return autoNext; },
    get catMode() { return catMode; },
    get nextStory() { return page.dataset.nextStory || ''; } };
})();
