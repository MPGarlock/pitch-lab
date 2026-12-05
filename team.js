/* Pitch Lab — Team: roster, lineup builder, season stats, and sharing lineups/games between coach and scorer devices. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const POSL = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DP', 'FLEX', 'EH', 'BENCH'];
  const uid = () => Math.random().toString(36).slice(2, 9);

  let T = {};
  try { T = JSON.parse(localStorage.getItem('pitchlab.team')) || {} } catch (e) { }
  T = Object.assign({ name: '', roster: [], lineup: [], pitcher: '', updated: 0 }, T);
  const save = () => { T.updated = Date.now(); try { localStorage.setItem('pitchlab.team', JSON.stringify(T)) } catch (e) { } };
  const P = id => T.roster.find(p => p.id === id);
  const label = p => p ? (p.num ? '#' + p.num + ' ' : '') + p.name : '?';

  /* ---------- relay + share links ---------- */
  const coachCfg = () => { try { return JSON.parse(localStorage.getItem('pitchlab.coach')) || {} } catch (e) { return {} } };
  function relay() { const c = coachCfg(), r = c.relay || {}; const team = r.team || (c.rx && c.rx.team) || ''; return { url: (r.url || '').replace(/\/+$/, ''), team, pin: r.pin || '' } }
  async function api(path, body) {
    const R = relay(); if (!R.url || !R.team) throw new Error('Set up the relay first (Coach → Watches or Receive calls).');
    const r = await fetch(R.url + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ team: R.team, pin: R.pin, ...body }) } : {});
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'relay error ' + r.status); return j;
  }
  const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)) };
  async function pack(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    if (typeof CompressionStream === 'undefined') return 'j' + b64u(bytes);
    const z = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    let s = ''; for (let i = 0; i < z.length; i += 8192) s += String.fromCharCode(...z.subarray(i, i + 8192));
    return 'z' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function unpack(s) {
    const raw = unb64u(s.slice(1));
    const bytes = s[0] === 'z' ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : raw;
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  const base = () => location.href.split('#')[0];
  async function shareLink(kind, obj) { return `${base()}#share=${kind}.${await pack(obj)}` }
  async function copyOrShare(url, title, msgEl) {
    try { if (navigator.share) { await navigator.share({ title, url }); msgEl && (msgEl.textContent = 'Shared.'); return } } catch (e) { if (e && e.name === 'AbortError') return }
    try { await navigator.clipboard.writeText(url); msgEl && (msgEl.textContent = 'Link copied — text it to the scorer.') } catch (e) { msgEl && (msgEl.textContent = 'Copy blocked. Long-press to copy: ' + url) }
  }

  /* lineup as the Game tab wants it */
  function nextLineup() {
    if (!T.lineup.length) return null;
    const lu = T.lineup.map(s => { const p = P(s.id); return p ? { num: p.num || '', name: p.name, pos: s.pos || p.pos || '' } : null }).filter(Boolean);
    const pit = P(T.pitcher);
    return { team: T.name, lu, pitcher: pit ? pit.name : '', hand: pit ? (pit.throws || 'R') : 'R', updated: T.updated };
  }
  function lineupPayload() { return { name: T.name, roster: T.roster, lineup: T.lineup, pitcher: T.pitcher, updated: T.updated } }
  function applyLineup(d) { if (!d || !Array.isArray(d.roster)) throw new Error('Not a lineup'); T.name = d.name || T.name; T.roster = d.roster; T.lineup = d.lineup || []; T.pitcher = d.pitcher || ''; save() }
  async function pullLineup() { const j = await api('/data?team=' + encodeURIComponent(relay().team) + '&key=lineup'); if (!j.value) throw new Error('No lineup published yet.'); applyLineup(j.value); return nextLineup() }

  /* games → coach */
  async function sendGame(g, msgEl) {
    const R = relay();
    if (R.url && R.team) { try { await api('/data', { key: 'game:' + g.id, value: g }); msgEl && (msgEl.textContent = 'Sent to the team ✓'); return } catch (e) { msgEl && (msgEl.textContent = 'Relay failed (' + e.message + ') — sharing a link instead.') } }
    await copyOrShare(await shareLink('G', g), `${g.us} vs ${g.opp}`, msgEl);
  }
  async function pullGames() { const j = await api('/games?team=' + encodeURIComponent(relay().team)); let n = 0; for (const g of j.games || []) if (window.PitchLabGame.importGame(g)) n++; return n }

  /* incoming share links */
  async function checkHash() {
    const m = location.hash.match(/^#share=([LG])\.(.+)$/); if (!m) return;
    let data; try { data = await unpack(m[2]) } catch (e) { banner('That share link is damaged or incomplete.'); return }
    if (m[1] === 'L') banner(`Lineup for <b>${esc(data.name || 'your team')}</b> (${(data.lineup || []).length} hitters).`, 'Use this lineup', () => { applyLineup(data); location.hash = ''; done('Lineup loaded — start the game in the Game tab.') });
    else banner(`Game <b>${esc(data.us)} vs ${esc(data.opp)}</b> on ${esc(data.date)}.`, 'Add to my games', () => { window.PitchLabGame.importGame(data); location.hash = ''; done('Game added — it counts in Coach → Team stats.') });
  }
  function banner(html, btn, fn) {
    let b = $('#shareBanner'); if (!b) { b = document.createElement('div'); b.id = 'shareBanner'; b.className = 'sharebar'; document.body.prepend(b) }
    b.innerHTML = `<span>${html}</span>${btn ? `<button class="pri" id="sbGo">${btn}</button>` : ''}<button id="sbX" aria-label="Dismiss">✕</button>`;
    if (btn) $('#sbGo').onclick = fn; $('#sbX').onclick = () => { b.remove(); if (location.hash.startsWith('#share=')) history.replaceState(null, '', base()) };
  }
  function done(t) { const b = $('#shareBanner'); if (b) b.innerHTML = `<span>${esc(t)}</span><button id="sbX">OK</button>`, $('#sbX').onclick = () => { b.remove(); history.replaceState(null, '', base()) } }
  window.addEventListener('hashchange', checkHash); setTimeout(checkHash, 300);

  /* ---------- season stats ---------- */
  function seasonStats(filter) {
    const G = window.PitchLabGame, games = G.getGames().filter(filter || (() => true));
    const bat = {}, pit = {}; let W = 0, L = 0, Tie = 0;
    for (const g of games) {
      const S = G.replay(g);
      if (S.over || g.final) { if (S.R.us > S.R.opp) W++; else if (S.R.us < S.R.opp) L++; else Tie++ }
      g.lu.us.forEach((p, i) => { const b = S.bat['us:' + i]; if (!b) return; const k = p.name; const a = bat[k] ??= { name: p.name, num: p.num, g: 0, pa: 0, ab: 0, r: 0, h: 0, d2: 0, d3: 0, hr: 0, rbi: 0, bb: 0, k: 0, hbp: 0, sb: 0 }; a.g++; for (const f of ['pa', 'ab', 'r', 'h', 'd2', 'd3', 'hr', 'rbi', 'bb', 'k', 'hbp', 'sb']) a[f] += b[f]; if (p.num) a.num = p.num });
      Object.values(S.pit).filter(x => x.side === 'us').forEach(x => { const a = pit[x.name] ??= { name: x.name, g: 0, outs: 0, pc: 0, st: 0, h: 0, r: 0, bb: 0, k: 0, hbp: 0, fp: 0, fps: 0, sp: 0, spot: 0 }; a.g++; for (const f of ['outs', 'pc', 'st', 'h', 'r', 'bb', 'k', 'hbp']) a[f] += x[f] });
      S.chart.forEach(c => { const a = pit[c.pitcher]; if (!a) return; if (c.first) { a.fp++; if (c.r !== 'B' && c.r !== 'HBP') a.fps++ } if (c.tg && c.ac) { a.sp++; if (Math.floor(c.ac.x) === c.tg.c && Math.floor(c.ac.y) === c.tg.r) a.spot++ } });
    }
    return { games, bat: Object.values(bat), pit: Object.values(pit), W, L, Tie };
  }
  const avg3 = (n, d) => d ? (n / d).toFixed(3).replace(/^0/, '') : '—';

  /* ---------- UI ---------- */
  let sortKey = 'ops', msg = '';
  function render(view) {
    const R = $('#teamRoot'); if (!R) return;
    if (view === 'stats') return renderStats(R);
    renderTeam(R);
  }
  function renderTeam(R) {
    const inLu = new Set(T.lineup.map(s => s.id)), bench = T.roster.filter(p => !inLu.has(p.id));
    const rel = relay();
    R.innerHTML = `<div class="tgrid"><div>
      <h3>Roster</h3>
      <label class="mut">Team name<input id="tName" value="${esc(T.name)}" placeholder="e.g. Space Majors 12U" style="width:100%"></label>
      <div class="roster">${T.roster.map(p => `<div class="rp" data-id="${p.id}">
        <input class="rn" data-f="num" value="${esc(p.num)}" placeholder="#" inputmode="numeric" aria-label="Number">
        <input data-f="name" value="${esc(p.name)}" placeholder="Name" aria-label="Name">
        <select data-f="pos" aria-label="Main position">${['', ...POSL.slice(0, 12)].map(x => `<option ${p.pos === x ? 'selected' : ''} value="${x}">${x || 'Pos'}</option>`).join('')}</select>
        <select data-f="bats" aria-label="Bats">${['R', 'L', 'S'].map(x => `<option ${p.bats === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <select data-f="throws" aria-label="Throws">${['R', 'L'].map(x => `<option ${p.throws === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <button data-rdel="${p.id}" aria-label="Remove player">✕</button></div>`).join('') || '<p class="mut">No players yet.</p>'}</div>
      <div class="row" style="margin-top:8px"><button id="tAdd">+ Add player</button><button id="tPasteBtn">Paste a list</button></div>
      <div id="tPasteBox" hidden><textarea id="tPaste" rows="6" placeholder="12 Ava M SS&#10;7 Riley P P&#10;One player per line: number, name, position" style="width:100%;margin-top:8px"></textarea><button class="pri" id="tPasteGo">Add these players</button></div>
      <p class="mut">Columns: number, name, main position, bats (R/L/S), throws.</p>
    </div><div>
      <h3>Next game lineup</h3>
      <ol class="lu">${T.lineup.map((s, i) => { const p = P(s.id); return p ? `<li><span class="lun">${i + 1}</span><b>${esc(label(p))}</b><select data-lpos="${i}" aria-label="Position">${POSL.slice(0, 12).map(x => `<option ${(s.pos || p.pos) === x ? 'selected' : ''}>${x}</option>`).join('')}</select><button data-up="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button data-down="${i}" aria-label="Move down" ${i < T.lineup.length - 1 ? '' : 'disabled'}>↓</button><button data-lout="${i}" aria-label="Take out of lineup">✕</button></li>` : '' }).join('')}</ol>
      ${bench.length ? `<p class="grp">Bench — tap to add to the lineup</p><div class="ptypes wrap">${bench.map(p => `<button data-lin="${p.id}">${esc(label(p))}</button>`).join('')}</div>` : ''}
      <label class="mut" style="display:block;margin-top:10px">Starting pitcher<select id="tPit" style="width:100%">${['', ...T.roster.map(p => p.id)].map(id => `<option value="${id}" ${T.pitcher === id ? 'selected' : ''}>${id ? esc(label(P(id))) : '— choose —'}</option>`).join('')}</select></label>
      <h3>Get it to the scorer</h3>
      <p class="mut">On this device the lineup fills in automatically when you start a game. For a scorer on another phone or iPad:</p>
      <div class="row"><button class="pri" id="tLink" ${T.lineup.length ? '' : 'disabled'}>Text a lineup link</button><button id="tPub" ${T.lineup.length && rel.url && rel.pin ? '' : 'disabled'}>Publish to team relay</button></div>
      <p class="mut">${rel.url && rel.pin ? `Scorers who enter team code “${esc(rel.team)}” can tap “Load team lineup” in Game setup.` : 'Publishing needs the relay set up under Watches (optional — the link works without it).'}</p>
      <p class="mut" id="tMsg">${esc(msg)}</p>
    </div></div>`;
    msg = '';
  }
  function renderStats(R) {
    const st = seasonStats(), rel = relay();
    const bt = st.bat.map(b => { const tb = b.h + b.d2 + 2 * b.d3 + 3 * b.hr, obpD = b.ab + b.bb + b.hbp; return { ...b, avg: b.ab ? b.h / b.ab : 0, obp: obpD ? (b.h + b.bb + b.hbp) / obpD : 0, slg: b.ab ? tb / b.ab : 0, tb } }).map(b => ({ ...b, ops: b.obp + b.slg }));
    bt.sort((a, b) => (b[sortKey] ?? 0) - (a[sortKey] ?? 0));
    const tot = bt.reduce((t, b) => { for (const f of ['pa', 'ab', 'r', 'h', 'd2', 'd3', 'hr', 'rbi', 'bb', 'k', 'hbp', 'sb', 'tb']) t[f] = (t[f] || 0) + b[f]; return t }, {});
    const ip = o => Math.floor(o / 3) + '.' + (o % 3), pct = (n, d) => d ? Math.round(n / d * 100) + '%' : '—';
    const th = (k, l) => `<th class="n"><button class="sortb ${sortKey === k ? 'on' : ''}" data-sort="${k}">${l}</button></th>`;
    R.innerHTML = `<div class="kpis"><div class="stat"><b>${st.W}-${st.L}${st.Tie ? '-' + st.Tie : ''}</b><span>record (${st.games.length} game${st.games.length === 1 ? '' : 's'})</span></div><div class="stat"><b>${avg3(tot.h || 0, tot.ab || 0)}</b><span>team average</span></div><div class="stat"><b>${(tot.r || 0)}</b><span>runs scored</span></div></div>
      <div class="row" style="margin:10px 0"><button id="tPull" ${rel.url && rel.team ? '' : 'disabled'}>Get games from team relay</button><span class="mut" id="tsMsg">${rel.url ? '' : 'Scorers can also text you a game link (Game → Box score → Send to coach).'}</span></div>
      ${bt.length ? `<h3>Batting</h3><div class="scroll"><table class="stt"><tr><th>Player</th>${th('g', 'G')}${th('pa', 'PA')}${th('ab', 'AB')}${th('h', 'H')}${th('d2', '2B')}${th('d3', '3B')}${th('hr', 'HR')}${th('r', 'R')}${th('rbi', 'RBI')}${th('bb', 'BB')}${th('k', 'K')}${th('sb', 'SB')}${th('avg', 'AVG')}${th('obp', 'OBP')}${th('slg', 'SLG')}${th('ops', 'OPS')}</tr>
        ${bt.map(b => `<tr><td>${esc((b.num ? '#' + b.num + ' ' : '') + b.name)}</td>${['g', 'pa', 'ab', 'h', 'd2', 'd3', 'hr', 'r', 'rbi', 'bb', 'k', 'sb'].map(f => `<td class="n">${b[f]}</td>`).join('')}<td class="n">${avg3(b.h, b.ab)}</td><td class="n">${avg3(b.h + b.bb + b.hbp, b.ab + b.bb + b.hbp)}</td><td class="n">${avg3(b.tb, b.ab)}</td><td class="n"><b>${b.ab ? (b.obp + b.slg).toFixed(3).replace(/^0/, '') : '—'}</b></td></tr>`).join('')}
        <tr><td><b>Team</b></td><td></td>${['pa', 'ab', 'h', 'd2', 'd3', 'hr', 'r', 'rbi', 'bb', 'k', 'sb'].map(f => `<td class="n"><b>${tot[f] || 0}</b></td>`).join('')}<td class="n"><b>${avg3(tot.h, tot.ab)}</b></td><td class="n">${avg3(tot.h + tot.bb + tot.hbp, tot.ab + tot.bb + tot.hbp)}</td><td class="n">${avg3(tot.tb, tot.ab)}</td><td></td></tr></table></div>
      <h3>Pitching</h3><div class="scroll"><table class="stt"><tr><th>Pitcher</th><th class="n">G</th><th class="n">IP</th><th class="n">PC</th><th class="n">Str%</th><th class="n">1st-pitch K%</th><th class="n">On spot</th><th class="n">H</th><th class="n">R</th><th class="n">BB</th><th class="n">K</th><th class="n">K/BB</th></tr>
        ${st.pit.map(p => `<tr><td>${esc(p.name)}</td><td class="n">${p.g}</td><td class="n">${ip(p.outs)}</td><td class="n">${p.pc}</td><td class="n">${pct(p.st, p.pc)}</td><td class="n">${pct(p.fps, p.fp)}</td><td class="n">${pct(p.spot, p.sp)}</td><td class="n">${p.h}</td><td class="n">${p.r}</td><td class="n">${p.bb + p.hbp}</td><td class="n">${p.k}</td><td class="n">${p.bb ? (p.k / p.bb).toFixed(1) : p.k ? '∞' : '—'}</td></tr>`).join('')}</table></div>
      <p class="mut">Stats come from every game scored in the Game tab on this device, plus games sent from your scorers. OBP here leaves out sac flies. Tap a column to sort.</p>
      <div class="row"><button id="tCsv">Download season CSV</button></div>` : '<p class="mut">No games yet. Score a game in the Game tab, or get games from your scorer.</p>'}`;
  }

  function lineupFromRoster() { T.lineup = T.roster.filter(p => p.pos !== 'BENCH').slice(0, 12).map(p => ({ id: p.id, pos: p.pos })); }
  document.addEventListener('input', e => {
    const el = e.target; if (!el.closest('#teamRoot')) return;
    if (el.id === 'tName') { T.name = el.value; save(); return }
    const row = el.closest('.rp'); if (row && el.dataset.f) { const p = P(row.dataset.id); if (p) { p[el.dataset.f] = el.value; save() } }
  });
  document.addEventListener('change', e => {
    const el = e.target; if (!el.closest('#teamRoot')) return;
    if (el.dataset.lpos !== undefined) { T.lineup[+el.dataset.lpos].pos = el.value; save() }
    if (el.id === 'tPit') { T.pitcher = el.value; save() }
    if (el.closest('.rp') && el.tagName === 'SELECT' || el.dataset.f === 'name' || el.dataset.f === 'num') render('team');
  });
  document.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t || !t.closest('#teamRoot')) return;
    if (t.id === 'tAdd') { const p = { id: uid(), num: '', name: '', pos: '', bats: 'R', throws: 'R' }; T.roster.push(p); save(); render('team'); const inp = document.querySelector(`.rp[data-id="${p.id}"] [data-f=name]`); inp && inp.focus(); return }
    if (t.id === 'tPasteBtn') { $('#tPasteBox').hidden = !$('#tPasteBox').hidden; return }
    if (t.id === 'tPasteGo') {
      const lines = $('#tPaste').value.split('\n').map(l => l.trim()).filter(Boolean);
      for (const l of lines) { const m = l.match(/^#?(\d{1,3})\s+(.*)$/); let num = '', rest = l; if (m) { num = m[1]; rest = m[2] } const pm = rest.match(/\s+(P|C|1B|2B|3B|SS|LF|CF|RF|DP|FLEX|EH|UT|OF|IF)$/i); const pos = pm ? pm[1].toUpperCase() : ''; if (pm) rest = rest.slice(0, pm.index); T.roster.push({ id: uid(), num, name: rest.trim(), pos: POSL.includes(pos) ? pos : '', bats: 'R', throws: 'R' }) }
      if (!T.lineup.length) lineupFromRoster(); save(); render('team'); return
    }
    if (t.dataset.rdel) { if (t.classList.contains('armed')) { T.roster = T.roster.filter(p => p.id !== t.dataset.rdel); T.lineup = T.lineup.filter(s => s.id !== t.dataset.rdel); if (T.pitcher === t.dataset.rdel) T.pitcher = ''; save(); render('team') } else { t.classList.add('armed'); t.textContent = 'Remove?'; setTimeout(() => render('team'), 3000) } return }
    if (t.dataset.lin) { const p = P(t.dataset.lin); T.lineup.push({ id: p.id, pos: p.pos }); save(); render('team'); return }
    if (t.dataset.lout !== undefined) { T.lineup.splice(+t.dataset.lout, 1); save(); render('team'); return }
    if (t.dataset.up !== undefined) { const i = +t.dataset.up;[T.lineup[i - 1], T.lineup[i]] = [T.lineup[i], T.lineup[i - 1]]; save(); render('team'); return }
    if (t.dataset.down !== undefined) { const i = +t.dataset.down;[T.lineup[i + 1], T.lineup[i]] = [T.lineup[i], T.lineup[i + 1]]; save(); render('team'); return }
    if (t.id === 'tLink') { await copyOrShare(await shareLink('L', lineupPayload()), (T.name || 'Team') + ' lineup', $('#tMsg')); return }
    if (t.id === 'tPub') { try { await api('/data', { key: 'lineup', value: lineupPayload() }); $('#tMsg').textContent = 'Published ✓ — scorers can load it now.' } catch (err) { $('#tMsg').textContent = 'Could not publish: ' + err.message } return }
    if (t.dataset.sort) { sortKey = t.dataset.sort; render('stats'); return }
    if (t.id === 'tPull') { const m = $('#tsMsg'); m.textContent = 'Checking…'; try { const n = await pullGames(); render('stats'); $('#tsMsg').textContent = n ? `Added or updated ${n} game${n === 1 ? '' : 's'}.` : 'No new games.' } catch (err) { m.textContent = err.message } return }
    if (t.id === 'tCsv') {
      const st = seasonStats(), rows = [['player', 'G', 'PA', 'AB', 'H', '2B', '3B', 'HR', 'R', 'RBI', 'BB', 'K', 'HBP', 'SB']].concat(st.bat.map(b => [b.name, b.g, b.pa, b.ab, b.h, b.d2, b.d3, b.hr, b.r, b.rbi, b.bb, b.k, b.hbp, b.sb]));
      const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n'), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'season-stats.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000); return
    }
  });

  window.PitchLabTeam = { render, nextLineup, pullLineup, sendGame, relay, seasonStats, _pack: pack, _unpack: unpack };
})();
