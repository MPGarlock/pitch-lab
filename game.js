/* Pitch Lab — Game tracking (pitch-by-pitch scorekeeping).
   A game is a list of events; the live state is rebuilt by replaying them, so Undo is just "drop the last event". */
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const locDate = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const PITCHES = ['Fastball', 'Drop', 'Rise', 'Curve', 'Screw', 'Change-up', 'Drop-curve', 'Rise-curve'];
  const POS = { 1: 'P', 2: 'C', 3: '1B', 4: '2B', 5: '3B', 6: 'SS', 7: 'LF', 8: 'CF', 9: 'RF' };
  const RES = {
    '1B': 'Single', '2B': 'Double', '3B': 'Triple', HR: 'Home run', E: 'Reached on error', FC: "Fielder's choice",
    GO: 'Ground out', FO: 'Fly out', LO: 'Line out', PO: 'Pop out', SF: 'Sac fly', SAC: 'Sac bunt', DP: 'Double play'
  };
  const HITS = ['1B', '2B', '3B', 'HR'];
  const RUNEV = { SB: 'Stolen base', CS: 'Caught stealing', WP: 'Wild pitch', PB: 'Passed ball', PO: 'Pickoff', BK: 'Illegal pitch', ADV: 'Runner advance' };
  const BASEN = ['1st', '2nd', '3rd'];

  let games = [];
  try { games = JSON.parse(localStorage.getItem('pitchlab.games')) || [] } catch (e) { }
  const save = () => { try { localStorage.setItem('pitchlab.games', JSON.stringify(games)) } catch (e) { } };
  let G = null, view = 'list', pend = null, pickedType = null, tgt = null, act = null, zmode = 'tg', chFilter = 'All';
  const IN = 17 / 3; // inches per zone cell

  /* ---------- rules engine ---------- */
  const awayKey = g => g.home ? 'opp' : 'us', homeKey = g => g.home ? 'us' : 'opp';
  const offOf = (g, S) => S.half === 0 ? awayKey(g) : homeKey(g);
  const other = k => k === 'us' ? 'opp' : 'us';
  const lineup = (g, side) => g.lu[side].length ? g.lu[side] : Array.from({ length: 9 }, (_, i) => ({ num: '', name: (side === 'opp' ? 'Batter ' : 'Slot ') + (i + 1) }));
  const nameOf = (g, ref) => { if (!ref) return ''; const p = lineup(g, ref.side)[ref.i]; return p ? (p.num ? '#' + p.num + ' ' : '') + p.name : '?' };
  const short = (g, ref) => { const p = ref && lineup(g, ref.side)[ref.i]; if (!p) return ''; return /^(Batter|Slot) \d+$/.test(p.name) ? p.name : (p.name.split(' ')[0] || ('#' + p.num)) };

  function replay(g) {
    const S = {
      inn: 1, half: 0, outs: 0, b: 0, s: 0, bases: [null, null, null], bi: { us: 0, opp: 0 },
      line: { us: [], opp: [] }, R: { us: 0, opp: 0 }, H: { us: 0, opp: 0 }, E: { us: 0, opp: 0 },
      bat: {}, pit: {}, chart: [], pa0: true, pitcher: { us: g.p.us || 'Our pitcher', opp: g.p.opp || 'Opp pitcher' }, log: [], over: !!g.final, halfRuns: 0
    };
    for (const e of g.ev) { if (S.over) break; apply(g, S, e) }
    return S;
  }
  const bs = (S, ref) => S.bat[ref.side + ':' + ref.i] ??= { pa: 0, ab: 0, r: 0, h: 0, d2: 0, d3: 0, hr: 0, rbi: 0, bb: 0, k: 0, hbp: 0, sb: 0 };
  const ps = (S, side) => S.pit[side + ':' + S.pitcher[side]] ??= { side, name: S.pitcher[side], pc: 0, st: 0, outs: 0, h: 0, r: 0, bb: 0, k: 0, hbp: 0, types: {} };
  const curBatter = (g, S) => { const off = offOf(g, S), L = lineup(g, off); return { side: off, i: S.bi[off] % L.length } };
  const tag = S => (S.half ? '▼' : '▲') + S.inn;

  function score(g, S, ref, n) { S.R[ref.side]++; S.halfRuns++; bs(S, ref).r++; const L = S.line[ref.side]; L[S.inn - 1] = (L[S.inn - 1] || 0) + 1; ps(S, other(ref.side)).r++; n.runs.push(short(g, ref)) }
  const scr = n => n.runs.join(', ') + (n.runs.length > 1 ? ' score' : ' scores');
  function moveRunners(g, S, moves, batter, n) {
    const nb = [null, null, null];
    const ord = m => m.from === 'B' ? -1 : m.from; moves = moves.slice().sort((a, b) => ord(b) - ord(a));
    S.bases.forEach((r, i) => { if (r && !moves.some(m => m.from === i)) nb[i] = r });
    for (const m of moves) {
      const ref = m.from === 'B' ? batter : S.bases[m.from];
      if (!ref) continue;
      if (m.to === 4) score(g, S, ref, n); else if (m.to === 0) { S.outs++; n.outs++; if (m.from !== 'B') n.outNames.push(short(g, ref)) } else nb[m.to - 1] = ref;
    }
    S.bases = nb;
  }
  function endPA(g, S) { const off = offOf(g, S); S.bi[off]++; S.b = 0; S.s = 0 }
  function checkHalf(g, S) {
    const H = homeKey(g), A = awayKey(g);
    if (S.half === 1 && S.inn >= g.innings && S.R[H] > S.R[A]) { S.over = true; S.log.push({ t: tag(S), x: 'Walk-off — game over' }); return }
    if (S.outs < 3) return;
    const off = offOf(g, S); S.line[off][S.inn - 1] = S.line[off][S.inn - 1] || 0;
    S.log.push({ t: tag(S), x: `End of ${S.half ? 'bottom' : 'top'} ${S.inn}: ${S.halfRuns} run${S.halfRuns === 1 ? '' : 's'}` });
    S.outs = 0; S.b = 0; S.s = 0; S.bases = [null, null, null]; S.halfRuns = 0;
    if (S.half === 0) {
      if (S.inn >= g.innings && S.R[H] > S.R[A]) { S.over = true; S.log.push({ t: '', x: 'Game over' }); return }
      S.half = 1;
    } else {
      if (S.inn >= g.innings && S.R[H] !== S.R[A]) { S.over = true; S.log.push({ t: '', x: 'Game over' }); return }
      S.half = 0; S.inn++;
    }
  }
  function forceWalk(g, S, batter, n) {
    const b = S.bases;
    if (b[0]) { if (b[1]) { if (b[2]) score(g, S, b[2], n); b[2] = b[1] } b[1] = b[0] }
    b[0] = batter;
  }
  function apply(g, S, e) {
    const off = offOf(g, S), def = other(off), P = ps(S, def), batter = curBatter(g, S), n = { runs: [], outs: 0, outNames: [] };
    const rec = (r, extra = {}) => { if (def === 'us') S.chart.push({ pitcher: S.pitcher.us, pt: e.pt || null, tg: e.tg || null, ac: e.ac || null, r, cnt: S.b + '-' + S.s, first: S.b === 0 && S.s === 0, batter: nameOf(g, batter), inn: S.inn, ...extra }) };
    if (e.t === 'pitch') {
      rec(e.r);
      P.pc++; if (e.r !== 'B' && e.r !== 'HBP') P.st++;
      if (e.pt) P.types[e.pt] = (P.types[e.pt] || 0) + 1;
      if (e.r === 'B') { S.b++; if (S.b === 4) { const B = bs(S, batter); B.pa++; B.bb++; P.bb++; forceWalk(g, S, batter, n); B.rbi += n.runs.length; S.log.push({ t: tag(S), x: `${nameOf(g, batter)} walks${n.runs.length ? ' — ' + scr(n) : ''}` }); endPA(g, S) } }
      else if (e.r === 'CS' || e.r === 'SS') { S.s++; if (S.s === 3) { const B = bs(S, batter); B.pa++; B.ab++; B.k++; P.k++; P.outs++; S.outs++; S.log.push({ t: tag(S), x: `${nameOf(g, batter)} strikes out ${e.r === 'CS' ? 'looking' : 'swinging'}` }); endPA(g, S) } }
      else if (e.r === 'F') { if (S.s < 2) S.s++ }
      else if (e.r === 'HBP') { const B = bs(S, batter); B.pa++; B.hbp++; P.hbp++; forceWalk(g, S, batter, n); B.rbi += n.runs.length; S.log.push({ t: tag(S), x: `${nameOf(g, batter)} hit by pitch${n.runs.length ? ' — ' + scr(n) : ''}` }); endPA(g, S) }
      checkHalf(g, S);
    } else if (e.t === 'play') {
      rec('IP', { res: e.res, hit: HITS.includes(e.res) });
      P.pc++; P.st++; if (e.pt) P.types[e.pt] = (P.types[e.pt] || 0) + 1;
      const B = bs(S, batter); B.pa++;
      if (!['SF', 'SAC'].includes(e.res)) B.ab++;
      if (HITS.includes(e.res)) { B.h++; S.H[off]++; P.h++; if (e.res === '2B') B.d2++; if (e.res === '3B') B.d3++; if (e.res === 'HR') B.hr++ }
      if (e.res === 'E') S.E[def]++;
      moveRunners(g, S, e.moves, batter, n);
      P.outs += n.outs;
      if (!['E', 'DP'].includes(e.res)) B.rbi += n.runs.length;
      const where = e.fld ? (HITS.includes(e.res) ? ' to ' : ' — ') + POS[e.fld] : '';
      S.log.push({ t: tag(S), x: `${nameOf(g, batter)}: ${RES[e.res]}${where}${n.runs.length ? ' — ' + scr(n) : ''}${n.outNames.length ? ' — ' + n.outNames.join(', ') + ' out' : ''}`, hit: HITS.includes(e.res), side: off, i: batter.i, loc: e.loc, res: e.res });
      endPA(g, S); checkHalf(g, S);
    } else if (e.t === 'run') {
      if (['WP', 'PB', 'BK'].includes(e.kind)) { /* pitch already counted when the user logged it */ }
      const movers = e.moves.map(m => S.bases[m.from]).filter(Boolean);
      if (e.kind === 'SB') e.moves.forEach(m => { const r = S.bases[m.from]; if (r && m.to > m.from + 1) bs(S, r).sb++ });
      moveRunners(g, S, e.moves, null, n); P.outs += n.outs;
      S.log.push({ t: tag(S), x: `${RUNEV[e.kind]}: ${movers.map(r => short(g, r)).join(', ')}${n.runs.length ? ' — ' + scr(n) : ''}${n.outNames.length ? ' — out' : ''}` });
      checkHalf(g, S);
    } else if (e.t === 'pitcher') {
      S.pitcher[e.side] = e.name; S.log.push({ t: tag(S), x: `Pitching change: ${e.name}` });
    } else if (e.t === 'endhalf') { S.outs = 3; checkHalf(g, S) }
    else if (e.t === 'final') { S.over = true; S.log.push({ t: '', x: 'Game ended' }) }
  }

  /* default runner movement for a ball in play: dest 0 = out, 1–3 = base, 4 = scored */
  function defaults(res, bases) {
    const stay = [0, 1, 2].map(i => bases[i] ? i + 1 : null), adv = k => [0, 1, 2].map(i => bases[i] ? Math.min(4, i + 1 + k) : null);
    const forced = () => { const r = stay.slice(); if (bases[0]) { r[0] = 2; if (bases[1]) { r[1] = 3; if (bases[2]) r[2] = 4 } } return r };
    switch (res) {
      case '1B': return { b: 1, r: adv(1) }; case '2B': return { b: 2, r: adv(2) }; case '3B': return { b: 3, r: adv(3) }; case 'HR': return { b: 4, r: adv(4) };
      case 'E': return { b: 1, r: adv(1) };
      case 'FC': { const r = forced(); if (bases[0]) r[0] = 0; return { b: 1, r } }
      case 'SF': { const r = stay.slice(); if (bases[2]) r[2] = 4; return { b: 0, r } }
      case 'SAC': return { b: 0, r: adv(1) };
      case 'DP': { const r = stay.slice(); if (bases[0]) r[0] = 0; else if (bases[1]) r[1] = 0; else if (bases[2]) r[2] = 0; return { b: 0, r } }
      default: return { b: 0, r: stay };
    }
  }

  /* ---------- UI ---------- */
  const root = () => $('#gameRoot');
  function render() {
    const R = root(); if (!R) return;
    if (view === 'setup') return renderSetup(R);
    if (!G || view === 'list') return renderList(R);
    const S = replay(G);
    if (view === 'box') return renderBox(R, S);
    if (view === 'plays') return renderPlays(R, S);
    if (view === 'chart') return renderChart(R, S);
    renderLive(R, S);
  }
  const navBar = () => G ? `<div class="gnav">${[['live', 'Live'], ['chart', 'Pitch chart'], ['box', 'Box score'], ['plays', 'Plays'], ['list', 'All games']].map(([k, l]) => `<button data-gv="${k}" class="${view === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : '';

  function renderList(R) {
    R.innerHTML = `<div class="row"><button class="pri" data-gv="setup" style="flex:1">+ New game</button></div>
    <ul class="glist">${games.length ? games.slice().reverse().map(g => { const S = replay(g); return `<li><button class="gopen" data-open="${g.id}"><b>${esc(g.us)} ${S.R.us} – ${S.R.opp} ${esc(g.opp)}</b><span>${g.date} · ${S.over ? 'Final' : (S.half ? 'Bottom ' : 'Top ') + S.inn}</span></button><button data-del="${g.id}" aria-label="Delete game">✕</button></li>` }).join('') : '<li class="mut">No games yet. Start one before first pitch — it takes a minute to enter the lineup.</li>'}</ul>`;
  }
  function knownPlayers() { let n = []; try { n = Object.keys(JSON.parse(localStorage.getItem('pitchlab.players')) || {}) } catch (e) { } return n.filter(x => x !== 'Sample Player') }
  function renderSetup(R) {
    const last = games.at(-1), TL = window.PitchLabTeam && window.PitchLabTeam.nextLineup();
    const luText = arr => arr.map(p => (p.num ? p.num + ' ' : '') + p.name + (p.pos ? ' ' + p.pos : '')).join('\n');
    const lu = TL ? luText(TL.lu) : last ? luText(last.lu.us) : knownPlayers().join('\n');
    const rel = window.PitchLabTeam ? window.PitchLabTeam.relay() : {};
    R.innerHTML = `<div class="gsetup">
    ${TL ? `<p class="okline">Lineup filled in from Coach → Team${TL.team ? ' (' + esc(TL.team) + ')' : ''}.</p>` : ''}
    ${rel.url && rel.team ? `<div class="row"><button id="gsPull">Load team lineup from coach</button><span class="mut" id="gsPullMsg"></span></div>` : `<p class="mut">Scoring for another coach? Ask them to text you the lineup link from Coach → Team.</p>`}
    <label>Our team<input id="gsUs" value="${esc(TL && TL.team ? TL.team : last ? last.us : '')}" placeholder="Team name"></label>
    <label>Opponent<input id="gsOpp" placeholder="Opponent"></label>
    <div class="row" role="group" aria-label="Home or away"><button id="gsAway" class="on">We're away (bat first)</button><button id="gsHome">We're home</button></div>
    <label>Innings<select id="gsInn"><option>5</option><option>6</option><option selected>7</option></select></label>
    <label>Our lineup — one per line, in batting order (number, name, position)<textarea id="gsLu" rows="9" placeholder="12 Ava M SS&#10;7 Riley P CF">${esc(lu)}</textarea></label>
    <label>Our starting pitcher<input id="gsPUs" value="${esc(TL && TL.pitcher ? TL.pitcher : last ? last.p.us : '')}"></label>
    <div class="row" role="group" aria-label="Pitcher throws"><span class="mut">Throws</span><button id="gsR" class="on">Right</button><button id="gsL">Left</button></div>
    <label>Opponent pitcher<input id="gsPOpp" placeholder="Name or #"></label>
    <label>Opponent lineup (optional, numbers or names, one per line)<textarea id="gsLuO" rows="4" placeholder="Leave blank to track as Batter 1–9"></textarea></label>
    <div class="row"><button class="pri" id="gsGo" style="flex:1">Play ball</button><button data-gv="list">Cancel</button></div><p class="mut" id="gsMsg"></p></div>`;
    let home = false, hand = TL && TL.hand === 'L' ? 'L' : 'R';
    if (hand === 'L') { $('#gsL').classList.add('on'); $('#gsR').classList.remove('on') }
    const pullBtn = $('#gsPull'); if (pullBtn) pullBtn.onclick = async () => { const m = $('#gsPullMsg'); m.textContent = 'Loading…'; try { await window.PitchLabTeam.pullLineup(); renderSetup(R) } catch (e) { m.textContent = e.message } };
    $('#gsR').onclick = () => { hand = 'R'; $('#gsR').classList.add('on'); $('#gsL').classList.remove('on') };
    $('#gsL').onclick = () => { hand = 'L'; $('#gsL').classList.add('on'); $('#gsR').classList.remove('on') };
    $('#gsAway').onclick = () => { home = false; $('#gsAway').classList.add('on'); $('#gsHome').classList.remove('on') };
    $('#gsHome').onclick = () => { home = true; $('#gsHome').classList.add('on'); $('#gsAway').classList.remove('on') };
    const parse = t => t.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = l.match(/^#?(\d{1,3})\s+(.*)$/); let num = '', rest = l; if (m) { num = m[1]; rest = m[2] } const pm = rest.match(/\s+(P|C|1B|2B|3B|SS|LF|CF|RF|DP|FLEX|DH|EH)$/i); const pos = pm ? pm[1].toUpperCase() : ''; if (pm) rest = rest.slice(0, pm.index); return { num, name: rest.trim() || ('#' + num), pos } });
    $('#gsGo').onclick = () => {
      const lu = parse($('#gsLu').value); if (!lu.length) { $('#gsMsg').textContent = 'Add at least one hitter to our lineup.'; return }
      G = { id: Date.now().toString(36), date: locDate(), hand, us: $('#gsUs').value.trim() || 'Us', opp: $('#gsOpp').value.trim() || 'Opponent', home, innings: +$('#gsInn').value, lu: { us: lu, opp: parse($('#gsLuO').value) }, p: { us: $('#gsPUs').value.trim() || (lu.find(p => p.pos === 'P') || {}).name || 'Our pitcher', opp: $('#gsPOpp').value.trim() || 'Opp pitcher' }, ev: [] };
      games.push(G); save(); view = 'live'; render();
    };
  }
  const diamond = S => { const on = i => S.bases[i] ? 'var(--ball)' : 'none'; return `<svg viewBox="0 0 80 64" class="dia" aria-label="Runners"><rect x="34" y="4" width="13" height="13" transform="rotate(45 40.5 10.5)" fill="${on(1)}" stroke="currentColor" stroke-width="2"/><rect x="58" y="26" width="13" height="13" transform="rotate(45 64.5 32.5)" fill="${on(0)}" stroke="currentColor" stroke-width="2"/><rect x="10" y="26" width="13" height="13" transform="rotate(45 16.5 32.5)" fill="${on(2)}" stroke="currentColor" stroke-width="2"/><path d="M36 52h9v5l-4.5 4-4.5-4z" fill="currentColor"/></svg>` };
  const dots = (n, max, cls) => Array.from({ length: max }, (_, i) => `<i class="${i < n ? cls : ''}"></i>`).join('');
  /* ---------- pitch call panel (our pitcher): type + target, then where it crossed ---------- */
  function zoneSvg(id, opts = {}) {
    let h = '';
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) { const inn = c > 0 && c < 4 && r > 0 && r < 4; h += `<rect x="${c * 50}" y="${r * 50}" width="50" height="50" fill="${inn ? 'light-dark(#ffffff,#2b1c3c)' : 'light-dark(#ffe3f0,#3a2350)'}" stroke="var(--line)"/>` }
    h += `<rect x="50" y="50" width="150" height="150" fill="none" stroke="var(--ink)" stroke-width="3"/>`;
    if (opts.tg) h += `<rect x="${opts.tg.c * 50 + 4}" y="${opts.tg.r * 50 + 4}" width="42" height="42" rx="6" fill="#e6ff3a" stroke="#2a1838" stroke-width="2"/>`;
    if (opts.tg && opts.ac) h += `<line x1="${opts.tg.c * 50 + 25}" y1="${opts.tg.r * 50 + 25}" x2="${opts.ac.x * 50}" y2="${opts.ac.y * 50}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="4 4"/>`;
    if (opts.ac) h += `<circle cx="${opts.ac.x * 50}" cy="${opts.ac.y * 50}" r="11" fill="#fff" stroke="#ff2e8a" stroke-width="4"/>`;
    if (opts.dots) h += opts.dots;
    return `<svg viewBox="-4 -4 258 258" class="gzone" id="${id}" role="img" aria-label="Strike zone, catcher's view">${h}</svg>`;
  }
  function gradeP(tg, ac) { if (!tg || !ac) return null; const dx = ac.x - (tg.c + .5), dy = ac.y - (tg.r + .5), inches = Math.hypot(dx, dy) * IN, inCell = Math.floor(ac.x) === tg.c && Math.floor(ac.y) === tg.r; return { inches, v: inCell ? 'hit' : inches <= 7 ? 'close' : 'miss' } }
  function coachHint() { try { const c = JSON.parse(localStorage.getItem('pitchlab.coach')), h = c && c.history && c.history.at(-1); if (h && Date.now() - h.ts < 90000) return h.call } catch (e) { } return null }
  function callPanel() {
    const hint = coachHint(), gr = gradeP(tgt, act);
    if (hint && !pickedType) { const t = PITCHES.find(p => hint.startsWith(p + ' ·')); if (t) pickedType = t }
    return `<div class="callp">
      ${hint ? `<p class="mut">Coach called: <b>${esc(hint)}</b></p>` : ''}
      <div class="ptypes" aria-label="Pitch type">${PITCHES.map(t => `<button data-pt="${t}" class="${pickedType === t ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="zwrap">${zoneSvg('gZone', { tg: tgt, ac: act })}
        <div class="zside"><div class="row" role="group" aria-label="What a tap sets"><button data-zm="tg" class="${zmode === 'tg' ? 'on' : ''}">1 · Target</button><button data-zm="ac" class="${zmode === 'ac' ? 'on' : ''}">2 · Where it crossed</button></div>
        <p class="mut">${!pickedType ? 'Pick the pitch, then tap the target.' : !tgt ? 'Tap the target spot.' : !act ? 'After the pitch, tap where it crossed — then tap the result below.' : 'Now tap the result.'}</p>
        ${gr ? `<p class="hitspot ${gr.v}">${gr.v === 'hit' ? 'Hit the spot' : gr.v === 'close' ? 'Close' : 'Missed'} · ${Math.round(gr.inches)} in</p>` : ''}
        ${tgt || act ? '<button id="gZClear">Clear spots</button>' : ''}</div></div></div>`;
  }
  function renderChart(R, S) {
    const all = S.chart, types = ['All', ...new Set(all.map(p => p.pt).filter(Boolean))], rows = chFilter === 'All' ? all : all.filter(p => p.pt === chFilter);
    const pitchers = [...new Set(all.map(p => p.pitcher))];
    const isStr = r => r !== 'B' && r !== 'HBP', swing = r => ['SS', 'F', 'IP'].includes(r);
    const stat = arr => { const n = arr.length, gr = arr.map(p => gradeP(p.tg, p.ac)).filter(Boolean), ip = arr.filter(p => p.r === 'IP'), sw = arr.filter(p => swing(p.r)); return { n, str: n ? arr.filter(p => isStr(p.r)).length / n * 100 : null, spot: gr.length ? gr.filter(g => g.v === 'hit').length / gr.length * 100 : null, close: gr.length ? gr.filter(g => g.v !== 'miss').length / gr.length * 100 : null, whiff: sw.length ? arr.filter(p => p.r === 'SS').length / sw.length * 100 : null, bip: ip.length, hits: ip.filter(p => p.hit).length, charted: gr.length } };
    const pct = v => v == null ? '—' : Math.round(v) + '%';
    const byType = [...new Set(all.map(p => p.pt || 'Untagged'))].map(t => [t, stat(all.filter(p => (p.pt || 'Untagged') === t))]);
    const first = all.filter(p => p.first), fps = first.length ? first.filter(p => isStr(p.r)).length / first.length * 100 : null, tot = stat(all);
    const col = p => p.r === 'B' || p.r === 'HBP' ? '#9aa0a6' : p.r === 'IP' ? (p.hit ? '#ec2f3b' : '#00b894') : p.r === 'SS' ? '#3b82f6' : '#ff9a1f';
    const dots = rows.filter(p => p.ac).map(p => `<circle cx="${p.ac.x * 50}" cy="${p.ac.y * 50}" r="8" fill="${col(p)}" stroke="#fff" stroke-width="2"><title>${esc((p.pt || 'Pitch') + ' · ' + ({ B: 'ball', CS: 'called strike', SS: 'swinging strike', F: 'foul', HBP: 'hit by pitch', IP: p.res ? RES[p.res] : 'in play' })[p.r] + ' · ' + p.batter)}</title></circle>`).join('');
    const added = (() => { try { return (JSON.parse(localStorage.getItem('pitchlab.v1')) || []).some(x => x.game === G.id) } catch (e) { return false } })();
    R.innerHTML = navBar() + (all.length ? `<div class="kpis"><div class="stat"><b>${tot.n}</b><span>pitches by ${esc(pitchers.join(', '))}</span></div><div class="stat"><b>${pct(tot.str)}</b><span>strikes</span></div><div class="stat"><b>${pct(fps)}</b><span>first-pitch strikes</span></div><div class="stat"><b>${pct(tot.spot)}</b><span>hit the called spot (${tot.charted} charted)</span></div><div class="stat"><b>${pct(tot.whiff)}</b><span>whiffs per swing</span></div><div class="stat"><b>${tot.hits}-${tot.bip}</b><span>hits on balls in play</span></div></div>
      <h3>By pitch</h3><div class="scroll"><table><tr><th>Pitch</th><th class="n">#</th><th class="n">Strike</th><th class="n">On spot</th><th class="n">Within 7 in</th><th class="n">Whiff</th><th class="n">H / BIP</th></tr>${byType.map(([t, x]) => `<tr><td>${esc(t)}</td><td class="n">${x.n}</td><td class="n">${pct(x.str)}</td><td class="n">${pct(x.spot)}</td><td class="n">${pct(x.close)}</td><td class="n">${pct(x.whiff)}</td><td class="n">${x.hits}/${x.bip}</td></tr>`).join('')}</table></div>
      <h3>Where pitches crossed</h3><div class="ptypes">${types.map(t => `<button data-chf="${esc(t)}" class="${chFilter === t ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>
      <div style="max-width:300px;margin:0 auto">${zoneSvg('gChartZone', { dots })}</div>
      <p class="mut" style="text-align:center"><span class="dot" style="background:#9aa0a6"></span>ball <span class="dot" style="background:#ff9a1f"></span>called strike/foul <span class="dot" style="background:#3b82f6"></span>swing & miss <span class="dot" style="background:#00b894"></span>in play, out <span class="dot" style="background:#ec2f3b"></span>in play, hit</p>
      <div class="row" style="margin-top:10px"><button class="pri" id="gToLog" ${added || !tot.charted ? 'disabled' : ''}>${added ? 'Added to Pitch Lab log ✓' : 'Add charted pitches to Pitch Lab log'}</button></div>
      <p class="mut">Adds every pitch with a type, target and crossing spot to the pitcher's Pitch Lab log, so game accuracy shows in Session and in the player report.</p><p class="mut" id="gChMsg"></p>`
      : '<p class="mut">No pitches charted yet. While we\'re on defense, pick the pitch type and target before each pitch, then tap where it crossed.</p>');
  }
  function renderLive(R, S) {
    const off = offOf(G, S), def = other(off), bat = curBatter(G, S), B = S.bat[bat.side + ':' + bat.i], P = S.pit[def + ':' + S.pitcher[def]] || { pc: 0, st: 0 };
    const A = awayKey(G), H = homeKey(G), nm = k => esc(k === 'us' ? G.us : G.opp);
    const today = B ? `${B.h}-${B.ab}${B.bb ? ', ' + B.bb + ' BB' : ''}${B.k ? ', ' + B.k + ' K' : ''}` : 'first time up';
    const weDefend = def === 'us';
    R.innerHTML = navBar() + `<div class="glive"><div class="g-sb"><div class="sb">
      <div class="sbt"><span>${nm(A)}</span><b>${S.R[A]}</b></div><div class="sbt"><span>${nm(H)}</span><b>${S.R[H]}</b></div>
      <div class="sbm"><b>${S.over ? 'FINAL' : (S.half ? '▼ ' : '▲ ') + S.inn}</b><div class="cnt"><div><span>B</span>${dots(S.b, 3, 'bl')}</div><div><span>S</span>${dots(S.s, 2, 'st')}</div><div><span>O</span>${dots(S.outs, 2, 'ou')}</div></div><small class="cnum">${S.b}-${S.s}, ${S.outs} out${S.outs === 1 ? '' : 's'}</small></div>${diamond(S)}</div>
      <div class="ab"><div><small>AT BAT · ${nm(off)}</small><b>${esc(nameOf(G, bat))}</b><span>${today}</span></div><div><small>PITCHING · ${nm(def)}</small><b>${esc(S.pitcher[def])}</b><span>${P.pc} pitches · ${P.pc ? Math.round(P.st / P.pc * 100) : 0}% strikes</span></div></div></div>
      <div class="g-ctl">${S.over ? `<p class="final">Final: ${esc(G.us)} ${S.R.us}, ${esc(G.opp)} ${S.R.opp}</p>` : `
      ${weDefend ? callPanel() : ''}
      <div class="pbtn">
        <button data-p="B" class="b-ball">Ball</button><button data-p="CS" class="b-str">Strike<small>looking</small></button><button data-p="SS" class="b-str">Strike<small>swinging</small></button>
        <button data-p="F" class="b-foul">Foul</button><button data-p="IP" class="b-ip">In play</button><button data-p="HBP" class="b-hbp">Hit by pitch</button>
      </div>
      <div class="row rbtn">${S.bases.some(Boolean) ? Object.entries(RUNEV).map(([k, l]) => `<button data-r="${k}">${l}</button>`).join('') : ''}</div>`}<div id="gSheet"></div></div>
      <div class="g-act row"><button id="gUndo" ${G.ev.length ? '' : 'disabled'}>↶ Undo</button>${S.over ? '' : `<button id="gPit">Change pitcher</button><button id="gEnd">End half</button><button id="gFin">End game</button>`}</div>
      <ul class="glog g-log">${S.log.slice(matchMedia('(min-width:980px)').matches ? -10 : -4).reverse().map(l => `<li><b>${l.t}</b> ${esc(l.x)}</li>`).join('')}</ul></div>`;
    if (pend) renderSheet(S);
  }
  function renderSheet(S) {
    const box = $('#gSheet'); if (!box) return;
    if (pend.step === 'res') {
      box.innerHTML = `<div class="sheet"><h3>Result</h3><div class="resg">${Object.entries(RES).map(([k, l]) => `<button data-res="${k}" class="${HITS.includes(k) ? 'hitb' : ''}">${l}</button>`).join('')}</div><button data-cancel style="margin-top:8px">Cancel</button></div>`;
      return;
    }
    const rows = [];
    if (pend.kind === 'play') rows.push({ from: 'B', label: 'Batter · ' + short(G, curBatter(G, S)), dest: pend.b });
    S.bases.forEach((r, i) => { if (r) rows.push({ from: i, label: 'On ' + BASEN[i] + ' · ' + short(G, r), dest: pend.r[i] }) });
    const opts = [[0, 'Out'], [1, '1st'], [2, '2nd'], [3, '3rd'], [4, 'Scores']];
    const used = rows.filter(r => r.dest >= 1 && r.dest <= 3).map(r => r.dest), clash = used.length !== new Set(used).size;
    box.innerHTML = `<div class="sheet"><h3>${pend.kind === 'play' ? esc(RES[pend.res]) : esc(RUNEV[pend.kind])}</h3>
      ${pend.kind === 'play' ? `<p class="mut">Fielder (optional)</p><div class="fld">${Object.entries(POS).map(([k, l]) => `<button data-fld="${k}" class="${pend.fld == k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="mut">Tap where the ball went (optional)</p>${fieldSvg(pend.loc)}` : ''}
      <p class="mut">Where did everyone end up?</p>
      ${rows.map(r => `<div class="rrow"><span>${esc(r.label)}</span><div>${opts.filter(([v]) => v === 0 || v === 4 || r.from === 'B' || v > r.from).map(([v, l]) => `<button data-mv="${r.from}" data-to="${v}" class="${r.dest === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`).join('')}
      ${clash ? '<p class="warn">Two runners can\'t end on the same base.</p>' : ''}
      <div class="row" style="margin-top:10px"><button class="pri" data-save ${clash ? 'disabled' : ''} style="flex:1">Save</button><button data-cancel>Cancel</button></div></div>`;
    box.scrollIntoView({ block: 'nearest' });
  }
  const fieldSvg = loc => `<svg viewBox="0 0 200 170" class="field" id="gField" aria-label="Field: tap where the ball went"><path d="M100 160 L10 70 A127 127 0 0 1 190 70 Z" fill="light-dark(#d7f5e3,#163a2a)" stroke="currentColor" stroke-opacity=".3"/><path d="M100 160 L60 120 L100 80 L140 120 Z" fill="light-dark(#f1c9a7,#5a3a26)" stroke="currentColor" stroke-opacity=".3"/>${loc ? `<circle cx="${loc.x}" cy="${loc.y}" r="7" fill="#ff2e8a" stroke="#fff" stroke-width="2"/>` : ''}</svg>`;

  function renderBox(R, S) {
    const A = awayKey(G), H = homeKey(G), n = Math.max(G.innings, S.inn);
    const lineRow = k => `<tr><td>${esc(k === 'us' ? G.us : G.opp)}</td>${Array.from({ length: n }, (_, i) => `<td class="n">${S.line[k][i] ?? ''}</td>`).join('')}<td class="n"><b>${S.R[k]}</b></td><td class="n">${S.H[k]}</td><td class="n">${S.E[k]}</td></tr>`;
    const batT = side => { const L = lineup(G, side); let rows = ''; const tot = { ab: 0, r: 0, h: 0, rbi: 0, bb: 0, k: 0 }; L.forEach((p, i) => { const b = S.bat[side + ':' + i]; if (!b) return; for (const k in tot) tot[k] += b[k]; rows += `<tr><td>${esc((p.num ? '#' + p.num + ' ' : '') + p.name)}${p.pos ? ' <span class="mut">' + esc(p.pos) + '</span>' : ''}</td><td class="n">${b.ab}</td><td class="n">${b.r}</td><td class="n">${b.h}</td><td class="n">${b.rbi}</td><td class="n">${b.bb}</td><td class="n">${b.k}</td><td>${[b.d2 && b.d2 + '×2B', b.d3 && b.d3 + '×3B', b.hr && b.hr + '×HR', b.sb && b.sb + ' SB', b.hbp && b.hbp + ' HBP'].filter(Boolean).join(', ')}</td></tr>` }); return `<table><tr><th>${esc(side === 'us' ? G.us : G.opp)}</th><th class="n">AB</th><th class="n">R</th><th class="n">H</th><th class="n">RBI</th><th class="n">BB</th><th class="n">K</th><th>XBH/SB</th></tr>${rows}<tr><td><b>Totals</b></td>${['ab', 'r', 'h', 'rbi', 'bb', 'k'].map(k => `<td class="n"><b>${tot[k]}</b></td>`).join('')}<td></td></tr></table>` };
    const pit = Object.values(S.pit).filter(p => p.pc || p.outs);
    const ip = o => Math.floor(o / 3) + '.' + (o % 3);
    const pitT = `<table><tr><th>Pitcher</th><th class="n">IP</th><th class="n">PC</th><th class="n">Str%</th><th class="n">H</th><th class="n">R</th><th class="n">BB</th><th class="n">K</th></tr>${pit.map(p => `<tr><td>${esc(p.name)} <span class="mut">${esc(p.side === 'us' ? G.us : G.opp)}</span></td><td class="n">${ip(p.outs)}</td><td class="n">${p.pc}</td><td class="n">${p.pc ? Math.round(p.st / p.pc * 100) : 0}</td><td class="n">${p.h}</td><td class="n">${p.r}</td><td class="n">${p.bb + p.hbp}</td><td class="n">${p.k}</td></tr>`).join('')}</table>`;
    const mix = pit.filter(p => p.side === 'us' && Object.keys(p.types).length).map(p => `<p><b>${esc(p.name)} pitch mix:</b> ${Object.entries(p.types).sort((a, b) => b[1] - a[1]).map(([t, c]) => `${esc(t)} ${c}`).join(' · ')}</p>`).join('');
    const spr = S.log.filter(l => l.loc && l.side === 'us');
    R.innerHTML = navBar() + `<div class="scroll"><table class="lsc"><tr><th></th>${Array.from({ length: n }, (_, i) => `<th class="n">${i + 1}</th>`).join('')}<th class="n">R</th><th class="n">H</th><th class="n">E</th></tr>${lineRow(A)}${lineRow(H)}</table></div>
      <h3>Batting</h3><div class="scroll">${batT('us')}</div><div class="scroll" style="margin-top:12px">${batT('opp')}</div>
      <h3>Pitching</h3><div class="scroll">${pitT}</div>${mix}
      ${spr.length ? `<h3>${esc(G.us)} spray chart</h3><svg viewBox="0 0 200 170" class="field" style="max-width:340px"><path d="M100 160 L10 70 A127 127 0 0 1 190 70 Z" fill="light-dark(#d7f5e3,#163a2a)"/><path d="M100 160 L60 120 L100 80 L140 120 Z" fill="light-dark(#f1c9a7,#5a3a26)"/>${spr.map(l => `<circle cx="${l.loc.x}" cy="${l.loc.y}" r="6" fill="${l.hit ? '#00b894' : '#ec2f3b'}" stroke="#fff" stroke-width="1.5"><title>${esc(l.x)}</title></circle>`).join('')}</svg><p class="mut"><span class="dot" style="background:#00b894"></span>hit <span class="dot" style="background:#ec2f3b"></span>out or error</p>` : ''}
      <div class="row" style="margin-top:12px"><button class="pri" id="gSend">Send to coach</button><button id="gCopy">Copy game summary</button><button id="gCsv">Download plays CSV</button></div><p class="mut" id="gMsg"></p>`;
  }
  function renderPlays(R, S) {
    R.innerHTML = navBar() + `<ul class="glog full">${S.log.slice().reverse().map(l => `<li><b>${l.t}</b> ${esc(l.x)}</li>`).join('') || '<li class="mut">No plays yet.</li>'}</ul>`;
  }
  function summary(S) { return `${G.us} ${S.R.us}, ${G.opp} ${S.R.opp}${S.over ? ' (Final)' : ' (' + (S.half ? 'Bot ' : 'Top ') + S.inn + ')'} — ${G.date}\n` + S.log.map(l => (l.t ? l.t + ' ' : '') + l.x).join('\n') }

  function push(e) { G.ev.push(e); save(); pickedType = null; tgt = null; act = null; zmode = 'tg'; pend = null; render() }
  document.addEventListener('click', e => {
    const t = e.target.closest('button,[data-open],svg#gField,svg#gZone'); if (!t || !t.closest('#gameRoot')) return;
    if (t.dataset.gv) { view = t.dataset.gv; if (view === 'list') G = null; pend = null; render(); return }
    if (t.dataset.open) { G = games.find(g => g.id === t.dataset.open); view = 'live'; render(); return }
    if (t.dataset.del) { const i = games.findIndex(g => g.id === t.dataset.del); if (t.classList.contains('armed')) { games.splice(i, 1); save(); render() } else { t.classList.add('armed'); t.textContent = 'Delete?'; setTimeout(() => render(), 3000) } return }
    if (!G) return;
    const S = replay(G);
    if (t.dataset.zm) { zmode = t.dataset.zm; render(); return }
    if (t.id === 'gZClear') { tgt = null; act = null; zmode = 'tg'; render(); return }
    if (t.dataset.chf) { chFilter = t.dataset.chf; render(); return }
    if (t.id === 'gToLog') {
      const ent = S.chart.filter(p => p.pt && p.tg && p.ac).map(p => ({ d: G.date, game: G.id, type: p.pt, hand: G.hand || 'R', name: p.pitcher, target: { c: p.tg.c, r: p.tg.r }, actual: { x: p.ac.x, y: p.ac.y }, move: null, faults: [], notes: `Game vs ${G.opp}, ${p.batter}, ${p.cnt} count`, date: G.date }));
      if (window.PitchLabAddPitches) { window.PitchLabAddPitches(ent); render(); const m = $('#gChMsg'); if (m) m.textContent = `Added ${ent.length} pitches.` } return
    }
    if (t.id === 'gZone') { const pt = t.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(t.getScreenCTM().inverse()), x = Math.max(-.1, Math.min(5.1, q.x / 50)), y = Math.max(-.1, Math.min(5.1, q.y / 50));
      if (zmode === 'tg') { tgt = { c: Math.min(4, Math.max(0, Math.floor(x))), r: Math.min(4, Math.max(0, Math.floor(y))) }; zmode = 'ac' } else act = { x: +x.toFixed(2), y: +y.toFixed(2) };
      render(); return }
    if (t.dataset.pt) { pickedType = pickedType === t.dataset.pt ? null : t.dataset.pt; render(); return }
    if (t.dataset.p) { if (t.dataset.p === 'IP') { pend = { step: 'res', kind: 'play', pt: pickedType, tg: tgt, ac: act }; render() } else push({ t: 'pitch', r: t.dataset.p, pt: pickedType || undefined, tg: tgt || undefined, ac: act || undefined }); return }
    if (t.dataset.r) { const k = t.dataset.r, out = ['CS', 'PO'].includes(k); const lead = [2, 1, 0].find(i => S.bases[i]); pend = { step: 'run', kind: k, r: [0, 1, 2].map(i => S.bases[i] ? (out ? (i === lead ? 0 : i + 1) : Math.min(4, i + 2)) : null) }; render(); return }
    if (t.dataset.res) { const d = defaults(t.dataset.res, S.bases); pend = { ...pend, step: 'run', res: t.dataset.res, b: d.b, r: d.r, fld: null, loc: null }; render(); return }
    if (t.dataset.fld) { pend.fld = pend.fld == t.dataset.fld ? null : +t.dataset.fld; render(); return }
    if (t.id === 'gField') { const svg = t, pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(svg.getScreenCTM().inverse()); pend.loc = { x: Math.round(q.x), y: Math.round(q.y) }; render(); return }
    if (t.dataset.mv !== undefined) { const f = t.dataset.mv, to = +t.dataset.to; if (f === 'B') pend.b = to; else pend.r[+f] = to; render(); return }
    if (t.hasAttribute('data-cancel')) { pend = null; render(); return }
    if (t.hasAttribute('data-save')) {
      const moves = []; if (pend.kind === 'play') moves.push({ from: 'B', to: pend.b }); pend.r.forEach((d, i) => { if (S.bases[i] && d !== i + 1) moves.push({ from: i, to: d }) });
      if (pend.kind === 'play') push({ t: 'play', res: pend.res, fld: pend.fld || undefined, loc: pend.loc || undefined, pt: pend.pt || undefined, tg: pend.tg || undefined, ac: pend.ac || undefined, moves }); else push({ t: 'run', kind: pend.kind, moves }); return
    }
    if (t.id === 'gUndo') { G.ev.pop(); if (G.final) delete G.final; save(); pend = null; render(); return }
    if (t.id === 'gEnd') { push({ t: 'endhalf' }); return }
    if (t.id === 'gFin') { if (t.classList.contains('armed')) push({ t: 'final' }); else { t.classList.add('armed'); t.textContent = 'Tap again to end'; setTimeout(() => render(), 3000) } return }
    if (t.id === 'gPit') { const box = $('#gSheet'), side = other(offOf(G, S)); const names = side === 'us' ? G.lu.us.map(p => p.name) : []; box.innerHTML = `<div class="sheet"><h3>New pitcher</h3><input id="gNewP" list="gPList" placeholder="Name"><datalist id="gPList">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist><div class="row" style="margin-top:8px"><button class="pri" id="gPitOk">Change</button><button data-cancel>Cancel</button></div></div>`; $('#gNewP').focus(); return }
    if (t.id === 'gPitOk') { const v = $('#gNewP').value.trim(); if (v) push({ t: 'pitcher', side: other(offOf(G, S)), name: v }); return }
    if (t.id === 'gSend') { if (window.PitchLabTeam) window.PitchLabTeam.sendGame(G, $('#gMsg')); return }
    if (t.id === 'gCopy') { navigator.clipboard.writeText(summary(S)).then(() => $('#gMsg').textContent = 'Copied.', () => $('#gMsg').textContent = 'Copy was blocked.'); return }
    if (t.id === 'gCsv') { const rows = [['inning', 'play']].concat(S.log.map(l => [l.t, l.x])); const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `game-${G.date}-${G.opp.replace(/[^a-z0-9]+/gi, '-')}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000); return }
  });
  document.addEventListener('click', e => { const b = e.target.closest('[data-go="game"]'); if (b) { if (G && view === 'list') view = 'live'; render() } });
  window.PitchLabGame = {
    replay, defaults, apply, render, _set: (g) => { G = g; view = 'live' },
    getGames: () => games,
    importGame(g) {
      if (!g || !g.id || !Array.isArray(g.ev) || !g.lu || !g.p) return false;
      const i = games.findIndex(x => x.id === g.id);
      if (i >= 0) { if (games[i].ev.length > g.ev.length || JSON.stringify(games[i].ev) === JSON.stringify(g.ev)) return false; games[i] = g; if (G && G.id === g.id) G = g }
      else games.push(g);
      games.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); save(); render(); return true;
    }
  };
})();
