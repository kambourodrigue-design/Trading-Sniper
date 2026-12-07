/* Lucide Quantum Dock — liens natifs, onglet actif fiable, défilement horizontal tactile. */
(function () {
  'use strict';
  function init() {
    var nav = document.querySelector('.lx-nav');
    if (!nav || nav.dataset.lxReady === '1') return;
    nav.dataset.lxReady = '1';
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
    // Les pages secondaires de la rubrique Fonctions conservent cet onglet actif.
    if (index < 0) {
      index = items.findIndex(function (item) { return cleanPath(item.getAttribute('href')) === '/scanner'; });
      if (index < 0) index = 0;
    }
    items.forEach(function (item, i) {
      if (i === index) {
        item.setAttribute('aria-current', 'page');
        item.setAttribute('aria-label', (item.textContent || '').trim() + ', page actuelle');
      } else {
        item.removeAttribute('aria-current');
        item.removeAttribute('aria-label');
      }
    });

    // Replace l'onglet actif dans la zone visible sans empêcher le geste horizontal manuel.
    var active = items[index];
    if (active && nav.scrollWidth > nav.clientWidth) {
      var target = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
      nav.scrollLeft = Math.max(0, Math.min(target, nav.scrollWidth - nav.clientWidth));
    }

    // Conserve l'indication d'origine de navigation pour compatibilité avec les autres pages.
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
