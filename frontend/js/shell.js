/*
 * 全站壳层：固定顶栏的滚动状态、页面阅读进度条、回到顶部按钮。
 * 依赖 CSS 里的 #site-bar / #scroll-progress-bar / #to-top，不改动任何页面内容。
 */
(function () {
  'use strict';

  const reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const bar = document.getElementById('site-bar');
  const progress = document.getElementById('scroll-progress-bar');

  // 回到顶部按钮：动态创建，避免四个页面各写一份
  const top = document.createElement('button');
  top.id = 'to-top';
  top.className = 'to-top hidden';
  top.type = 'button';
  top.setAttribute('aria-label', '回到顶部');
  top.setAttribute('title', '回到顶部');
  top.innerHTML = '<span aria-hidden="true">↑</span><em>顶部</em>';
  document.body.appendChild(top);

  function scrollTop() {
    return window.pageYOffset || document.documentElement.scrollTop || 0;
  }
  function maxScroll() {
    return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }
  function update() {
    const y = scrollTop();
    const pct = Math.min(100, Math.max(0, Math.round(y / maxScroll() * 100)));
    if (progress) progress.style.width = pct + '%';
    top.classList.toggle('hidden', y < 400);
    document.body.classList.toggle('scrolled', y > 20);
  }

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    (window.requestAnimationFrame || (fn => setTimeout(fn, 16)))(() => {
      update(); ticking = false;
    });
  }, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  // 详情页/头版的 JS 渲染会改变文档高度，再算一次
  window.addEventListener('load', update);
  setTimeout(update, 300);

  function goTop() {
    try {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    } catch (e) {
      window.scrollTo(0, 0);
    }
    // 顶部若有搜索框，不自动聚焦，避免手机端弹出键盘
  }
  top.addEventListener('click', goTop);
  document.addEventListener('keydown', e => {
    if (e.key === 'Home' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
      e.preventDefault(); goTop();
    }
  });

  /* —— 顶栏分类条：PC / 手机 / 详情页共用，点分类即筛选 —— */
  const chips = document.getElementById('chips');
  const catBar = document.getElementById('cat-bar');
  const inArticle = location.pathname.includes('/article/');
  const base = inArticle ? '../' : './';
  const FALLBACK_CATS = ['时政', '国际', '财经', '科技', '科学', '军事', '社会', '体育', '文化'];
  const curCat = new URLSearchParams(location.search).get('cat') || '全部';

  function setActive(cat, scrollChip = false) {
    if (!chips) return;
    chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.cat === cat));
    const el = chips.querySelector('.chip.active');
    // 不用 el.scrollIntoView：它会连带滚动 document，与「定位到版面 / 结果列表」
    // 的 smooth 滚动互相打架，表现为点了分类却停在顶栏附近。只在分类条容器内横向滚。
    if (el && scrollChip && chips.scrollWidth > chips.clientWidth) {
      const l = el.offsetLeft, r = l + el.offsetWidth;
      if (l < chips.scrollLeft) chips.scrollLeft = Math.max(0, l - 8);
      else if (r > chips.scrollLeft + chips.clientWidth)
        chips.scrollLeft = r - chips.clientWidth + 8;
    }
  }
  function isFront() { return !!document.getElementById('list'); }

  function buildCats(cats) {
    if (!chips) return;
    chips.innerHTML = ['全部', ...cats].map(c =>
      `<button class="chip" data-cat="${c.replace(/[&<>"']/g, m =>
        ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}">${c}</button>`).join('');
    // 本期零条目的类目不出现在分类条里；URL 若还带着这个 ?cat=，回落到「全部」
    // 并通知头版重排，避免「高亮了一个不存在的版」或落到空结果页。
    const wanted = curCat;
    if (wanted !== '全部' && !cats.includes(wanted)) {
      setActive('全部');
      if (isFront()) {
        const u = new URL(location.href);
        u.searchParams.delete('cat');
        try { history.replaceState(null, '', u); } catch (err) { /* file:// 下忽略 */ }
        window.dispatchEvent(new CustomEvent('news:cat', { detail: '全部' }));
      }
    } else {
      setActive(wanted, true);
    }
    // 用 onclick 而非 addEventListener：buildCats 可被重复调用（测试/热更新），不能重复绑定
    chips.onclick = e => {
      const b = e.target.closest('.chip');
      if (!b) return;
      const cat = b.dataset.cat;
      setActive(cat, true);
      if (isFront()) {
        // 头版原地筛选，写进 URL 便于分享/刷新保持，不触发页面重载
        const u = new URL(location.href);
        if (cat === '全部') u.searchParams.delete('cat'); else u.searchParams.set('cat', cat);
        try { history.replaceState(null, '', u); } catch (err) { /* file:// 下忽略 */ }
        window.dispatchEvent(new CustomEvent('news:cat', { detail: cat }));
      } else {
        // 往期 / 刊例 / 详情页：回头版并带上分类
        const q = cat === '全部' ? '' : '?cat=' + encodeURIComponent(cat);
        location.href = base + 'index.html' + q;
      }
    };
  }

  /* —— 手机端菜单面板：导航与偏好不再和搜索框抢宽度 —— */
  const navToggle = document.getElementById('nav-toggle');
  const navPanel = document.getElementById('nav-panel');
  function setNav(open) {
    if (!navPanel) return;
    navPanel.classList.toggle('open', open);
    document.body.classList.toggle('nav-open', open);
    if (navToggle) {
      navToggle.setAttribute('aria-expanded', String(open));
      navToggle.setAttribute('aria-label', open ? '收起菜单' : '展开菜单');
      navToggle.textContent = open ? '×' : '☰';
    }
  }
  if (navToggle) navToggle.addEventListener('click', () => {
    setNav(!navPanel.classList.contains('open'));
  });
  document.addEventListener('click', e => {
    if (document.body.classList.contains('nav-open') &&
        !e.target.closest('#nav-panel') && !e.target.closest('#nav-toggle')) setNav(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('nav-open')) setNav(false);
  });

  /* —— 顶栏检索：头版原地检索，其它页回车回头版并带 ?q= —— */
  const search = document.getElementById('search');
  const searchClear = document.getElementById('search-clear');
  if (search) {
    const sync = () => { if (searchClear) searchClear.classList.toggle('hidden', !search.value); };
    sync();
    search.addEventListener('input', sync);
    if (searchClear) searchClear.addEventListener('click', () => {
      search.value = ''; sync();
      search.dispatchEvent(new Event('input', { bubbles: true }));
      search.focus();
    });
    function submitSearch() {
      const kw = search.value.trim();
      if (isFront()) {
        // 头版由 main.js 实时检索，这里只把关键词写进 URL 便于分享
        const u = new URL(location.href);
        if (kw) u.searchParams.set('q', kw); else u.searchParams.delete('q');
        try { history.replaceState(null, '', u); } catch (err) { /* file:// 下忽略 */ }
        window.dispatchEvent(new CustomEvent('news:search', { detail: kw }));
      } else {
        const q = kw ? '?q=' + encodeURIComponent(kw) : '';
        location.href = base + 'index.html' + q;
      }
    }
    search.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitSearch(); }
      else if (e.key === 'Escape') { search.value = ''; sync(); search.blur(); }
    });
    // 非头版页面用放大镜按钮提交（头版交给 main.js 实时筛选）
    if (!isFront()) {
      const go = document.createElement('button');
      go.className = 'search-go';
      go.type = 'button';
      go.setAttribute('aria-label', '检索');
      go.textContent = '⌕';
      go.addEventListener('click', submitSearch);
      search.parentElement.classList.add('has-go');
      search.parentElement.appendChild(go);
    }
  }

  (async function loadCats() {
    // 固定展示全类目（导航稳定、可预期），再补上数据里出现的额外分类
    // 只列本期实际有条目（或簇代表）的类目：零条目的版名不再占分类条位置。
    // 顺序以固定 9 类为基准，news.json 里出现的新类目追加在后。
    let cats = [...FALLBACK_CATS];
    try {
      const r = await fetch(base + 'data/news.json', { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        const present = new Set((d.items || []).map(i => i.category).filter(Boolean));
        if (present.size) {
          cats = [...FALLBACK_CATS.filter(c => present.has(c)),
                  ...[...present].filter(c => !FALLBACK_CATS.includes(c))];
        }
      }
    } catch (e) { /* 读不到 news.json 时用内置分类全显兜底 */ }
    buildCats(cats);
    if (catBar) catBar.classList.add('ready');
  })();

  window.__shell = { update, goTop, setActive, buildCats, isFront,
    get progress() { return progress; }, get topButton() { return top; } };
})();
