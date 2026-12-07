/* Lucide — navigation principale robuste (liens réels, nombre d'onglets dynamique). */
(function () {
  'use strict';
  function init() {
    var nav = document.querySelector('.lx-nav');
    if (!nav) return;
    var items = Array.prototype.slice.call(nav.querySelectorAll('a.lx-item[href]'));
    if (!items.length) return;

    function cleanPath(value) {
      try { value = new URL(value, window.location.origin).pathname; } catch (e) {}
      value = String(value || '/').split('?')[0].split('#')[0];
      value = value.replace(/\/{2,}/g, '/').replace(/\/index\.html$/, '/').replace(/\.html$/, '');
      return value.replace(/\/$/, '') || '/';
    }
    var currentPath = cleanPath(window.location.pathname);
    var index = items.findIndex(function (item) { return cleanPath(item.getAttribute('href')) === currentPath; });
    // Les pages secondaires de la rubrique Fonctions conservent l'onglet Fonctions actif.
    if (index < 0) {
      var functionsIndex = items.findIndex(function (item) { return cleanPath(item.getAttribute('href')) === '/scanner'; });
      index = functionsIndex >= 0 ? functionsIndex : 0;
    }

    nav.style.setProperty('--lx-count', String(items.length));
    nav.style.setProperty('--i', String(index));
    items.forEach(function (item, i) {
      if (i === index) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });

    var previous = null;
    try {
      var stored = sessionStorage.getItem('lx_nav_from');
      sessionStorage.removeItem('lx_nav_from');
      if (stored !== null && /^\d+$/.test(stored)) {
        var n = Number(stored);
        if (n >= 0 && n < items.length) previous = n;
      }
    } catch (e) {}

    var reduceMotion = false;
    try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    var pill = nav.querySelector('.lx-pill');
    if (!reduceMotion && pill && previous !== null && previous !== index) {
      nav.style.setProperty('--i', String(previous));
      pill.style.transition = 'none';
      void pill.offsetWidth;
      window.requestAnimationFrame(function () {
        pill.style.transition = '';
        nav.style.setProperty('--i', String(index));
      });
    }

    items.forEach(function (item) {
      item.addEventListener('click', function () {
        var href = item.getAttribute('href');
        if (!href || href.charAt(0) === '#' || item.target === '_blank' || item.hasAttribute('download')) return;
        try { sessionStorage.setItem('lx_nav_from', String(index)); } catch (e) {}
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
