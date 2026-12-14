/* 共用：夜读模式 + 工具函数 + 条目渲染 */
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

/* 报纸式条目：标题链接到本站文章页，原文链接单独保留 */
function entryHTML(it) {
  const local = it.article ? `./${it.article}` : it.link;
  return `<article class="entry">
    <h3><a href="${esc(local)}">${esc(it.title)}</a></h3>
    ${it.summary ? `<p class="summary">${esc(it.summary)}</p>` : ''}
    <div class="entry-foot">
      <span class="source">${esc(it.source)}</span>
      <span class="badge">${esc(it.category)}</span>
      <span>${esc(it.region || '')}</span>
      <span>${esc(bjTime(it.published))}</span>
      <span class="score">★ ${esc(it.score)}</span>
    </div>
    <a class="read-link" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">看原文 ↗</a>
  </article>`;
}

async function initIndex() {
  const list = document.getElementById('list');
  if (!list) return;
  let data, health;
  try {
    [data, health] = await Promise.all([
      getJSON('./data/news.json'), getJSON('./data/health.json').catch(() => null)
    ]);
  } catch (e) {
    document.getElementById('list-meta').textContent = '数据加载失败：' + e.message;
    return;
  }
  const items = data.items || [];
  const sources = [...new Set(items.map(i => i.source))].sort();
  const regions = [...new Set(items.map(i => i.region).filter(Boolean))].sort();
  const cats = [...new Set(items.map(i => i.category))];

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
  const sf = document.getElementById('source-filter');
  const rf = document.getElementById('region-filter');
  const sort = document.getElementById('sort');
  [q, sf, rf, sort].forEach(el => el.addEventListener('input', render));

  function render() {
    const active = chips.querySelector('.chip.active');
    const cat = active ? active.dataset.cat : '全部';
    const kw = q.value.trim().toLowerCase();
    let out = items.filter(i =>
      (cat === '全部' || i.category === cat) &&
      (!sf.value || i.source === sf.value) &&
      (!rf.value || i.region === rf.value) &&
      (!kw || (i.title + ' ' + (i.summary || '') + ' ' + i.source).toLowerCase().includes(kw))
    );
    const mode = sort.value;
    out.sort((a, b) => mode === 'time' ? b.published.localeCompare(a.published)
      : mode === 'source' ? a.source.localeCompare(b.source, 'zh') || b.score - a.score
      : b.score - a.score);
    list.innerHTML = out.map(entryHTML).join('');
    document.getElementById('list-meta').textContent =
      `本期 ${items.length} 条 · 显示 ${out.length} 条 · 按${mode === 'time' ? '时间' : mode === 'source' ? '来源' : '重要度'}编排`;
    document.getElementById('empty').classList.toggle('hidden', out.length !== 0);
  }
  render();
}

initIndex();
