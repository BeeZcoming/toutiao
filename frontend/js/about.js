/*
 * 刊例页右侧「本期速览」：只读本期已发布的 JSON，不新增任何数据文件或后端。
 * 复用 main.js 的全局 getJSON / esc；数据不可用时留静态入口，不白屏、不报错。
 */
(async function () {
  'use strict';
  const box = document.getElementById('prose-side-body');
  if (!box) return;

  const get = typeof window.getJSON === 'function'
    ? window.getJSON
    : async p => { const r = await fetch(p, { cache: 'no-store' });
                   if (!r.ok) throw new Error(p + ' -> HTTP ' + r.status); return r.json(); };
  const safe = p => get(p).catch(() => null);
  const [news, health, archive] = await Promise.all([
    safe('./data/news.json'), safe('./data/health.json'), safe('./data/archive.json'),
  ]);

  if (!news || !news.items) {
    box.innerHTML = '<p class="side-note">本期数据暂不可用，可前往「源存活报告」查看。</p>';
    return;
  }

  const items = news.items || [];
  const stories = news.stories || items.filter(i => i.is_primary !== false).length;
  const parts = [];

  const dt = new Date(news.generated_at || Date.now());
  let date = news.date || '';
  try {
    date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai',
      year: 'numeric', month: 'long', day: 'numeric' }).format(dt);
  } catch (e) { /* 用 news.date 兜底 */ }

  parts.push(row('本期', `${date} 第 ${news.date ? news.date.replace(/-/g, '') : '—'} 期`));
  parts.push(row('条目 / 事件', `${items.length} 条 · ${stories} 个事件`));
  if (news.demo) parts.push(row('数据形态', '演示样张（非真实抓取）'));
  if (news.stale) parts.push(row('提示', '本次抓取为空，沿用上次归档'));
  // 与头版同一口径：6h 以上给中性时效，12h 以上才提示可能未更新
  const since = Math.max(0, (Date.now() - dt.getTime()) / 3600000);
  if (since > 6) parts.push(row('编印时效',
    `距今 ${Math.floor(since)} 小时${since > 12 ? ' · 本期可能尚未更新' : ''}`));
  const fresh = (health && health.freshness) || {};
  if (fresh.today_count != null)
    parts.push(row('当日收录', `${fresh.today_count} 条 · 头版回补约 ${fresh.backfilled ?? '—'} 位`));
  if (fresh.headline_window_hours)
    parts.push(row('头版新鲜度', `${fresh.headline_window_hours} 小时窗口 · ${fresh.headline_eligible ?? '—'} 篇候选`));
  if (health) {
    parts.push(row('源存活', `ok ${health.ok || 0} / ${health.total_sources || 0}` +
      (health.failed ? ` · failed ${health.failed}` : '')));
    const c = health.content || {};
    if (c.requested) parts.push(row('正文抓取', `${c.ok || 0} / ${c.requested} 篇` +
      (c.skipped ? ` · 按配置跳过 ${c.skipped}` : '')));
    const a = health.archive || {};
    if (a.archived_articles) parts.push(row('可回读正文', `${a.archived_articles} 篇（存档 + 缓存）`));
  }
  if (archive && archive.dates && archive.dates.length)
    parts.push(row('往期合订', `${archive.dates.length} 期 · 索引 ${archive.retained_days || 180} 天`));

  // 版面分布：和头版板块口径一致，只作展示，不改写任何条目
  const ticks = new Map();
  items.forEach(i => { const c = i.category; if (c) ticks.set(c, (ticks.get(c) || 0) + 1); });
  const sorted = [...ticks].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = sorted.length ? sorted[0][1] : 1;
  if (sorted.length) {
    parts.push('<div class="side-subhead">版面分布</div>');
    parts.push(sorted.map(([c, n]) =>
      `<div class="side-stat"><span class="side-stat-name">${esc(c)}</span>` +
      `<span class="side-stat-bar"><i style="width:${Math.round(n / max * 100)}%"></i></span>` +
      `<span class="side-stat-num">${n}</span></div>`).join(''));
  }

  box.innerHTML = parts.join('');
})();

function row(k, v) {
  return `<div class="side-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`;
}
