/* Lucide — navigation horizontale robuste.
   L'index actif est calculé depuis les liens réellement présents dans la barre,
   sans dépendre d'index codés en dur dans les pages. */
(function () {
  'use strict';
  var nav = document.querySelector('.lx-nav');
  if (!nav) return;
  var items = Array.prototype.slice.call(nav.querySelectorAll('a.lx-item'));
  if (!items.length) return;

  var path = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  if (path === '/index.html') path = '/';
  var featurePages = ['/scanner.html', '/multi-timeframe.html', '/history.html',
    '/performance.html', '/academy.html', '/backtest-report.html', '/backtest-replay.html'];
  var current = items.findIndex(function (item) {
    try {
      var target = new URL(item.getAttribute('href'), window.location.origin).pathname.replace(/\/+$/, '') || '/';
      if (target === '/index.html') target = '/';
      return target === path || (target === '/scanner.html' && featurePages.indexOf(path) !== -1);
    } catch (e) { return false; }
  });
  if (current < 0) current = 0;

  nav.style.setProperty('--lx-count', String(items.length));
  nav.style.setProperty('--i', String(current));
  items.forEach(function (item, index) {
    if (index === current) {
      item.setAttribute('aria-current', 'page');
      item.setAttribute('aria-current-index', String(index));
    } else {
      item.removeAttribute('aria-current');
      item.removeAttribute('aria-current-index');
    }
  });

  var from = null;
  try {
    var stored = sessionStorage.getItem('lx_nav_from_v2');
    if (stored !== null) {
      var parsed = Number(stored);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < items.length) from = parsed;
      sessionStorage.removeItem('lx_nav_from_v2');
    }
  } catch (e) {}

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pill = nav.querySelector('.lx-pill');
  if (!reduce && from !== null && from !== current && pill) {
    nav.style.setProperty('--i', String(from));
    pill.style.transition = 'none';
    void pill.offsetWidth;
    requestAnimationFrame(function () {
      pill.style.transition = '';
      nav.style.setProperty('--i', String(current));
    });
  }

  nav.addEventListener('click', function (event) {
    var item = event.target.closest && event.target.closest('a.lx-item');
    if (!item || !nav.contains(item)) return;
    var index = items.indexOf(item);
    if (index < 0 || item.target === '_blank' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    try { sessionStorage.setItem('lx_nav_from_v2', String(current)); } catch (e) {}
  }, true);
})();
