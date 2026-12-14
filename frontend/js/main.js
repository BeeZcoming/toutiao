/* 共用：夜读模式 + 工具函数 + 条目渲染（archive.js 也依赖本文件的全局函数） */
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
  // 字体偏好全站共用（详情页由 article.js 读取同一个 key）
  const FKEY = 'news-font-family', FONTS = ['song', 'hei', 'kai', 'system'];
  const sels = [...document.querySelectorAll('[data-font-family]')];
  let f = localStorage.getItem(FKEY) || 'song';
  if (!FONTS.includes(f)) f = 'song';
  function apply() {
    document.body.dataset.font = f;
    sels.forEach(s => { s.value = f; });
    localStorage.setItem(FKEY, f);
  }
  apply();
  sels.forEach(s => s.addEventListener('change', () => { f = s.value; apply(); }));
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

/* 配图：原图 HTTPS 热链，不下载不缓存；防盗链失败时整块隐藏 */
function figureHTML(url, source, cls) {
  if (!url) return '';
  const e = esc;
  return `<figure class="${e(cls || 'news-figure')}">
    <img src="${e(url)}" alt="原文配图" loading="lazy" decoding="async" referrerpolicy="no-referrer"
      onerror="this.closest('figure').style.display='none'">
    <figcaption>图片来源：${e(source)} · 版权归原媒体所有，本站不缓存图片</figcaption>
  </figure>`;
}
function thumbHTML(url, source) {
  if (!url) return '';
  return `<img class="entry-thumb" src="${esc(url)}" alt="" loading="lazy" decoding="async"
    referrerpolicy="no-referrer" onerror="this.style.display='none'">`;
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

/* 头版条目：整块都可点进详情页，详情页内可选听报 */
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
    <a class="entry-hit" href="${esc(local)}" aria-label="阅读全文：${esc(it.title)}"></a>
    ${thumbHTML(it.image, it.source)}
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
    <a class="read-link" href="${esc(local)}">阅读全文 →</a>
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
      ${figureHTML(lead.image, lead.source, 'lead-figure')}
      <div class="lead-deck">
        <div class="lead-summary">${esc(lead.summary || '点击标题阅读全文，详情页可选朗读与听报。')}</div>
        <div class="lead-meta">
          <span class="source">${esc(lead.source)}</span>
          <span>发布时间 ${esc(bjTime(lead.published))}</span>
          <span>重要度 ★ ${esc(lead.score)}</span>
          <a class="lead-enter" href="${esc(local)}">阅读全文 →</a>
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

  function render() {
    const active = chips.querySelector('.chip.active');
    const cat = active ? active.dataset.cat : '全部';
    const kw = q.value.trim().toLowerCase();
    const mode = sort.value;
    const out = items.filter(i => {
      if (cat !== '全部' && i.category !== cat) return false;
      if (sf.value && i.source !== sf.value) return false;
      if (rf.value && i.region !== rf.value) return false;
      if (!kw) return true;
      const hay = [i.title, i.summary || '', i.source,
        ...(parMap.get(i.article || '') || [])].join(' ').toLowerCase();
      return hay.includes(kw);
    });
    out.sort((a, b) => mode === 'time' ? b.published.localeCompare(a.published)
      : mode === 'source' ? a.source.localeCompare(b.source, 'zh') || b.score - a.score
      : b.score - a.score);
    clear.classList.toggle('hidden', !q.value);
    list.innerHTML = out.map(i => entryHTML(i, kw, parMap)).join('');
    const hit = kw ? ` · 「${q.value.trim()}」命中 ${out.length} 条` : '';
    document.getElementById('list-meta').textContent =
      `本期 ${items.length} 条 · 显示 ${out.length} 条 · 按${mode === 'time' ? '时间' : mode === 'source' ? '来源' : '重要度'}编排${hit}`;
    document.getElementById('empty').classList.toggle('hidden', out.length !== 0);
  }

  /* 版面疏密 */
  const densBtn = document.getElementById('density-toggle');
  let loose = localStorage.getItem('news-density') !== 'compact';
  function applyDensity() {
    document.body.dataset.density = loose ? 'loose' : 'compact';
    densBtn.textContent = loose ? '疏朗' : '紧凑';
    localStorage.setItem('news-density', loose ? 'loose' : 'compact');
  }
  applyDensity();
  densBtn.onclick = () => { loose = !loose; applyDensity(); };

  /* 检索快捷键 */
  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault(); q.focus(); q.select();
    } else if (e.key === 'Escape' && typing && e.target === q) {
      q.value = ''; render(); q.blur();
    }
  });

  /* —— 空结果一键重置 —— */
  function resetFilters() {
    q.value = ''; sf.value = ''; rf.value = ''; sort.value = 'score';
    chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.cat === '全部'));
    render();
    document.querySelector('.controls')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  document.getElementById('reset-filters')?.addEventListener('click', resetFilters);

  /* —— 记住头版的筛选与滚动位置：点进详情页再返回不会回到顶部 —— */
  const STATE_KEY = 'news-front-state';
  function saveState() {
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify({
        q: q.value, source: sf.value, region: rf.value, sort: sort.value,
        cat: chips.querySelector('.chip.active')?.dataset.cat || '全部',
        y: window.pageYOffset || document.documentElement.scrollTop || 0,
      }));
    } catch (e) { /* 隐私模式下不可用，静默降级 */ }
  }
  window.addEventListener('pagehide', saveState);
  // 点条目跳转前也存一次，兼容不触发 pagehide 的浏览器
  document.addEventListener('click', e => {
    if (e.target.closest('.entry a, .lead-section a')) saveState();
  });

  function restoreState() {
    let s;
    try { s = JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null'); } catch (e) { return; }
    if (!s) return;
    q.value = s.q || ''; sf.value = s.source || ''; rf.value = s.region || '';
    sort.value = s.sort || 'score';
    chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.cat === (s.cat || '全部')));
    render();
    if (s.y > 0) {
      // 等列表渲染完再滚，避免文档高度还没撑起来
      const raf = window.requestAnimationFrame || (fn => setTimeout(fn, 16));
      raf(() => raf(() => window.scrollTo(0, s.y)));
    }
  }

  render();
  restoreState();
}

initIndex();
