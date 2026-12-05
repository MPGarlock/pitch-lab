/* Pitch Lab — Coach play calling: call sheets, coded wristband cards, call pad, and watch delivery via a push relay. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PITCHES = ['Fastball', 'Drop', 'Rise', 'Curve', 'Screw', 'Change-up', 'Drop-curve', 'Rise-curve'];
  const LOCS = ['In', 'Away', 'Up', 'Down', 'Up & in', 'Up & away', 'Down & in', 'Down & away', 'Middle'];
  const DEF_GROUPS = {
    'Positioning': ['Infield in', 'Infield back', 'Corners in', 'Middle in (DP depth)', 'Outfield in', 'Outfield back', 'No doubles (guard lines)', 'Shift left', 'Shift right', 'Slapper D: SS & 3B in'],
    'Running game': ['Ready: steal of 2nd', 'Ready: steal of 3rd', 'Pitchout', 'Pickoff 1st', 'Pickoff 2nd', 'Pickoff 3rd', 'Look runner back', '1st & 3rd: throw through', '1st & 3rd: fake, throw 3rd', '1st & 3rd: cut by middle IF', '1st & 3rd: hold the ball'],
    'Dropped 3rd & catcher': ['Dropped 3rd: throw to 1st', 'Dropped 3rd: tag batter', 'Block everything (runner on 3rd)', 'Back-pick 1st', 'Back-pick 3rd'],
    'Bunt defense': ['Bunt D: standard', 'Bunt D: crash', 'Bunt D: wheel', 'Bunt D: get the sure out'],
    'Pitching plan': ['Waste / chase pitch', 'Pitch around', 'Intentional walk', 'Pound the zone', 'Change speeds', 'Elevate (rise up)'],
    'Situations': ['Get the sure out', 'Play at the plate', 'Cut 2nd runner at 3rd', 'Infield fly reminder', 'Count the outs']
  };
  const OFF_GROUPS = {
    'Hitting': ['Swing away', 'Take', 'Take until a strike', 'Hit & run', 'Sac bunt', 'Drag bunt', 'Push bunt', 'Slap', 'Power slap', 'Fake bunt, slash', 'Squeeze', 'Safety squeeze'],
    'Running': ['Steal', 'Delayed steal', 'Double steal', 'Steal 3rd', 'Bunt & run', 'Go on contact', 'Read the dirt ball', 'Freeze on line drive', 'Tag up on fly', 'Run on dropped 3rd', 'Extra base on throw'],
    '1st & 3rd': ['1st & 3rd: steal, R3 holds', '1st & 3rd: steal, R3 breaks on throw', '1st & 3rd: early break, get in a rundown']
  };
  const DEF_PLAYS = Object.values(DEF_GROUPS).flat(), OFF_PLAYS = Object.values(OFF_GROUPS).flat();
  const SHORT = { Fastball: 'FB', Drop: 'DROP', Rise: 'RISE', Curve: 'CURVE', Screw: 'SCREW', 'Change-up': 'CHANGE', 'Drop-curve': 'DROP-CURVE', 'Rise-curve': 'RISE-CURVE' };
  const ARROW = { In: '← in', Away: 'away →', Up: '↑ up', Down: '↓ down', 'Up & in': '↖ up in', 'Up & away': '↗ up away', 'Down & in': '↙ down in', 'Down & away': '↘ down away', Middle: '● middle' };

  let C = {};
  try { C = JSON.parse(localStorage.getItem('pitchlab.coach')) || {} } catch (e) { }
  C = Object.assign({ types: ['Fastball', 'Drop', 'Change-up', 'Rise', 'Curve'], locs: ['In', 'Away', 'Up', 'Down'], defPlays: ['Infield in', 'Outfield in', 'Outfield back', 'Shift left', 'Shift right', 'Ready: steal of 2nd', 'Pitchout', 'Pickoff 1st', 'Dropped 3rd: throw to 1st', 'Bunt D: standard', 'Bunt D: crash', '1st & 3rd: throw through', 'Intentional walk'], offPlays: ['Swing away', 'Take', 'Sac bunt', 'Slap', 'Steal', 'Delayed steal', 'Hit & run', 'Squeeze', 'Fake bunt, slash', 'Run on dropped 3rd', 'Read the dirt ball'], cards: null, active: 'A', relay: { url: '', team: '', pin: '' }, allowOff: false, autoSend: true, history: [], rx: { team: '', role: 'catcher', on: false } }, C);
  const save = () => { try { localStorage.setItem('pitchlab.coach', JSON.stringify(C)) } catch (e) { } };
  if (!C.v2) { const ren = { 'Bunt': 'Sac bunt' }; C.offPlays = C.offPlays.map(x => ren[x] || x); for (const x of ['Outfield in', 'Outfield back', 'Shift left', 'Shift right', 'Ready: steal of 2nd', 'Dropped 3rd: throw to 1st']) if (!C.defPlays.includes(x)) C.defPlays.push(x); if (!C.offPlays.includes('Run on dropped 3rd')) C.offPlays.push('Run on dropped 3rd'); C.v2 = 1; save() }
  const grouped = (sel, groups) => { const g = Object.entries(groups).map(([k, v]) => [k, v.filter(x => sel.includes(x))]).filter(([, v]) => v.length); const extra = sel.filter(x => !Object.values(groups).flat().includes(x)); if (extra.length) g.push(['Your plays', extra]); return g };
  let side = 'def', selType = null, view = 'pad', last = null;

  /* ---------- call lists + wristband cards ---------- */
  const defCalls = () => [...C.types.flatMap(t => C.locs.map(l => `${t} · ${l}`)), ...C.defPlays];
  const offCalls = () => C.offPlays.slice();
  function shuffle(a) { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[r[i], r[j]] = [r[j], r[i]] } return r }
  function makeCard(calls) {
    const cols = 5, rows = Math.max(3, Math.ceil(calls.length * 1.4 / cols)), cells = rows * cols;
    const fill = []; while (fill.length < cells) fill.push(...shuffle(calls)); const picks = shuffle(fill.slice(0, cells));
    calls.forEach(c => { if (!picks.includes(c)) picks[picks.findIndex((p, i) => picks.indexOf(p) !== i)] = c });
    const grid = {}; for (let r = 1; r <= rows; r++)for (let c = 1; c <= cols; c++)grid[`${r}${c}`] = picks[(r - 1) * cols + c - 1];
    return { rows, cols, grid };
  }
  function makeCards() { C.cards = {}; for (const k of ['A', 'B', 'C']) C.cards[k] = { def: makeCard(defCalls()), off: makeCard(offCalls()) }; C.cardsMade = new Date().toLocaleDateString(); save() }
  function cardsStale() { if (!C.cards) return true; const d = new Set(Object.values(C.cards.A.def.grid)), o = new Set(Object.values(C.cards.A.off.grid)); return defCalls().some(c => !d.has(c)) || offCalls().some(c => !o.has(c)) }
  function codeFor(call, s) { if (!C.cards) makeCards(); const g = C.cards[C.active][s].grid, codes = Object.keys(g).filter(k => g[k] === call); return codes.length ? codes[Math.floor(Math.random() * codes.length)] : '—' }

  /* ---------- relay (push to watches) ---------- */
  const relayOk = () => C.relay.url && C.relay.team;
  async function api(path, body) {
    const u = C.relay.url.replace(/\/+$/, '') + path, r = await fetch(u, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('relay error ' + r.status)); return j;
  }
  async function send(call, code, s) {
    const roles = s === 'def' ? ['catcher', 'pitcher'] : ['offense'];
    const pitch = call.includes(' · ') ? call.split(' · ') : null;
    const title = pitch ? `${SHORT[pitch[0]] || pitch[0].toUpperCase()} ${ARROW[pitch[1]] || pitch[1]}` : call.toUpperCase();
    const msg = { title, body: `Code ${code} · card ${C.active}`, call, code, ts: Date.now() };
    const j = await api('/call', { team: C.relay.team, pin: C.relay.pin, roles, msg });
    return j.sent ?? 0;
  }

  /* ---------- UI ---------- */
  const root = () => $('#coachRoot');
  function render() {
    const R = root(); if (!R) return;
    const tabs = `<div class="gnav">${[['pad', 'Call pad'], ['team', 'Team & lineup'], ['stats', 'Team stats'], ['sheet', 'Call sheet'], ['cards', 'Wristbands'], ['watch', 'Watches'], ['rx', 'Receive calls']].map(([k, l]) => `<button data-cv="${k}" class="${view === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (view === 'pad') R.innerHTML = tabs + pad();
    else if (view === 'sheet') R.innerHTML = tabs + sheet();
    else if (view === 'cards') R.innerHTML = tabs + cards();
    else if (view === 'team' || view === 'stats') { R.innerHTML = tabs + '<div id="teamRoot"></div>'; window.PitchLabTeam && window.PitchLabTeam.render(view) }
    else if (view === 'watch') { R.innerHTML = tabs + watch(); status() }
    else R.innerHTML = tabs + rx();
  }
  function pad() {
    if (!C.cards) makeCards();
    const stale = cardsStale();
    const offWarn = side === 'off' && !C.allowOff;
    return `${stale ? `<p class="warn">Your call sheet changed since the wristband cards were made, so new calls show “—” for a code. <button data-cv="cards">Make & print new cards</button></p>` : ''}<div class="cpad"><div class="cp-a"><div class="row" role="group" aria-label="Side"><button data-side="def" class="${side === 'def' ? 'on' : ''}" style="flex:1">Defense</button><button data-side="off" class="${side === 'off' ? 'on' : ''}" style="flex:1">Offense</button></div>
      <div class="callout" id="callout">${last ? `<small>${last.s === 'def' ? 'DEFENSE' : 'OFFENSE'} · CARD ${C.active}</small><b>${esc(last.code)}</b><span>${esc(last.call)}</span><em id="sendState">${esc(last.state || '')}</em>` : `<small>CARD ${C.active}</small><b>—</b><span>Tap a call to get its wristband code</span>`}</div></div><div class="cp-b">
      ${side === 'def' ? `<p class="mut">Pitch, then location (catcher's view):</p>
        <div class="ptypes">${C.types.map(t => `<button data-ct="${esc(t)}" class="${selType === t ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>
        <div class="locg">${['Up & in', 'Up', 'Up & away', 'In', 'Middle', 'Away', 'Down & in', 'Down', 'Down & away'].map(l => `<button data-cl="${esc(l)}" ${!selType || !C.locs.includes(l) ? 'disabled' : ''}>${esc(ARROW[l])}</button>`).join('')}</div>
        ${grouped(C.defPlays, DEF_GROUPS).map(([k, v]) => `<p class="grp">${esc(k)}</p><div class="resg">${v.map(p => `<button data-call="${esc(p)}">${esc(p)}</button>`).join('')}</div>`).join('')}`
        : `${grouped(C.offPlays, OFF_GROUPS).map(([k, v]) => `<p class="grp">${esc(k)}</p><div class="resg big">${v.map(p => `<button data-call="${esc(p)}">${esc(p)}</button>`).join('')}</div>`).join('')}${offWarn ? '<p class="mut">Offense calls show the wristband code only. Sending them to watches is off — turn it on under Watches if your event allows it.</p>' : ''}`}
      </div><div class="cp-c"><div class="row" style="margin-top:10px"><label class="mut"><input type="checkbox" id="cAuto" ${C.autoSend ? 'checked' : ''} style="min-height:auto"> send to watches automatically</label>${relayOk() ? '' : ' <span class="mut">· watches not set up</span>'}</div>
      <h3>Recent calls</h3><ul class="glog">${C.history.slice(-6).reverse().map(h => `<li><b>${esc(h.code)}</b> ${esc(h.call)} <span class="mut">${new Date(h.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${h.sent != null ? ' · ' + h.sent + ' device' + (h.sent === 1 ? '' : 's') : ''}</span></li>`).join('') || '<li class="mut">No calls yet.</li>'}</ul></div></div>`;
  }
  const chk = (list, all, key) => `<div class="ptypes">${all.map(x => `<button data-tog="${key}" data-v="${esc(x)}" class="${list.includes(x) ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>`;
  function sheet() {
    return `<p class="mut">Pick what your pitcher throws and the locations and plays you call. The wristband cards rebuild from this list.</p>
      <h3>Pitches</h3>${chk(C.types, PITCHES, 'types')}<h3>Locations</h3>${chk(C.locs, LOCS, 'locs')}
      <h3>Defensive plays</h3>${Object.entries(DEF_GROUPS).map(([k, v]) => `<p class="grp">${esc(k)}</p>${chk(C.defPlays, v, 'defPlays')}`).join('')}${C.defPlays.some(x => !DEF_PLAYS.includes(x)) ? `<p class="grp">Your plays</p>${chk(C.defPlays, C.defPlays.filter(x => !DEF_PLAYS.includes(x)), 'defPlays')}` : ''}
      <h3>Offensive plays</h3>${Object.entries(OFF_GROUPS).map(([k, v]) => `<p class="grp">${esc(k)}</p>${chk(C.offPlays, v, 'offPlays')}`).join('')}${C.offPlays.some(x => !OFF_PLAYS.includes(x)) ? `<p class="grp">Your plays</p>${chk(C.offPlays, C.offPlays.filter(x => !OFF_PLAYS.includes(x)), 'offPlays')}` : ''}
      <div class="row" style="margin-top:8px"><input id="cNew" placeholder="Add your own play" style="flex:1"><select id="cNewSide"><option value="defPlays">Defense</option><option value="offPlays">Offense</option></select><button id="cAdd">Add</button></div>
      <p class="mut">${defCalls().length} defensive and ${offCalls().length} offensive calls.</p>`;
  }
  const grid = (cd, title) => `<table class="wb"><caption>${title}</caption><tr><th></th>${Array.from({ length: cd.cols }, (_, c) => `<th>${c + 1}</th>`).join('')}</tr>${Array.from({ length: cd.rows }, (_, r) => `<tr><th>${r + 1}</th>${Array.from({ length: cd.cols }, (_, c) => { const v = cd.grid[`${r + 1}${c + 1}`]; const p = v.includes(' · ') ? v.split(' · ') : null; return `<td>${p ? `<b>${esc(SHORT[p[0]] || p[0])}</b> ${esc(ARROW[p[1]] || p[1])}` : esc(v)}</td>` }).join('')}</tr>`).join('')}</table>`;
  function cards() {
    if (!C.cards) makeCards();
    const stale = cardsStale();
    return `${stale ? '<p class="warn">The call sheet changed — tap “Make new cards” so every call has a code, then reprint.</p>' : ''}<p class="mut">Three cards (A, B, C) with the same calls in different spots. Call the code as row then column, e.g. "34". Switch cards between innings or games so opponents can't decode them. Cards made ${esc(C.cardsMade || 'today')}.</p>
      <div class="row" role="group" aria-label="Active card">${['A', 'B', 'C'].map(k => `<button data-card="${k}" class="${C.active === k ? 'on' : ''}" style="flex:1">Card ${k}${C.active === k ? ' (in use)' : ''}</button>`).join('')}</div>
      <div id="wbPrint">${['A', 'B', 'C'].map(k => `<div class="wbcard"><h4>Card ${k} · Defense</h4>${grid(C.cards[k].def, '')}<h4>Card ${k} · Offense</h4>${grid(C.cards[k].off, '')}</div>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="pri" id="cPrint">Print wristband cards</button><button id="cRegen">Make new cards</button></div><p class="mut" id="cMsg"></p>`;
  }
  function watch() {
    return `<p>Calls go from this phone to a small relay, then to the catcher's and pitcher's iPhones as notifications, which appear on their paired Apple Watches.</p>
      <ol class="mut"><li>Set up the free relay once (see “Watch relay setup” in the app's README on GitHub) and paste its address below.</li><li>Pick a team code and a coach PIN. Share only the team code with players.</li><li>On each player's iPhone: install Pitch Lab to the Home Screen, open Coach → Receive calls, enter the team code and allow notifications.</li></ol>
      <div class="fgrid"><label>Relay address<input id="rUrl" placeholder="https://pitchlab-relay.yourname.workers.dev" value="${esc(C.relay.url)}"></label><label>Team code<input id="rTeam" value="${esc(C.relay.team)}" placeholder="e.g. spacemajors14u"></label><label>Coach PIN<input id="rPin" type="password" inputmode="numeric" value="${esc(C.relay.pin)}"></label></div>
      <div class="row" style="margin-top:8px"><button class="pri" id="rSave">Connect</button><button id="rTest" ${relayOk() ? '' : 'disabled'}>Send test call</button></div><p class="mut" id="rMsg"></p>
      <h3>Connected receivers</h3><p id="rStatus" class="mut">—</p>
      <h3>Rules check</h3><p class="mut">Travel-ball rules on electronic signals differ by organization and event, so confirm with the tournament director before using watches in a game. NFHS high school rules allow one-way calls from the dugout only to the pitcher and catcher while on defense.</p>
      <label class="mut"><input type="checkbox" id="rOff" ${C.allowOff ? 'checked' : ''} style="min-height:auto"> Also send offense calls to watches (only where your event allows it)</label>`;
  }
  async function status() { if (!relayOk()) return; try { const j = await api('/status?team=' + encodeURIComponent(C.relay.team)); const el = $('#rStatus'); if (el) el.textContent = `Catcher: ${j.catcher || 0} · Pitcher: ${j.pitcher || 0} · Offense: ${j.offense || 0}` } catch (e) { const el = $('#rStatus'); if (el) el.textContent = 'Could not reach the relay: ' + e.message } }
  function rx() {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    return `<p>Use this on the catcher's or pitcher's own iPhone (paired with their Apple Watch).</p>
      ${!standalone ? '<p class="warn">On iPhone, first add Pitch Lab to the Home Screen (Share → Add to Home Screen) and open it from there — iPhones only allow notifications for installed web apps.</p>' : ''}
      ${!can ? '<p class="warn">This browser can\'t receive push notifications.</p>' : ''}
      <div class="fgrid"><label>Relay address<input id="xUrl" value="${esc(C.relay.url)}" placeholder="From your coach"></label><label>Team code<input id="xTeam" value="${esc(C.rx.team)}"></label><label>Role<select id="xRole">${['catcher', 'pitcher', 'offense'].map(r => `<option ${C.rx.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div>
      <div class="row" style="margin-top:8px"><button class="pri" id="xOn" ${can ? '' : 'disabled'}>Turn on call alerts</button><button id="xOff">Turn off</button></div><p class="mut" id="xMsg">${C.rx.on ? 'Alerts are on for this phone.' : ''}</p>
      <div class="callout" id="rxCall"><small>LAST CALL</small><b>${esc(C.rx.lastTitle || '—')}</b><span>${esc(C.rx.lastBody || 'Waiting for the coach')}</span></div>
      <p class="mut">Keep the iPhone near the player (dugout bag, Bluetooth range) or use a cellular/Wi-Fi Apple Watch. With the iPhone locked, alerts show on the watch with a tap. Notification settings: Settings → Notifications → Pitch Lab → allow, and on the Watch app → Notifications → mirror iPhone alerts.</p>`;
  }
  const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)) };

  document.addEventListener('click', async e => {
    const t = e.target.closest('button,input[type=checkbox]'); if (!t || !t.closest('#coachRoot')) return;
    if (t.dataset.cv) { view = t.dataset.cv; render(); return }
    if (t.dataset.side) { side = t.dataset.side; render(); return }
    if (t.dataset.ct) { selType = selType === t.dataset.ct ? null : t.dataset.ct; render(); return }
    if (t.dataset.cl || t.dataset.call) {
      const call = t.dataset.cl ? `${selType} · ${t.dataset.cl}` : t.dataset.call, s = side, code = codeFor(call, s);
      last = { call, code, s, state: '' }; const h = { call, code, ts: Date.now() }; C.history.push(h); C.history = C.history.slice(-50); selType = null;
      const canSend = C.autoSend && relayOk() && (s === 'def' || C.allowOff);
      if (canSend) last.state = 'Sending…'; render(); save();
      if (canSend) { try { const n = await send(call, code, s); h.sent = n; last.state = n ? `Sent to ${n} device${n === 1 ? '' : 's'} ✓` : 'Sent, but no receivers are connected' } catch (err) { last.state = 'Not sent: ' + err.message } save(); if (view === 'pad') render() }
      return;
    }
    if (t.id === 'cAuto') { C.autoSend = t.checked; save(); return }
    if (t.dataset.tog) { const k = t.dataset.tog, v = t.dataset.v, a = C[k], i = a.indexOf(v); i < 0 ? a.push(v) : a.splice(i, 1); save(); render(); return }
    if (t.id === 'cAdd') { const v = $('#cNew').value.trim(), k = $('#cNewSide').value; if (v && !C[k].includes(v)) { C[k].push(v); save(); render() } return }
    if (t.dataset.card) { C.active = t.dataset.card; save(); render(); return }
    if (t.id === 'cRegen') { if (t.classList.contains('armed')) { makeCards(); render(); $('#cMsg').textContent = 'New cards made — reprint before the next game.' } else { t.classList.add('armed'); t.textContent = 'Tap again: old cards stop matching'; setTimeout(render, 3500) } return }
    if (t.id === 'cPrint') { document.body.dataset.print = 'wb'; try { window.print() } catch (err) { $('#cMsg').textContent = 'Printing is blocked here.' } setTimeout(() => delete document.body.dataset.print, 1000); return }
    if (t.id === 'rOff') { C.allowOff = t.checked; save(); return }
    if (t.id === 'rSave') { C.relay = { url: $('#rUrl').value.trim(), team: $('#rTeam').value.trim().toLowerCase(), pin: $('#rPin').value.trim() }; save(); const m = $('#rMsg'); if (!relayOk() || !C.relay.pin) { m.textContent = 'Fill in all three.'; return } m.textContent = 'Connecting…'; try { const j = await api('/team', { team: C.relay.team, pin: C.relay.pin }); render(); const m2 = $('#rMsg'); if (m2) m2.textContent = j.created ? 'Team created on the relay ✓' : 'Connected ✓'; } catch (err) { m.textContent = 'Could not connect: ' + err.message } return }
    if (t.id === 'rTest') { const m = $('#rMsg'); m.textContent = 'Sending test…'; try { const n = await api('/call', { team: C.relay.team, pin: C.relay.pin, roles: ['catcher', 'pitcher', 'offense'], msg: { title: 'TEST CALL', body: 'Pitch Lab is connected', ts: Date.now() } }); m.textContent = `Test sent to ${n.sent || 0} device(s).` } catch (err) { m.textContent = 'Test failed: ' + err.message } return }
    if (t.id === 'xOn') {
      const m = $('#xMsg'); C.relay.url = C.relay.url || $('#xUrl').value.trim(); if ($('#xUrl').value.trim()) C.relay.url = $('#xUrl').value.trim(); C.rx.team = $('#xTeam').value.trim().toLowerCase(); C.rx.role = $('#xRole').value; save();
      if (!C.relay.url || !C.rx.team) { m.textContent = 'Enter the relay address and team code from your coach.'; return }
      try {
        m.textContent = 'Asking for permission…'; const perm = await Notification.requestPermission(); if (perm !== 'granted') { m.textContent = 'Notifications are blocked. Allow them in Settings → Notifications → Pitch Lab.'; return }
        const reg = await navigator.serviceWorker.ready, { key } = await api('/vapid');
        let sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe();
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
        await api('/subscribe', { team: C.rx.team, role: C.rx.role, sub: sub.toJSON() });
        C.rx.on = true; save(); m.textContent = `Alerts on — this phone gets ${C.rx.role} calls for team “${C.rx.team}”.`;
      } catch (err) { m.textContent = 'Could not turn on alerts: ' + err.message }
      return;
    }
    if (t.id === 'xOff') { try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) { await api('/unsubscribe', { endpoint: sub.endpoint }).catch(() => { }); await sub.unsubscribe() } } catch (err) { } C.rx.on = false; save(); render(); return }
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', ev => { if (ev.data && ev.data.type === 'pl-call') { C.rx.lastTitle = ev.data.d.title; C.rx.lastBody = ev.data.d.body; save(); const el = $('#rxCall'); if (el) el.innerHTML = `<small>LAST CALL</small><b>${esc(ev.data.d.title)}</b><span>${esc(ev.data.d.body)}</span>` } });
  document.addEventListener('click', e => { if (e.target.closest('[data-go="coach"]')) render() });
  window.PitchLabCoach = { makeCard, render };
})();
