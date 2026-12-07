// DS_CALC v1.3 (7 déc. 2026) — calculs fixes de la Double Structure (TradingView, onglet du graphique) + lecture seule de l indicateur PTM de Benjamin
window.DSC = (() => {
  const P = { dowW: 14, zoneW: 5, ema: 100, atr: 14, slopeBars: 10, flatK: 0.25,
              marginK: 0.4, palierFrac: 1 / 3, lookbackDays: 40, minR: 2.5, pbMinR: 2.22 };
  let last = null;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const chart = () => TradingViewApi.activeChart();
  const fmtT = t => new Date(t * 1000 + 3600e3).toISOString().slice(0, 16).replace('T', ' '); // heure Zurich (hiver)

  async function load(sym) {
    const c = chart();
    if (c.symbol() !== sym) c.setSymbol(sym);
    for (let k = 0; k < 40; k++) { await sleep(1000); if (c.symbol() === sym && bars().length > 50) break; }
    const ms = c._chartWidget.model().mainSeries();
    for (let k = 0; k < 5; k++) {
      const b = bars(); if (b.length && b[b.length - 1].t - b[0].t > (P.lookbackDays + 6) * 86400) break;
      ms.requestMoreData(300); await sleep(2500);
    }
    await sleep(1500);
  }
  function bars() {
    const s = chart()._chartWidget.model().mainSeries().bars(), out = [];
    for (let i = s.firstIndex(); i <= s.lastIndex(); i++) { const v = s.valueAt(i); if (v) out.push({ t: v[0], o: v[1], h: v[2], l: v[3], c: v[4] }); }
    return out;
  }
  function emaArr(B, n) { const k = 2 / (n + 1), e = [B[0].c]; for (let i = 1; i < B.length; i++) e.push(B[i].c * k + e[i - 1] * (1 - k)); return e; }
  function atrArr(B, n) {
    const tr = B.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - B[i - 1].c), Math.abs(b.l - B[i - 1].c)) : b.h - b.l);
    const a = new Array(B.length).fill(NaN); let v = tr.slice(0, n).reduce((x, y) => x + y, 0) / n; a[n - 1] = v;
    for (let i = n; i < B.length; i++) { v = (v * (n - 1) + tr[i]) / n; a[i] = v; } return a;
  }
  function fractals(B, w, from = 0, to = B.length - 1) {
    const P2 = [];
    for (let i = Math.max(w, from); i <= Math.min(to, B.length - 1 - w); i++) {
      let H = true, L = true;
      for (let j = i - w; j <= i + w; j++) { if (j === i) continue;
        if (B[j].h > B[i].h || (j > i && B[j].h === B[i].h)) H = false;
        if (B[j].l < B[i].l || (j > i && B[j].l === B[i].l)) L = false; }
      if (H) P2.push({ i, k: 'H', p: B[i].h }); if (L) P2.push({ i, k: 'L', p: B[i].l });
    }
    return P2.sort((a, b) => a.i - b.i);
  }
  function zigzag(piv) {
    const z = [];
    for (const q of piv) {
      const last = z[z.length - 1];
      if (last && last.k === q.k) { if ((q.k === 'H' && q.p > last.p) || (q.k === 'L' && q.p < last.p)) z[z.length - 1] = q; }
      else z.push(q);
    }
    return z;
  }
  function checkSeries(B, z, down, amp) {
    const viol = [];
    for (const kind of ['H', 'L']) {
      const s = z.filter(q => q.k === kind);
      for (let a = 1; a < s.length; a++) {
        const prev = s[a - 1], cur = s[a];
        const broken = down ? cur.p > prev.p : cur.p < prev.p;
        if (!broken) continue;
        let st = cur.i, hi = B[cur.i].h, lo = B[cur.i].l;
        for (let j = cur.i - 1; j >= s[0].i; j--) { hi = Math.max(hi, B[j].h); lo = Math.min(lo, B[j].l); if (hi - lo > P.palierFrac * amp) break; st = j; }
        const ref = [...s].reverse().find(q => q.i < st);
        const ok = ref ? (down ? cur.p < ref.p : cur.p > ref.p) : st <= s[0].i;
        viol.push({ kind, at: fmtT(B[cur.i].t), p: cur.p, prev: prev.p, ref: ref ? ref.p : null, refAt: ref ? fmtT(B[ref.i].t) : null, tolere: !!ok });
      }
    }
    return { ok: viol.every(v => v.tolere), viol };
  }

  async function run(sym, side) {
    await load(sym);
    const B = bars(), n = B.length, jpy = /JPY/.test(sym), pip = jpy ? 0.01 : 0.0001, dec = jpy ? 3 : 5;
    const E = emaArr(B, P.ema), A = atrArr(B, P.atr), atr = A[n - 1];
    const down = side === 'buy';
    const t0 = B[n - 1].t - P.lookbackDays * 86400, i0 = B.findIndex(b => b.t >= t0);
    let ie = i0; for (let i = i0; i < n; i++) if (down ? B[i].l < B[ie].l : B[i].h > B[ie].h) ie = i;
    const z = zigzag(fractals(B, P.dowW, i0, ie));
    const lineKind = down ? 'H' : 'L';
    const cand = z.filter(q => q.k === lineKind && B.slice(q.i + 1, ie + 1).every(b => down ? b.h <= q.p : b.l >= q.p));
    let best = null;
    for (const o of cand) {
      const amp = Math.abs(o.p - (down ? B[ie].l : B[ie].h));
      const zz = z.filter(q => q.i >= o.i);
      const nH = zz.filter(q => q.k === 'H').length, nL = zz.filter(q => q.k === 'L').length;
      const ser = checkSeries(B, zz, down, amp);
      if (ser.ok && nH >= 3 && nL >= 3) { best = { o, amp, nH, nL, ser }; break; }
    }
    const res = { sym, side, last: fmtT(B[n - 1].t) + ' C ' + B[n - 1].c.toFixed(dec), atrPips: +(atr / pip).toFixed(1),
      ema: +E[n - 1].toFixed(dec), emaSlopePips: +((E[n - 1] - E[n - 1 - P.slopeBars]) / pip).toFixed(1) };
    res.emaEtat = Math.abs(E[n - 1] - E[n - 1 - P.slopeBars]) < P.flatK * atr ? 'plate'
      : ((E[n - 1] > E[n - 1 - P.slopeBars]) === down ? 'retournée' : 'penche sens S1');
    res.finS1 = { at: fmtT(B[ie].t), p: down ? B[ie].l : B[ie].h };
    if (!best) { res.S1 = 'PAS DE S1 (série de Dow cassée ou < 3 sommets / 3 creux)'; res.candidats = cand.map(q => fmtT(B[q.i].t) + ' ' + q.p); try { res.ptmControle = ptmCompare(); } catch (e) {} return res; }
    const oc = B[best.o.i];
    res.S1 = { origine: fmtT(oc.t) + ' ' + best.o.p.toFixed(dec), TP_cloture: +oc.c.toFixed(dec), sommets: best.nH, creux: best.nL,
      cassuresTolerees: best.ser.viol };
    const s2 = fractals(B, P.zoneW, ie, n - 1);
    res.S2 = { hauts: s2.filter(q => q.k === 'H').map(q => fmtT(B[q.i].t) + ' ' + q.p), bas: s2.filter(q => q.k === 'L').map(q => fmtT(B[q.i].t) + ' ' + q.p) };
    const slKind = down ? 'L' : 'H';
    const p14 = fractals(B, P.dowW, ie, n - 1).filter(q => q.k === slKind).pop();
    const p5 = s2.filter(q => q.k === slKind).pop();
    res.pivotSL = { dow14: p14 ? fmtT(B[p14.i].t) + ' ' + p14.p : null, zone5: p5 ? fmtT(B[p5.i].t) + ' ' + p5.p : null };
    res.marge = +(P.marginK * atr).toFixed(dec);
    res._num = { pip, dec, down, ema: E[n - 1], tp: oc.c, piv: p14 ? p14.p : (p5 ? p5.p : null), marge: P.marginK * atr };
    try { res.ptmControle = ptmCompare(); } catch (e) { res.ptmControle = 'lecture PTM impossible : ' + e.message; }
    last = res;
    return res;
  }
  // Vérif simple : compare MES niveaux au calcul DSC du dernier run (même paire, même sens).
  function verify(m, pb = false) {
    const r = last; if (!r || !r._num) return 'Lancer DSC.run() d abord (S1 trouvée)';
    const { pip, down, ema, tp, piv, marge } = r._num, ok = [], ko = [];
    const t = Math.abs(m.tp - tp) / pip; (t <= 3 ? ok : ko).push('TP ' + m.tp + ' vs DSC ' + tp.toFixed(r._num.dec) + ' (' + t.toFixed(1) + ' pips)');
    if (piv != null) { const need = down ? piv - marge : piv + marge, good = down ? m.sl <= need + pip : m.sl >= need - pip;
      (good ? ok : ko).push('SL ' + m.sl + ' au-delà pivot ' + piv.toFixed(r._num.dec) + ' + marge (limite ' + need.toFixed(r._num.dec) + ')'); }
    else ko.push('pas de pivot SL trouvé');
    const beyondEma = down ? m.sl < ema : m.sl > ema; (beyondEma ? ok : ko).push('SL au-delà EMA100 ' + ema.toFixed(r._num.dec));
    const side = down ? (m.sl < m.entry && m.tp > m.entry) : (m.sl > m.entry && m.tp < m.entry); (side ? ok : ko).push('sens des niveaux');
    const R = ratio(m.entry, m.sl, m.tp), need = pb ? P.pbMinR : P.minR; (R >= need ? ok : ko).push('ratio ' + R + ' (min ' + need + ')');
    (r.emaEtat === 'penche sens S1' ? ko : ok).push('EMA ' + r.emaEtat);
    return { accord: ko.length === 0, ok, ko };
  }
  function ratio(entry, sl, tp) { return +(Math.abs(tp - entry) / Math.abs(entry - sl)).toFixed(2); }
  function lot(riskUSD, slPips, pipValueUSDper1Lot) { return Math.floor(riskUSD / (slPips * pipValueUSDper1Lot) * 100) / 100; }
  function sel(days) { const B = bars(), t0 = B[B.length - 1].t - days * 86400; return B.filter(b => b.t >= t0); }
  function exportBars(days = 44) { return JSON.stringify({ sym: chart().symbol(), tf: chart().resolution(), bars: sel(days) }); }
  function chunk(k, size = 400, days = 44) { const B = sel(days); return JSON.stringify({ sym: chart().symbol(), tf: chart().resolution(), part: k, total: Math.ceil(B.length / size), bars: B.slice(k * size, (k + 1) * size) }); }
  function downloadBars(days = 44) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportBars(days)], { type: 'application/json' }));
    a.download = 'DS_bars_' + chart().symbol().replace(/\W/g, '_') + '.json'; a.click(); return a.download; }
  // Indicateur de Benjamin « PTM | Structure de marché » : lecture SEULE (contrôle, ne décide rien).
  function ptm() {
    const cw = chart()._chartWidget.model(), m = cw.model(), B = bars();
    const st = m.dataSources().find(d => d.isStudy && d.metaInfo && /PTM/i.test(d.metaInfo().description || d.metaInfo().shortDescription || '') && /structure/i.test(d.metaInfo().description || ''));
    if (!st) return { absent: 'indicateur PTM Structure pas sur ce graphique' };
    const g = st.graphics(), pc = g._primitivesCollection, idx = g._indexes || [];
    const Lm = pc.dwglabels && pc.dwglabels.get('labels'); if (!Lm) return { absent: 'pas de labels' };
    const L = [...Lm.values()][0]; const seen = new Set(), out = [];
    for (const l of L._primitivesDataById.values()) {
      if (!l.tt || seen.has(l.tt)) continue; seen.add(l.tt);
      const k = /^Haut/i.test(l.tt) ? 'H' : /^Bas/i.test(l.tt) ? 'L' : '?';
      // l.y = position de la flèche (décalée) ; le niveau réel = CLÔTURE de la bougie repérée (mèche donnée à part).
      const bi = idx[l.x], v = bi != null ? cw.mainSeries().bars().valueAt(bi) : null, t = v ? v[0] : null;
      const conf = (l.tt.match(/confirm\S* le ([0-9/ :]+)/i) || [])[1] || '';
      out.push({ k, t, quand: t ? fmtT(t) : '?', p: v ? v[4] : l.y, meche: v ? (k === 'H' ? v[2] : v[3]) : null, confirmeUTC: conf.trim(), raison: /retest/i.test(l.tt) ? 'retest' : 'mouvement opposé' });
    }
    return out.sort((a, b) => (a.t || 0) - (b.t || 0));
  }
  // Compare les points PTM aux pivots DSC (fractale ±14) : écart en pips, ou « absent chez DSC ».
  function ptmCompare(win = 10) {
    const pts = ptm(); if (!Array.isArray(pts)) return pts;
    const B = bars(), sym = chart().symbol(), pip = /JPY/.test(sym) ? 0.01 : 0.0001, F = fractals(B, P.dowW, 0, B.length - 1);
    return pts.map(q => {
      const i = B.findIndex(b => b.t === q.t);
      const f = F.filter(x => x.k === q.k && Math.abs(x.i - i) <= win).sort((a, b) => Math.abs(a.i - i) - Math.abs(b.i - i))[0];
      // On compare la MÈCHE de la bougie PTM au pivot DSC (DSC travaille sur les mèches).
      const d = pip === 0.01 ? 3 : 5;
      return { type: q.k === 'H' ? 'haut' : 'bas', PTM: q.quand + ' clôture ' + q.p.toFixed(d) + ' / mèche ' + (q.meche != null ? q.meche.toFixed(d) : '?'), DSC: f ? fmtT(B[f.i].t) + ' ' + f.p : 'absent chez DSC', ecartPips: f && q.meche != null ? +(Math.abs(f.p - q.meche) / pip).toFixed(1) : null, confirmeUTC: q.confirmeUTC };
    });
  }
  return { P, run, verify, ratio, lot, exportBars, chunk, downloadBars, bars, fractals, zigzag, ptm, ptmCompare };
})();
'DSC v1.3 prêt';
