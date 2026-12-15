/* 往期目录：日期列表 + 当日按版面分组的条目（每版限量 + 展开更多） */
(async function () {
  const ul = document.getElementById('date-list');
  if (!ul) return;

  const CAT_ORDER = ['时政', '国际', '财经', '科技', '科学', '军事', '社会', '体育', '文化'];
  const PER_BOARD = 8;   // 每版首屏条数，避免 252 条一次性撑出几万像素的长页
  const box = document.getElementById('archive-body');
  let currentOpen = new Set();   // 已展开的版名，切换日期时清空

  function renderDay(day, d) {
    const arr = day.items || [];
    if (!arr.length) { box.innerHTML = '<p class="muted">当日无条目。</p>'; return; }
    const byCat = new Map();
    arr.forEach(i => {
      const c = i.category || '其他';
      if (!byCat.has(c)) byCat.set(c, []);
      byCat.get(c).push(i);
    });
    const cats = [...CAT_ORDER.filter(c => byCat.has(c)),
      ...[...byCat.keys()].filter(c => !CAT_ORDER.includes(c))];
    box.innerHTML =
      `<div class="archive-day-head">${esc(d)} 合订 · 共 ${arr.length} 条 / ${cats.length} 个版面 · 每版先列 ${PER_BOARD} 条</div>` +
      cats.map(c => {
        const group = byCat.get(c), rest = group.length - PER_BOARD;
        const open = currentOpen.has(c);
        const shown = open ? group : group.slice(0, PER_BOARD);
        return `<section class="board archive-board">
          <div class="board-head">
            <span class="board-label">${esc(c)}</span>
            <span class="board-count">${group.length} 条</span>
            ${rest > 0 ? `<button class="board-more" type="button" data-archive-more="${esc(c)}">${open ? '收起' : `展开该版剩余 ${rest} 条`} →</button>` : ''}
          </div>
          <div class="archive-board-body">${shown.map(it => entryHTML(it, '', null, true)).join('')}</div>
        </section>`;
      }).join('');
  }

  box.addEventListener('click', e => {
    const b = e.target.closest('[data-archive-more]');
    if (!b || !box.dataset.date) return;
    const c = b.dataset.archiveMore;
    if (currentOpen.has(c)) currentOpen.delete(c); else currentOpen.add(c);
    // 只重绘当前日期，不重新请求（day 数据缓存在 dataset 上不稳定，直接复用内存缓存）
    renderDay(dayCache.get(box.dataset.date), box.dataset.date);
  });

  const dayCache = new Map();
  try {
    const arch = await getJSON('./data/archive.json');
    const dates = arch.dates || [];
    if (!dates.length) { ul.innerHTML = '<li>暂无往期</li>'; return; }
    dates.forEach((d, idx) => {
      const li = document.createElement('li');
      li.textContent = d;
      li.onclick = async () => {
        ul.querySelectorAll('li').forEach(x => x.classList.remove('active'));
        li.classList.add('active');
        box.dataset.date = d;
        currentOpen = new Set();
        if (dayCache.has(d)) { renderDay(dayCache.get(d), d); return; }
        box.innerHTML = '<p class="muted">调阅中…</p>';
        try {
          const day = await getJSON(`./data/daily/${d}.json`);
          dayCache.set(d, day);
          if (box.dataset.date === d) renderDay(day, d);
        } catch (e) { box.innerHTML = `<p class="muted">调阅失败：${esc(e.message)}</p>`; }
      };
      ul.appendChild(li);
      if (idx === 0) li.click();
    });
  } catch (e) {
    ul.innerHTML = `<li>目录加载失败：${esc(e.message)}</li>`;
  }
})();
