/* 往期目录：日期列表 + 当日条目 */
(async function () {
  const ul = document.getElementById('date-list');
  if (!ul) return;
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
        const box = document.getElementById('archive-body');
        box.innerHTML = '<p class="muted">调阅中…</p>';
        try {
          const day = await getJSON(`./data/daily/${d}.json`);
          box.innerHTML = (day.items || []).map(entryHTML).join('') || '<p class="muted">当日无条目。</p>';
        } catch (e) { box.innerHTML = `<p class="muted">调阅失败：${esc(e.message)}</p>`; }
      };
      ul.appendChild(li);
      if (idx === 0) li.click();
    });
  } catch (e) {
    ul.innerHTML = `<li>目录加载失败：${esc(e.message)}</li>`;
  }
})();
