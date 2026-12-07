/* Bloc descriptif de confirmations — n'intervient jamais dans la génération du signal. */
(function () {
  'use strict';
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);
    });
  }
  var checks = [
    { name: 'Liquidité BSL / SSL', re: /\b(sweep|liquidit[eé]|bsl|ssl|equal highs|equal lows)\b/i },
    { name: 'Structure BOS / CHoCH / MSS', re: /\b(bos|choch|mss|structure|break of structure)\b/i },
    { name: 'Displacement', re: /\b(displacement|impulsion|impulsive|expansion)\b/i },
    { name: 'Fair Value Gap', re: /\b(fvg|fair value gap|imbalance)\b/i },
    { name: 'Order Block', re: /\b(order block|ob retest|breaker block|mitigation)\b/i },
    { name: 'Volatilité ATR / ADX', re: /\b(atr|adx|volatilité|volatilite)\b/i },
    { name: 'Session Killzone', re: /\b(kill ?zone|london|new ?york|session)\b/i },
    { name: 'SMT', re: /\bsmt\b|divergence inter.?march[eé]/i }
  ];
  function render(reasoning) {
    var raw = String(reasoning || '');
    if (!raw.trim()) return '';
    var found = checks.map(function (c) {
      var hit = c.re.test(raw);
      var negative = hit && new RegExp('(?:absence de|sans|non confirmé|non confirmee|non détecté|non detecte|pas de)\\s+(?:.{0,28})' + c.re.source, 'i').test(raw);
      return { name: c.name, state: !hit ? 'non_documentee' : (negative ? 'non_confirmee' : 'documentee') };
    });
    var confirmed = found.filter(function (x) { return x.state === 'documentee'; }).length;
    var grade = confirmed >= 6 ? 'A+' : confirmed >= 4 ? 'A' : confirmed >= 2 ? 'B' : 'C';
    var label = grade === 'A+' ? 'Confluences nombreuses' : grade === 'A' ? 'Confluences solides' : grade === 'B' ? 'Confluences partielles' : 'Peu de confirmations documentées';
    var rows = found.map(function (x) {
      var stateLabel = x.state === 'documentee' ? 'Repérée dans le raisonnement' :
        x.state === 'non_confirmee' ? 'Mentionnée comme non confirmée' : 'Non documentée';
      var icon = x.state === 'documentee' ? '✓' : x.state === 'non_confirmee' ? '!' : '—';
      return '<div class="lx-confirm-row"><span class="lx-confirm-icon '+x.state+'">'+icon+'</span><span class="lx-confirm-name">'+esc(x.name)+'</span><span class="lx-confirm-state">'+stateLabel+'</span></div>';
    }).join('');
    return '<section class="lx-confirmations" aria-label="Confirmations indépendantes du setup">' +
      '<div class="lx-confirm-head"><div><div class="lx-confirm-kicker">ANALYSE COMPLÉMENTAIRE</div><strong>Confirmations du setup</strong></div>' +
      '<div class="lx-grade lx-grade-'+grade.replace('+','plus')+'"><b>'+grade+'</b><small>QUALITÉ</small></div></div>' +
      '<p class="lx-confirm-note">'+label+' · '+confirmed+'/'+checks.length+' éléments repérés dans le raisonnement existant.</p>' +
      '<div class="lx-confirm-list">'+rows+'</div>' +
      '<p class="lx-confirm-foot">Observation indépendante : ce classement ne modifie ni le signal, ni son score, ni Entry/SL/TP. « Non documentée » ne signifie pas « absente du marché ».</p></section>';
  }
  window.LucideConfirmations = { render: render };
})();
