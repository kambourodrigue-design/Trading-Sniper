/* Lucide — navigation unifiée et transitions fiables.
   L'onglet actif est déterminé par l'URL, jamais par une valeur copiée dans chaque page. */
(function () {
  'use strict';
  var nav = document.querySelector('.lx-nav');
  if (!nav) return;

  var items = Array.prototype.slice.call(nav.querySelectorAll('.lx-item'));
  var path = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  var groups = {
    0: ['/'],
    1: ['/scanner.html', '/multi-timeframe.html', '/history.html',
        '/performance.html', '/academy.html', '/backtest-report.html',
        '/backtest-replay.html'],
    2: ['/subscription.html'],
    3: ['/dashboard.html'],
    4: ['/admin.html', '/admin']
  };
  var current = 0;
  Object.keys(groups).some(function (key) {
    if (groups[key].indexOf(path) !== -1) {
      current = Number(key);
      return true;
    }
    return false;
  });

  nav.style.setProperty('--i', String(current));
  items.forEach(function (item, index) {
    if (index === current) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });

  /* N'anime que les navigations réellement déclenchées depuis cette barre.
     Évite les positions résiduelles après une ouverture directe ou un rechargement. */
  var from = null;
  try {
    var stored = sessionStorage.getItem('lx_nav_from');
    if (stored !== null) {
      var parsed = Number(stored);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < items.length) from = parsed;
      sessionStorage.removeItem('lx_nav_from');
    }
  } catch (e) {}

  var reduce = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && from !== null && from !== current && nav.querySelector('.lx-pill')) {
    var pill = nav.querySelector('.lx-pill');
    nav.style.setProperty('--i', String(from));
    pill.style.transition = 'none';
    void pill.offsetWidth;
    requestAnimationFrame(function () {
      pill.style.transition = '';
      nav.style.setProperty('--i', String(current));
    });
  }

  items.forEach(function (item) {
    item.addEventListener('click', function () {
      var href = item.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;
      try { sessionStorage.setItem('lx_nav_from', String(current)); } catch (e) {}
    });
  });

  /* Conserve une navigation native : aucun routeur artificiel, aucun rechargement AJAX.
     Le navigateur garde ainsi son historique, ses URL et le comportement Retour. */
})();