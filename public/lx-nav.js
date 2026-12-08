/* Lucide — navigation principale (menu du bas).
   v4 « fluide » :
   - le rond noir glisse IMMÉDIATEMENT au toucher (avant même que la page suivante soit chargée) ;
   - la page suivante est préchargée (au repos, au survol et dès le toucher) ;
   - la page d'arrivée s'ouvre avec le rond déjà au bon endroit (aucun saut, aucun clignotement) ;
   - un nouveau toucher sur l'onglet déjà actif remonte simplement en haut de la page. */
(function () {
  'use strict';
  var LEAVE_DELAY = 220; // ms : le temps de voir le rond glisser avant de quitter la page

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

    var reduceMotion = false;
    try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

    nav.style.setProperty('--lx-count', String(items.length));

    // Place le rond + l'icône active (ne touche au DOM que s'il y a un vrai changement).
    function setActive(i) {
      nav.style.setProperty('--i', String(i));
      items.forEach(function (item, k) {
        var on = item.getAttribute('aria-current') === 'page';
        if (k === i && !on) item.setAttribute('aria-current', 'page');
        else if (k !== i && on) item.removeAttribute('aria-current');
      });
    }
    setActive(index);

    /* ---------- Préchargement des pages du menu ---------- */
    var prefetched = {};
    function prefetch(href) {
      var u;
      try { u = new URL(href, window.location.href); } catch (e) { return; }
      if (u.origin !== window.location.origin || prefetched[u.href]) return;
      prefetched[u.href] = true;
      var link = document.createElement('link');
      link.rel = 'prefetch'; link.as = 'document'; link.href = u.href;
      document.head.appendChild(link);
    }
    var saveData = false;
    try { saveData = !!(navigator.connection && navigator.connection.saveData); } catch (e) {}
    if (!saveData) {
      var others = items.filter(function (item, k) { return k !== index; });
      var warm = function () {
        var supportsRules = false;
        try { supportsRules = !!(window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')); } catch (e) {}
        if (supportsRules) {
          var s = document.createElement('script');
          s.type = 'speculationrules';
          s.textContent = JSON.stringify({ prefetch: [{ source: 'list', eagerness: 'immediate', urls: others.map(function (a) { return a.getAttribute('href'); }) }] });
          document.head.appendChild(s);
        } else {
          others.forEach(function (a) { prefetch(a.getAttribute('href')); });
        }
      };
      if (window.requestIdleCallback) window.requestIdleCallback(warm, { timeout: 2500 });
      else window.setTimeout(warm, 1200);
    }
    function hint(e) {
      var a = e.target.closest ? e.target.closest('a.lx-item[href]') : null;
      if (a && !saveData) prefetch(a.getAttribute('href'));
    }
    nav.addEventListener('pointerdown', hint, { passive: true });
    nav.addEventListener('pointerover', hint, { passive: true });
    nav.addEventListener('focusin', hint);

    /* ---------- Clic : le rond glisse d'abord, la page suit ---------- */
    var leaving = false;
    nav.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a.lx-item[href]') : null;
      if (!a || !nav.contains(a)) return;
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#' || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      var u;
      try { u = new URL(a.href); } catch (err) { return; }
      if (u.origin !== window.location.origin) return;

      e.preventDefault();
      if (leaving) return;

      // Même page : on remonte simplement en haut au lieu de tout recharger.
      if (cleanPath(u.pathname) === currentPath && !u.search && !u.hash) {
        try { window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (err) { window.scrollTo(0, 0); }
        return;
      }

      leaving = true;
      prefetch(u.href);
      setActive(items.indexOf(a));
      var go = function () { window.location.assign(u.href); };
      if (reduceMotion) go(); else window.setTimeout(go, LEAVE_DELAY);
      // Garde-fou : si la navigation n'aboutit pas, on remet le menu dans son état réel.
      window.setTimeout(function () { leaving = false; setActive(index); }, 6000);
    });

    // Retour arrière / cache de navigation : le menu reflète toujours la page affichée.
    window.addEventListener('pageshow', function () { leaving = false; setActive(index); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
