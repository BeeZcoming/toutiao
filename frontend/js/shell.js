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

  window.__shell = { update, goTop, get progress() { return progress; }, get topButton() { return top; } };
})();
