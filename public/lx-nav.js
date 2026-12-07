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

    /* Retour visuel immédiat : la pastille glisse dès le toucher (pointerdown), sans attendre le chargement de la page */
    var optimistic = false;
    function paint(n) {
      nav.style.setProperty('--i', String(n));
      items.forEach(function (it, k) {
        if (k === n) it.setAttribute('aria-current', 'page'); else it.removeAttribute('aria-current');
      });
    }
    function isInternal(item) {
      var href = item.getAttribute('href');
      return !!href && href.charAt(0) !== '#' && item.target !== '_blank' && !item.hasAttribute('download');
    }
    items.forEach(function (item, i) {
      item.addEventListener('pointerdown', function (e) {
        if ((e.button && e.button > 0) || !isInternal(item) || i === index) return;
        optimistic = true;
        paint(i);
      }, { passive: true });
      item.addEventListener('pointercancel', function () {
        if (optimistic) { optimistic = false; paint(index); }
      }, { passive: true });
      item.addEventListener('click', function () {
        if (!isInternal(item)) return;
        /* si la pastille a déjà bougé, la page suivante ne rejoue pas l'animation */
        try { sessionStorage.setItem('lx_nav_from', String(optimistic ? i : index)); } catch (e) {}
      });
    });
    /* Si le navigateur restaure cette page depuis le cache (bouton Retour), on remet l'état réel */
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) { optimistic = false; paint(index); } });
  }

  /* ---------- Navigation instantanée ----------
     Chrome/Edge/Android : Speculation Rules (pages du menu préchargées, puis pré-rendues au survol/toucher).
     Autres navigateurs : <link rel="prefetch"> au toucher/survol. Aucun appel API ni donnée modifiée. */
  function speedUp() {
    var sel = '.lx-nav a.lx-item[href]';
    var canSpec = false;
    try { canSpec = !!(window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')); } catch (e) {}
    if (canSpec) {
      if (document.querySelector('script[type="speculationrules"]')) return;
      var sr = document.createElement('script');
      sr.type = 'speculationrules';
      sr.textContent = JSON.stringify({
        prefetch: [{ where: { selector_matches: sel }, eagerness: 'eager' }],
        prerender: [{ where: { selector_matches: sel }, eagerness: 'moderate' }]
      });
      document.head.appendChild(sr);
      return;
    }
    var done = {};
    function hint(a) {
      var href = a && a.href;
      if (!href || done[href] || a.origin !== location.origin || a.pathname === location.pathname) return;
      done[href] = 1;
      var l = document.createElement('link');
      l.rel = 'prefetch'; l.href = href; l.as = 'document';
      document.head.appendChild(l);
    }
    var links = [].slice.call(document.querySelectorAll(sel));
    links.forEach(function (a) {
      ['pointerdown', 'touchstart', 'mouseover', 'focus'].forEach(function (t) {
        a.addEventListener(t, function () { hint(a); }, { passive: true, once: true });
      });
    });
    var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 1200); };
    idle(function () { links.forEach(hint); });
  }

  /* Page pré-rendue en arrière-plan : on attend son activation pour initialiser (animation de pastille correcte) */
  function start() {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(); speedUp(); }, { once: true });
    else { init(); speedUp(); }
  }
  if (document.prerendering) document.addEventListener('prerenderingchange', start, { once: true });
  else start();
})();
