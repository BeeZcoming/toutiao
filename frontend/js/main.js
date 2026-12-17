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

/* —— 分层新鲜度 ——
   以「本期编印日」(news.json 的 date，北京时间) 为当日基准，而不是浏览器当天：
   静态页在 0:00–8:17 展示的是昨夜那期，用浏览器时钟会把整版误标成昨日。
   往期页由 archive.js 调 setFreshnessBase() 把基准换成合订日，角标语义对齐。
   只做排序与角标，不删任何条目；分类页/检索/往期不做时间限制。 */
let EDITION_DATE = '', EDITION_TS = 0, HEADLINE_HOURS = 36;
function setFreshnessBase(dateKey, generatedAt) {
  EDITION_DATE = dateKey || '';
  if (generatedAt) EDITION_TS = Date.parse(generatedAt) || Date.now();
}
function initFreshness(data, health) {
  setFreshnessBase(data.date, data.generated_at);
  const h = health && health.freshness;
  if (h && Number(h.headline_window_hours) > 0)
    HEADLINE_HOURS = Number(h.headline_window_hours);
}
function bjDayKey(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
  return p.year && p.month && p.day ? `${p.year}-${p.month}-${p.day}` : '';
}
function shiftDay(key, delta) {
  const d = new Date(`${key}T00:00:00Z`);
  if (isNaN(d)) return '';
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function freshTag(it) {
  if (it.time_estimated) return 'unknown';   // feed 没给时间，既不冒充当日也不冒充昨日
  const k = bjDayKey(it.published);
  if (!k || !EDITION_DATE) return 'unknown';
  if (k === EDITION_DATE) return 'today';
  if (k === shiftDay(EDITION_DATE, -1)) return 'yesterday';
  return 'older';
}
function freshRank(it) {
  return { today: 2, yesterday: 1, older: 0, unknown: 0 }[freshTag(it)] ?? 0;
}
function freshBadgeHTML(it) {
  const t = freshTag(it);
  if (t === 'yesterday') return '<span class="badge-fresh">昨日</span>';
  if (t === 'older') return '<span class="badge-fresh older">往日</span>';
  return '';
}
/* 以编印时刻为基准，保证静态页刷新多少次，头条候选池都不随时间漂移 */
function ageHours(iso) {
  const t = Date.parse(iso);
  if (isNaN(t)) return Infinity;
  return (EDITION_TS - t) / 3600000;
}
/* 距上次编印小时数：用于「本期尚未更新」可见性提示 */
function hoursSinceEdition(data) {
  const t = Date.parse(data.generated_at || '');
  return isNaN(t) ? 0 : Math.max(0, (Date.now() - t) / 3600000);
}

/* 同题角标：只在簇代表上显示，点开列各家标题 + 来源 + 原文链接，不复制正文表达 */
function storyBadgeHTML(it) {
  if (it.is_primary === false || !(it.story_size > 1) || !it.story_id) return '';
  return `<button class="story-badge" type="button" data-story="${esc(it.story_id)}"
    data-cur="${esc(it.link)}" aria-expanded="false">另有 ${esc(it.story_size - 1)} 家报道</button>`;
}
/* 老归档没有 story 字段时全部当作独立事件，行为不倒退。
   若筛选条件把簇代表排除，则在剩余集合里补一个代表，不让事件凭空消失。 */
function foldStories(arr) {
  const pick = new Map();
  arr.forEach(i => {
    const sid = i.story_id || i.link;
    const cur = pick.get(sid);
    if (!cur || (cur.is_primary === false && i.is_primary !== false)) pick.set(sid, i);
  });
  return arr.filter(i => pick.get(i.story_id || i.link) === i);
}

/* 头版条目：整块都可点进详情页，详情页内可选听报。
   external=true 时直达原文（往期归档用，往期不保留本地正文页）。
   注意：本函数会被 Array.map 直接调用，必须防住 index/array 被当成 kw/parMap。 */
// 分类导航态下给站内文章链接带上 ?cat=，让详情页知道「是从哪个版进来的」，
// 从而把听报连读、翻篇、目录都限定在该版内。全站检索/板块视图下为空。
let ENTRY_CAT = '';
function catQuery(cat) {
  return cat ? (cat.includes('?') ? '&' : '?') + 'cat=' + encodeURIComponent(cat) : '';
}

function entryHTML(it, kw, parMap, external) {
  const local = external ? it.link : (it.article ? `./${it.article}` : it.link);
  const href = ENTRY_CAT && !external && /^\.\/article\//.test(local)
    ? local + catQuery(ENTRY_CAT) : local;
  let snippet = '';
  if (typeof kw === 'string' && kw && parMap && typeof parMap.get === 'function') {
    const paras = parMap.get(it.article || '') || [];
    const hit = paras.find(p => p.toLowerCase().includes(kw));
    if (hit) {
      const i = hit.toLowerCase().indexOf(kw);
      const a = Math.max(0, i - 32), b = Math.min(hit.length, i + kw.length + 42);
      snippet = `<p class="hit-snippet">正文命中：${a > 0 ? '…' : ''}${hl(hit.slice(a, b), kw)}${b < hit.length ? '…' : ''}</p>`;
    }
  }
  return `<article class="entry">
    <a class="entry-hit" href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ''} aria-label="${external ? '前往原文' : '阅读全文'}：${esc(it.title)}"></a>
    ${thumbHTML(it.image, it.source)}
    <h3><a href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ''}>${hl(it.title, kw)}</a></h3>
    ${it.summary ? `<p class="summary">${hl(it.summary, kw)}</p>` : ''}
    ${snippet}
    <div class="entry-foot">
      <span class="source">${hl(it.source, kw)}</span>
      <span class="badge">${esc(it.category)}</span>
      ${freshBadgeHTML(it)}
      <span>${esc(it.region || '')}</span>
      <span>${esc(bjTime(it.published))}</span>
      <span class="score">★ ${esc(it.score)}</span>
      ${storyBadgeHTML(it)}
    </div>
    <a class="read-link" href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ''}>${external ? '前往原文 →' : '阅读全文 →'}</a>
  </article>`;
}

/* 板块化条目：左缩略图 + 右标题/摘要/署名，横排一行，像报纸分版的「文配图」 */
function boardItemHTML(it) {
  const local = it.article ? `./${it.article}` : it.link;
  const sum = (it.summary || '').slice(0, 52);
  return `<article class="bitem">
    <a class="bitem-hit" href="${esc(local)}" aria-label="阅读全文：${esc(it.title)}"></a>
    ${thumbHTML(it.image, it.source)}
    <div class="bitem-text">
      <h4><a href="${esc(local)}">${esc(it.title)}</a></h4>
      ${sum ? `<p class="bitem-sum">${esc(sum)}${(it.summary || '').length > 52 ? '…' : ''}</p>` : ''}
      <div class="bitem-foot"><span class="source">${esc(it.source)}</span>${it.read_minutes ? `<span>${esc(it.read_minutes)} 分钟阅读</span>` : ''}${freshBadgeHTML(it)}${storyBadgeHTML(it)}</div>
    </div>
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
  initFreshness(data, health);
  const sources = [...new Set(items.map(i => i.source))].sort();
  const regions = [...new Set(items.map(i => i.region).filter(Boolean))].sort();
  const parMap = new Map((reading?.items || []).map(r => [r.article, r.paragraphs || []]));
  // 同题簇索引：用于角标展开与「按事件折叠」
  const storyMap = new Map();
  items.forEach(i => {
    if (!i.story_id) return;
    if (!storyMap.has(i.story_id)) storyMap.set(i.story_id, []);
    storyMap.get(i.story_id).push(i);
  });
  const storyCount = data.stories || storyMap.size || items.length;

  const dt = new Date(data.generated_at || Date.now());
  const cnDate = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'
  }).format(dt);
  document.getElementById('mast-date').textContent = cnDate;
  document.getElementById('mast-edition').textContent =
    `第 ${data.date ? data.date.replace(/-/g, '') : '—'} 期 · ${storyCount} 个事件 / ${items.length} 条`;

  if (data.demo) document.getElementById('demo-banner').classList.remove('hidden');
  const notices = [];
  const alerts = [];
  if (data.stale) { const s = '本次抓取未取得新条目，当前展示上次归档数据'; notices.push(s); alerts.push(s); }
  if (health && health.failed) {
    const s = `有 ${health.failed}/${health.total_sources} 个源失败`; notices.push(s); alerts.push(s);
  }
  // 静默失效可见性：6h = 一个期次间隔，12h > 最长夜间空窗(22:17→08:17)。
  // 凌晨正常空窗只给中性的「距今 X 小时」，不误报故障；超 12h 才提示可能未更新。
  const since = hoursSinceEdition(data);
  if (since > 6) notices.push(`距上次编印已 ${Math.floor(since)} 小时${since > 12 ? '，本期可能尚未更新' : ''}`);
  if (notices.length) {
    const n = document.getElementById('health-notice');
    n.textContent = notices.join('；') + (alerts.length ? '，详见 data/health.json。' : '。');
    n.classList.toggle('soft', alerts.length === 0);
    n.classList.remove('hidden');
  }

  // 头版主区：主条「左图 + 右文」+ 次条窄栏，全部取自真实条目，不造编辑栏目。
  // 头条与次条按事件去重，避免同一事件的多个版本同时占满头版。
  // 头条/次条只在新鲜度窗口内的簇代表里挑；窗口内不足 2 篇时回退全量，
  // 宁可让旧稿带着「昨日」角标占版，也不留空头版。
  const primariesAll = foldStories(items);
  const freshPrimaries = primariesAll.filter(i => ageHours(i.published) <= HEADLINE_HOURS);
  const primaries = freshPrimaries.length >= 2 ? freshPrimaries : primariesAll;
  if (primaries.length) {
    const lead = primaries[0];
    const local = lead.article ? `./${lead.article}` : lead.link;
    const second = primaries[1];
    const slocal = second ? (second.article ? `./${second.article}` : second.link) : '';
    document.getElementById('lead-section').innerHTML = `
      <div class="lead-grid">
        <div class="lead-main">
          <div class="lead-photo">${figureHTML(lead.image, lead.source, 'lead-figure')}</div>
          <div class="lead-copy">
            <div class="lead-kicker">◆ 今 日 头 条 ◆ ${esc(lead.category)}${lead.region ? ' · ' + esc(lead.region) : ''}</div>
            <h2 class="lead-title"><a href="${esc(local)}">${esc(lead.title)}</a></h2>
            <p class="lead-summary">${esc(lead.summary || '点击标题阅读全文，详情页可选朗读与听报。')}</p>
            <div class="lead-meta">
              <span class="source">${esc(lead.source)}</span>
              <span>发布时间 ${esc(bjTime(lead.published))}</span>
              ${lead.read_minutes ? `<span>${esc(lead.read_minutes)} 分钟阅读</span>` : ''}
              ${storyBadgeHTML(lead)}${freshBadgeHTML(lead)}
              <a class="lead-enter" href="${esc(local)}">阅读全文 →</a>
            </div>
          </div>
        </div>
        ${second ? `<aside class="lead-side">
          <div class="side-label">今日次条 · ${esc(second.category)}</div>
          ${figureHTML(second.image, second.source, 'side-figure')}
          <h3><a href="${esc(slocal)}">${esc(second.title)}</a></h3>
          ${second.summary ? `<p class="side-summary">${esc(second.summary.slice(0, 58))}${second.summary.length > 58 ? '…' : ''}</p>` : ''}
          <div class="side-foot"><span class="source">${esc(second.source)}</span>
            ${storyBadgeHTML(second)}${freshBadgeHTML(second)}
            <a href="${esc(slocal)}">阅读全文 →</a></div>
        </aside>` : ''}
      </div>`;
  }

  fillSelect(document.getElementById('source-filter'), sources);
  fillSelect(document.getElementById('region-filter'), regions);

  /* 结果页常量与状态必须先于下方事件绑定声明（const 有 TDZ） */
  const CAT_ORDER = ['时政', '国际', '财经', '科技', '科学', '军事', '社会', '体育', '文化'];
  const PER_BOARD = 4;
  const RESULT_PAGE = 24;       // 检索结果首屏条数，点「显示更多」按此递增
  const resultBar = document.getElementById('result-bar');
  const resultSummary = document.getElementById('result-summary');
  const resultCats = document.getElementById('result-cats');
  const moreWrap = document.getElementById('result-more-wrap');
  const moreBtn = document.getElementById('result-more');
  let forceResult = false, resultLimit = RESULT_PAGE, resultCat = '';

  // 分类 chips 由 shell.js 渲染在固定顶栏，这里只消费选中状态
  const chips = document.getElementById('chips');
  const urlCat = new URLSearchParams(location.search).get('cat');
  if (urlCat && chips) {
    [...chips.querySelectorAll('.chip')].forEach(c => c.classList.toggle('active', c.dataset.cat === urlCat));
  }
  const q = document.getElementById('search');
  const clear = document.getElementById('search-clear');
  // 从其它页顶栏搜索跳转过来时带 ?q=，先填回搜索框
  const urlQ = new URLSearchParams(location.search).get('q');
  if (urlQ) q.value = urlQ;
  const sf = document.getElementById('source-filter');
  const rf = document.getElementById('region-filter');
  const sort = document.getElementById('sort');
  const storyFoldEl = document.getElementById('story-fold');
  const sections = document.getElementById('sections');
  const titleEl = document.getElementById('section-title');
  [q, sf, rf, sort].forEach(el => el.addEventListener('input', () => {
    forceResult = !!hasQuery(); resultLimit = RESULT_PAGE; resultCat = ''; render();
  }));
  if (storyFoldEl) storyFoldEl.addEventListener('change', () => { resultLimit = RESULT_PAGE; render(); });
  clear.onclick = () => { q.value = ''; forceResult = false; resultLimit = RESULT_PAGE; resultCat = ''; render(); q.focus(); };
  if (moreBtn) moreBtn.addEventListener('click', () => { resultLimit += RESULT_PAGE; render(); });
  if (resultCats) resultCats.addEventListener('click', e => {
    const b = e.target.closest('[data-result-cat]');
    if (!b) return;
    // 结果页细分是「当前结果内按版面过滤」的局部工具，不动顶栏 chip 与 URL：
    // 顶栏分类才是主导航（进入分类页），两套分类各司其职，不互相劫持。
    resultCat = b.dataset.resultCat || '';
    resultLimit = RESULT_PAGE;
    render();
  });

  function hasQuery() {
    return !!(q.value.trim() || sf.value || rf.value || sort.value !== 'score');
  }
  function activeCat() {
    const active = chips.querySelector('.chip.active');
    // 顶栏分类条异步加载时先读 URL，避免「已高亮但没生效」的时序差
    return active ? active.dataset.cat
      : (new URLSearchParams(location.search).get('cat') || '全部');
  }

  /* 板块化头版：按分类分块，三栏排布，每块内几条横排图文条目 */
  function renderBoards() {
    const used = new Set(primaries.slice(0, 2).map(i => i.story_id || i.link));
    const byCat = new Map(), catTotal = new Map();
    items.forEach(i => catTotal.set(i.category, (catTotal.get(i.category) || 0) + 1));
    items.forEach(i => {
      if (i.is_primary === false) return;        // 同题只占一个版位，不删稿
      if (used.has(i.story_id || i.link)) return; // 头条/次条不重复占版面
      if (!byCat.has(i.category)) byCat.set(i.category, []);
      byCat.get(i.category).push(i);
    });
    // 板块内当日优先，再按重要度；只调整分组内顺序，不动全局 items 顺序
    // （分类页、检索结果、连读队列都依赖全局顺序，不能被版面编排带偏）。
    byCat.forEach(g => g.sort((a, b) => freshRank(b) - freshRank(a)
      || b.score - a.score || b.published.localeCompare(a.published)));
    const cats = [...CAT_ORDER.filter(c => byCat.has(c)),
      ...[...byCat.keys()].filter(c => !CAT_ORDER.includes(c))];
    sections.innerHTML = cats.map(c => {
      const group = byCat.get(c);
      const shown = group.slice(0, PER_BOARD);
      const yday = shown.filter(i => freshTag(i) === 'yesterday').length;
      return `<section class="board" id="sec-${esc(c)}">
        <div class="board-head">
          <span class="board-label">${esc(c)}</span>
          <span class="board-count">${group.length} 个事件 · ${catTotal.get(c) || group.length} 条${yday ? ` · 含 ${yday} 条昨日要闻` : ''}</span>
          <button class="board-more" data-board-cat="${esc(c)}">查看该版全部 →</button>
        </div>
        <div class="board-body">${shown.map(boardItemHTML).join('')}</div>
      </section>`;
    }).join('');
    return cats.length;
  }

  function scrollToBoard(cat) {
    if (cat === '全部') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById('sec-' + cat);
    if (!el) return;
    sections.querySelectorAll('.board.focus').forEach(x => x.classList.remove('focus'));
    el.classList.add('focus');
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  /* 进入分类：顶栏 chip、URL、结果渲染、滚动位置四处必须一次同步。
     「全部」退出分类回到各版要目。activeCat() 是唯一分类维度，
     结果页的「按版面细分」在分类导航态隐藏，避免两套分类互相打架。 */
  function enterCat(cat) {
    const topCat = cat || '全部';
    if (window.__shell?.setActive) window.__shell.setActive(topCat, true);
    else chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.cat === topCat));
    const u = new URL(location.href);
    if (topCat === '全部') u.searchParams.delete('cat'); else u.searchParams.set('cat', topCat);
    try { history.replaceState(null, '', u); } catch (err) { /* file:// 下忽略 */ }
    resultCat = ''; resultLimit = RESULT_PAGE; forceResult = false;
    render();
    if (topCat === '全部') window.scrollTo({ top: 0, behavior: 'smooth' });
    else list.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  window.addEventListener('news:cat', e => enterCat(e.detail || '全部'));

  // 板块「查看该版全部」→ 与点顶栏分类完全同一条路径（含 URL 与滚动）
  sections.addEventListener('click', e => {
    const b = e.target.closest('[data-board-cat]');
    if (!b) return;
    enterCat(b.dataset.boardCat);
  });

  /* —— 同题角标：就地展开各家报道（标题 + 来源 + 原文链接），不复制正文 —— */
  function peersHTML(sid, curLink) {
    const arr = (storyMap.get(sid) || []).filter(p => p.link !== curLink);
    if (!arr.length) return '<p class="story-peers-note">该簇暂无其它报道。</p>';
    // 窄栏里标题会被省略号截掉，数量交给角标与行数体现，这里只留版名
    return `<div class="story-peers-inline-head">同题报道 · ${arr.length} 家</div>` +
      arr.map(p => {
        const local = p.article ? `./${p.article}` : p.link;
        return `<div class="peer-row"><a href="${esc(local)}">${esc(p.title)}</a>` +
          `<span class="peer-source">${esc(p.source)}</span>` +
          `<a class="peer-origin" href="${esc(p.link)}" rel="noopener">原文 ↗</a></div>`;
      }).join('') +
      '<p class="story-peers-note">仅列标题、来源与原文链接，观点与表述以原文为准。</p>';
  }
  function onStoryBadge(e) {
    const b = e.target.closest('.story-badge');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    // 展开块放进卡片内部，避免破坏 grid / multi-column 布局
    const card = b.closest('.entry, .bitem, .lead-main, .lead-side');
    if (!card) return;
    const old = card.querySelector('.story-peers-inline');
    if (old) {
      old.remove(); b.setAttribute('aria-expanded', 'false'); b.classList.remove('open');
      return;
    }
    const div = document.createElement('div');
    div.className = 'story-peers-inline';
    div.innerHTML = peersHTML(b.dataset.story || '', b.dataset.cur || '');
    card.appendChild(div);
    b.setAttribute('aria-expanded', 'true'); b.classList.add('open');
  }
  sections.addEventListener('click', onStoryBadge);
  list.addEventListener('click', onStoryBadge);
  document.getElementById('lead-section').addEventListener('click', onStoryBadge);

  function render() {
    const cat = activeCat();
    const kw = q.value.trim().toLowerCase();
    const mode = sort.value;
    // 顶栏选了具体分类 = 进入该分类结果页；「全部」且无其它条件 = 各版要目
    const catNav = cat !== '全部';
    ENTRY_CAT = catNav ? cat : '';
    const isResult = catNav || forceResult || hasQuery();
    sections.classList.toggle('hidden', isResult);
    list.classList.toggle('hidden', !isResult);
    // 检索/筛选结果视图里，头版头条与次条和当前条件无关，不该一直挂在结果上方占首屏
    const leadSection = document.getElementById('lead-section');
    if (leadSection) leadSection.classList.toggle('hidden', isResult);
    titleEl.textContent = catNav ? `「${cat}」版` : isResult ? '检索结果' : '各版要目';
    clear.classList.toggle('hidden', !q.value);
    if (storyFoldEl) storyFoldEl.classList.toggle('hidden', !isResult);
    if (resultBar) resultBar.classList.toggle('hidden', !isResult);
    if (moreWrap) moreWrap.classList.add('hidden');

    if (!isResult) {
      const n = renderBoards();
      document.getElementById('list-meta').textContent =
        cat === '全部' ? `本期 ${storyCount} 个事件 / ${items.length} 条 · ${n} 个版面`
          : `本期 ${storyCount} 个事件 / ${items.length} 条 · 定位「${cat}」版`;
      document.getElementById('empty').classList.add('hidden');
      // 回到各版要目时清掉结果条残留，避免下次进结果视图前读到上一版摘要
      if (resultSummary) resultSummary.textContent = '';
      if (resultCats) { resultCats.innerHTML = ''; resultCats.classList.add('hidden'); }
      return;
    }

    // 顶栏分类是主过滤维度：在分类结果页里检索/筛选就限定在该版内，
    // 不再因输入检索词就偷偷跳回全站，避免「明明在国际版却搜出别版内容」。
    const filterCat = catNav ? cat : '全部';
    const out = items.filter(i => {
      if (filterCat !== '全部' && i.category !== filterCat) return false;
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
    const fold = !storyFoldEl || storyFoldEl.value !== 'all';
    const folded = fold ? foldStories(out) : out;
    const hiddenPeers = out.length - folded.length;
    // 按版面细分只作用于已经折叠/排序好的候选，不改变命中统计口径
    const pool = resultCat ? folded.filter(i => i.category === resultCat) : folded;
    const visible = pool.slice(0, resultLimit);
    list.innerHTML = visible.map(i => entryHTML(i, kw, parMap)).join('');

    // 结果摘要条：先给出命中构成，再给可点的版面细分，避免一屏平铺上百条
    const catTicks = new Map();
    folded.forEach(i => catTicks.set(i.category, (catTicks.get(i.category) || 0) + 1));
    const catList = [...CAT_ORDER.filter(c => catTicks.has(c)),
      ...[...catTicks.keys()].filter(c => !CAT_ORDER.includes(c))];
    if (resultSummary) {
      const parts = [catNav ? `「${cat}」版 · ${out.length} 条`
        : kw ? `「${q.value.trim()}」命中 ${out.length} 条` : `筛选命中 ${out.length} 条`];
      if (!catNav && catTicks.size > 1) parts.push(`${catTicks.size} 个版面`);
      if (fold && hiddenPeers) parts.push(`${hiddenPeers} 条同题已折叠`);
      parts.push(`按${mode === 'time' ? '时间' : mode === 'source' ? '来源' : '重要度'}编排`);
      resultSummary.textContent = parts.join(' · ');
    }
    if (resultCats) {
      // 分类导航态下整页已是该版，再给「按版面细分」是重复控件，隐藏它
      resultCats.classList.toggle('hidden', catNav || catList.length < 2);
      resultCats.innerHTML = `<button type="button" data-result-cat="" class="result-cat${resultCat ? '' : ' on'}">全部 ${folded.length}</button>` +
        catList.map(c => `<button type="button" data-result-cat="${esc(c)}" class="result-cat${resultCat === c ? ' on' : ''}">${esc(c)} ${catTicks.get(c)}</button>`).join('');
    }
    const rest = pool.length - visible.length;
    if (moreWrap && moreBtn && rest > 0) {
      moreBtn.textContent = `显示更多（还有 ${rest} 条）`;
      moreWrap.classList.remove('hidden');
    }

    const hit = (kw ? ` · 「${q.value.trim()}」命中 ${out.length} 条` : '')
      + (fold && hiddenPeers ? ` · 另有 ${hiddenPeers} 条同题报道已折叠` : '');
    document.getElementById('list-meta').textContent =
      `本期 ${storyCount} 个事件 / ${items.length} 条 · 显示 ${visible.length} / ${pool.length} 条 · 按${mode === 'time' ? '时间' : mode === 'source' ? '来源' : '重要度'}编排${hit}`;
    document.getElementById('empty').classList.toggle('hidden', visible.length !== 0);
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
    if (storyFoldEl) storyFoldEl.value = 'fold';
    forceResult = false; resultLimit = RESULT_PAGE; resultCat = '';
    chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.cat === '全部'));
    const u = new URL(location.href);
    u.searchParams.delete('cat');
    try { history.replaceState(null, '', u); } catch (e) { /* 忽略 */ }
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
        forceResult: forceResult, resultCat: resultCat, resultLimit: resultLimit,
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
    sort.value = s.sort || 'score'; forceResult = !!s.forceResult;
    resultCat = s.resultCat || ''; resultLimit = s.resultLimit || RESULT_PAGE;
    chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.cat === (s.cat || '全部')));
    render();
    if (s.y > 0) {
      // 等列表渲染完再滚，避免文档高度还没撑起来
      const raf = window.requestAnimationFrame || (fn => setTimeout(fn, 16));
      raf(() => raf(() => window.scrollTo(0, s.y)));
    }
  }

  // 直达参数（顶栏分类跳转、分享链接、其它页搜索带 ?q=）必须优先于会话状态：
  // 否则点进详情页再打开 ?cat=国际，会被上次存的旧分类覆盖，看起来像「切换没生效」。
  const params = new URLSearchParams(location.search);
  const hasDirect = params.has('cat') || params.has('q');
  if (!hasDirect && sessionStorage.getItem(STATE_KEY)) {
    restoreState();
  } else {
    const directCat = params.get('cat');
    if (directCat && directCat !== '全部') {
      if (window.__shell?.setActive) window.__shell.setActive(directCat, true);
      else chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.cat === directCat));
    }
    resultCat = '';
    render();   // activeCat() 已是该分类，自然进入分类结果页
    if (directCat && directCat !== '全部')
      list.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}

initIndex();
