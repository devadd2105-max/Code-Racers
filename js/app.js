(function () {
'use strict';
const R = window.Racer, $ = id => document.getElementById(id);
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const { EXAMPLES, BOOLS, ACTIONS, blocksToCode } = R;
const COLORS = ['#4cc9f0', '#f72585', '#80ed99', '#ff9f1c', '#b388ff', '#ff5d5d', '#2ec4b6', '#f1f1f1'];
const MINE = '#ffcc33';
const KEY = 'code-racers-v1';

const copy = o => JSON.parse(JSON.stringify(o));

/* ---------- saved state (works without storage too) ---------- */
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { saved = {}; }
const state = {
  name: typeof saved.name === 'string' ? saved.name : '',
  mode: saved.mode === 'code' ? 'code' : 'blocks',
  blocks: Array.isArray(saved.blocks) ? saved.blocks : copy(EXAMPLES.first.blocks),
  code: typeof saved.code === 'string' ? saved.code : '',
  generated: typeof saved.generated === 'string' ? saved.generated : '',   // code last made from blocks
  drives: saved.drives || {},   // date -> drive code of my best lap
  boards: saved.boards || {}    // date -> [share codes from others]
};
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ } }

let date = R.today(), track = R.makeTrack(date), trackImage;
let mode = 'idle';          // idle | countdown | driving | replay
let drive = null, replay = null, frame = 0, lastTime = 0, countTimer = 0;

/* ---------- drawing ---------- */
function drawTrackImage() {
  const c = document.createElement('canvas'); c.width = R.W; c.height = R.H;
  const g = c.getContext('2d'), pts = track.pts;
  g.fillStyle = '#1f3a2b'; g.fillRect(0, 0, R.W, R.H);
  const path = new Path2D();
  pts.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]))); path.closePath();
  g.lineJoin = g.lineCap = 'round';
  const stroke = (w, color, dash) => { g.lineWidth = w; g.strokeStyle = color; g.setLineDash(dash || []); g.stroke(path); };
  stroke(track.hw * 2 + 10, '#e9e9e9'); stroke(track.hw * 2 + 10, '#d8453b', [14, 14]);
  stroke(track.hw * 2, '#454b55'); stroke(2, '#ffffff40', [10, 14]);
  g.setLineDash([]);
  /* start line and direction arrow */
  const p = pts[0], q = pts[2];
  g.save(); g.translate(p[0], p[1]); g.rotate(Math.atan2(q[1] - p[1], q[0] - p[0]));
  const cell = track.hw / 4;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(j * cell - cell, -track.hw + i * cell, cell, cell);
  }
  g.fillStyle = '#ffffffcc'; g.beginPath(); g.moveTo(44, 0); g.lineTo(24, -11); g.lineTo(24, 11); g.fill();
  g.restore();
  trackImage = c;
}

function drawCar(x, y, hx, hy, color, label, alpha) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(Math.atan2(hy, hx));
  ctx.fillStyle = '#111'; ctx.fillRect(-9, -9, 6, 18); ctx.fillRect(5, -9, 6, 18);
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(6, -6); ctx.lineTo(-11, -6); ctx.lineTo(-11, 6); ctx.lineTo(6, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
  if (label) {
    ctx.globalAlpha = alpha; ctx.font = '600 14px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = '#000b'; ctx.strokeText(label, x, y - 14);
    ctx.fillStyle = color; ctx.fillText(label, x, y - 14); ctx.globalAlpha = 1;
  }
}

function draw() {
  ctx.drawImage(trackImage, 0, 0);
  if (mode === 'driving' || mode === 'countdown') {
    const t = drive.car.ticks;
    for (const g of drive.ghosts) { const p = g.path[Math.min(t, g.path.length - 1)]; drawCar(...p, g.color, g.label, 0.45); }
    const c = drive.car; drawCar(c.x, c.y, c.hx, c.hy, MINE, null, 1);
  } else if (mode === 'replay') {
    const t = Math.floor(replay.tick);
    for (const g of replay.cars) { const p = g.path[Math.min(t, g.path.length - 1)]; drawCar(...p, g.color, g.label, 0.92); }
  } else {
    const c = R.newCar(track); drawCar(c.x, c.y, c.hx, c.hy, MINE, null, 1);
  }
}

/* ---------- entries ---------- */
function myDrive() {
  try { const e = state.drives[date] && R.decodeShare(state.drives[date]); return e && e.date === date ? e : null; }
  catch (err) { return null; }
}
function botSource() { return state.mode === 'blocks' ? blocksToCode(state.blocks) : state.code; }
function myBot() { return { type: 'bot', date, name: state.name, code: botSource() }; }

const handWritten = () => state.code.trim() !== '' && state.code !== state.generated;

const results = new Map();
function run(entry) {
  const k = date + '|' + entry.type + '|' + (entry.type === 'bot' ? entry.code : entry.inputs.join(''));
  if (!results.has(k)) { if (results.size > 200) results.clear(); results.set(k, R.simulate(date, entry)); }
  return results.get(k);
}

/* Everyone on today's grid: my drive, my bot (if it compiles), then pasted codes. */
function grid() {
  const out = [], me = R.cleanName(state.name || 'You');
  const d = myDrive();
  if (d) out.push({ label: me, kind: 'driving', color: MINE, result: run(d) });
  const src = botSource();
  if (src.trim()) {
    try { out.push({ label: state.name ? me + ' bot' : 'Your bot', kind: 'bot', color: '#ffffff', result: run(myBot()) }); } catch (e) { /* shown in the editor */ }
  }
  (state.boards[date] || []).forEach((code, i) => {
    try {
      const e = R.decodeShare(code);
      out.push({ label: e.name, kind: e.type === 'bot' ? 'bot' : 'driving', color: COLORS[i % COLORS.length], result: run(e), index: i });
    } catch (err) { /* ignore a corrupted saved entry */ }
  });
  return out;
}
const rank = (a, b) => (a.result.time === null) - (b.result.time === null) ||
  (a.result.time !== null ? a.result.time - b.result.time : b.result.percent - a.result.percent);
const fmt = r => (r.time === null ? 'DNF ' + r.percent + '%' : r.time.toFixed(2) + ' s');

/* ---------- modes ---------- */
function stop(message) {
  cancelAnimationFrame(frame); clearTimeout(countTimer);
  mode = 'idle'; drive = replay = null;
  $('banner').hidden = true; $('driveBtn').textContent = 'Start driving'; $('clock').textContent = '0.00 s';
  if (message !== undefined) $('status').textContent = message;
  draw();
}

const held = { up: false, down: false, left: false, right: false };
function releaseAll() { for (const k in held) held[k] = false; }

function startDrive() {
  stop('Get ready…');
  const ghosts = $('showGhosts').checked ? grid().map(g => ({ path: g.result.path, color: g.color, label: g.kind === 'driving' && g.color === MINE ? 'Your best' : g.label })) : [];
  drive = { car: R.newCar(track), inputs: [], ghosts, acc: 0 };
  mode = 'countdown';
  $('driveBtn').textContent = 'Restart';
  $('canvas').scrollIntoView({ block: 'nearest' });
  let n = 3;
  const tick = () => {
    if (n === 0) {
      $('banner').hidden = true; mode = 'driving'; lastTime = performance.now();
      $('status').textContent = 'Go!'; frame = requestAnimationFrame(driveFrame); return;
    }
    $('banner').hidden = false; $('banner').textContent = n--; draw(); countTimer = setTimeout(tick, 600);
  };
  tick();
}

function driveFrame(now) {
  drive.acc += Math.min(0.1, (now - lastTime) / 1000); lastTime = now;
  const car = drive.car;
  while (drive.acc >= 1 / R.HZ && !car.done && car.ticks < R.MAX_TICKS) {
    const steer = held.right - held.left, throttle = held.down ? -1 : held.up ? 1 : 0;
    drive.inputs.push(R.encodeInput(steer, throttle));
    R.step(track, car, steer, throttle);
    drive.acc -= 1 / R.HZ;
  }
  $('clock').textContent = (car.ticks / R.HZ).toFixed(2) + ' s';
  draw();
  if (car.done) return finishDrive();
  if (car.ticks >= R.MAX_TICKS) return stop('Time is up. Try again.');
  frame = requestAnimationFrame(driveFrame);
}

function finishDrive() {
  const time = drive.car.ticks / R.HZ, old = myDrive(), oldTime = old ? run(old).time : null;
  let message = 'Finished in ' + time.toFixed(2) + ' s.';
  if (oldTime === null || time < oldTime) {
    state.drives[date] = R.encodeShare({ type: 'drive', date, name: state.name, inputs: drive.inputs });
    save(); message += ' New best ghost saved.';
  } else message += ' Your best is still ' + oldTime.toFixed(2) + ' s.';
  mode = 'idle'; drive = null; releaseAll();
  $('driveBtn').textContent = 'Drive again'; $('status').textContent = message; $('clock').textContent = time.toFixed(2) + ' s';
  refresh(); draw();
}

function startReplay(cars, message) {
  stop(message);
  replay = { cars, tick: 0, length: Math.max(...cars.map(c => c.path.length)) - 1 };
  mode = 'replay'; lastTime = performance.now();
  $('canvas').scrollIntoView({ block: 'nearest' });
  const loop = now => {
    replay.tick = Math.min(replay.length, replay.tick + Math.max(0, Math.min(0.1, (now - lastTime) / 1000)) * R.HZ * Number($('rate').value));
    lastTime = now; draw();
    $('clock').textContent = (replay.tick / R.HZ).toFixed(2) + ' s';
    if (replay.tick < replay.length) frame = requestAnimationFrame(loop);
    else $('status').textContent = replay.done;
  };
  replay.done = message;
  frame = requestAnimationFrame(loop);
}

/* ---------- block editor ---------- */
const SENSORS = R.SENSOR_NAMES;

function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids); return e;
}
function select(options, value, label, onChange) {
  const s = el('select', { ariaLabel: label }, ...options.map(([v, t]) => el('option', { value: v, textContent: t })));
  s.value = value; s.onchange = () => onChange(s.value); return s;
}

function changed(rebuild) { save(); if (rebuild) renderRules(); $('preview').textContent = blocksToCode(state.blocks); checkCode(); $('botResult').textContent = ''; }

function renderRules() {
  const box = $('rules'); box.textContent = '';
  state.blocks.forEach((b, i) => {
    const prev = state.blocks[i - 1], canChain = prev && (prev.kind === 'if' || prev.kind === 'elif');
    if (!canChain && (b.kind === 'elif' || b.kind === 'else')) b.kind = 'if';
    const kinds = [['if', 'IF']].concat(canChain ? [['elif', 'ELSE IF'], ['else', 'ELSE']] : [], [['always', 'ALWAYS']]);
    const head = el('div', { className: 'row' }, select(kinds, b.kind, 'Rule type', v => {
      b.kind = v;
      if ((v === 'if' || v === 'elif') && !b.conds.length) b.conds = [['wall_ahead']];
      changed(true);
    }));
    const tools = el('span', { className: 'tools' },
      el('button', { textContent: '↑', ariaLabel: 'Move rule up', disabled: i === 0, onclick: () => { state.blocks.splice(i - 1, 0, ...state.blocks.splice(i, 1)); changed(true); } }),
      el('button', { textContent: '✕', ariaLabel: 'Delete rule', onclick: () => { state.blocks.splice(i, 1); changed(true); } }));
    head.append(tools);
    const rule = el('div', { className: 'rule' }, head);
    if (b.kind === 'if' || b.kind === 'elif') {
      b.conds.forEach((c, j) => {
        const row = el('div', { className: 'row' });
        if (j) row.append('and');
        row.append(select(SENSORS.map(s => [s, s.replace(/_/g, ' ')]), c[0], 'Sensor', v => { b.conds[j] = BOOLS.includes(v) ? [v] : [v, c[1] || '<', c[2] || '60']; changed(true); }));
        if (!BOOLS.includes(c[0])) {
          row.append(select([['<', 'is less than'], ['>', 'is more than']], c[1], 'Comparison', v => { c[1] = v; changed(false); }));
          const input = el('input', { value: c[2], ariaLabel: 'Number or sensor name' });
          input.setAttribute('list', 'values');
          input.onchange = () => { const v = input.value.trim().replace(/ /g, '_'); c[2] = SENSORS.includes(v) ? v : String(Number(v) || 0); input.value = c[2]; changed(false); };
          row.append(input);
        }
        if (j) row.append(el('button', { textContent: '✕', ariaLabel: 'Remove condition', onclick: () => { b.conds.splice(j, 1); changed(true); } }));
        rule.append(row);
      });
    }
    const then = el('div', { className: 'row' }, 'then', select(Object.entries(ACTIONS), b.action, 'Action', v => { b.action = v; changed(false); }));
    if ((b.kind === 'if' || b.kind === 'elif') && b.conds.length < 3)
      then.append(el('button', { textContent: '+ and', onclick: () => { b.conds.push(['speed', '>', '120']); changed(true); } }));
    rule.append(then); box.append(rule);
  });
  box.append(el('datalist', { id: 'values' }, ...SENSORS.filter(s => !BOOLS.includes(s)).map(s => el('option', { value: s }))));
  $('preview').textContent = blocksToCode(state.blocks);
}

function checkCode() {
  try { R.compile(botSource()); $('codeError').textContent = ''; return true; }
  catch (e) { $('codeError').textContent = e.message; return false; }
}

function showMode() {
  const blocks = state.mode === 'blocks';
  $('blocksView').hidden = !blocks; $('codeView').hidden = blocks;
  $('modeBlocks').className = blocks ? 'on' : ''; $('modeCode').className = blocks ? '' : 'on';
  if (blocks) renderRules(); else $('code').value = state.code;
  checkCode();
}

/* ---------- panels ---------- */
function refresh() {
  const d = myDrive();
  $('best').textContent = d ? 'Your best on this track: ' + fmt(run(d)) : 'No ghost on this track yet.';
  const list = grid().sort(rank), board = $('board');
  board.textContent = '';
  list.forEach((g, i) => {
    const dot = el('span', { className: 'dot' }); dot.style.background = g.color;
    const li = el('li', {}, el('span', { textContent: i + 1 + '.' }), dot,
      el('span', { className: 'who', textContent: g.label }), el('span', { className: 'kind', textContent: g.kind }),
      el('span', { className: 't', textContent: fmt(g.result) }));
    if (g.index !== undefined) li.append(el('button', { textContent: '✕', ariaLabel: 'Remove ' + g.label, onclick: () => { state.boards[date].splice(g.index, 1); save(); stop(); refresh(); } }));
    board.append(li);
  });
  $('raceBtn').disabled = $('copyResults').disabled = !list.length;
}

function setDate(next) {
  if (!R.isDate(next)) { $('date').value = date; return; }
  date = next; track = R.makeTrack(date); $('date').value = date;
  drawTrackImage();
  stop('Track for ' + date + (date === R.today() ? ' (today)' : '') + '.');
  for (const id of ['botResult', 'pasteResult']) $(id).textContent = '';
  $('shareOut').hidden = true;
  refresh();
}

async function copyText(text, area, note) {
  try { await navigator.clipboard.writeText(text); note.textContent = 'Copied.'; }
  catch (e) { area.focus(); area.select(); note.textContent = 'Press Ctrl+C or ⌘C to copy.'; }
}

function showShare(entry) {
  const code = R.encodeShare(entry);
  $('shareOut').hidden = false; $('shareText').value = code;
  $('shareNote').textContent = code.length + ' characters';
}

/* ---------- events ---------- */
document.querySelectorAll('[role=tab]').forEach(tab => tab.onclick = () => {
  document.querySelectorAll('[role=tab]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== tab.dataset.tab; });
  stop(); refresh();
});
$('date').onchange = () => setDate($('date').value);
$('prevDay').onclick = () => setDate(R.shiftDate(date, -1));
$('nextDay').onclick = () => setDate(R.shiftDate(date, 1));
$('todayBtn').onclick = () => setDate(R.today());
$('name').oninput = () => { state.name = $('name').value; save(); refresh(); };
$('driveBtn').onclick = () => { $('driveBtn').blur(); startDrive(); };

$('modeCode').onclick = () => {
  if (state.mode === 'code') return;
  const generated = blocksToCode(state.blocks);
  /* never overwrite code the racer has edited by hand */
  const kept = handWritten();
  if (!kept) state.code = state.generated = generated;
  state.mode = 'code'; save(); showMode();
  $('botResult').textContent = kept ? 'Showing your hand-written code. To start again from your blocks, clear the box, then switch to Blocks and back.' : '';
};
$('modeBlocks').onclick = () => {
  if (state.mode === 'blocks') return;
  state.mode = 'blocks'; save(); showMode();
  $('botResult').textContent = handWritten() ? 'Your bot now runs the blocks. Your hand-written code is kept under Code.' : '';
};
$('code').oninput = () => { state.code = $('code').value; save(); checkCode(); $('botResult').textContent = ''; };
$('code').onkeydown = e => {
  if (e.key !== 'Tab' && e.key !== 'Enter') return;
  if (e.key === 'Tab' && e.shiftKey) return;
  e.preventDefault();
  const a = $('code'), before = a.value.slice(0, a.selectionStart), line = before.slice(before.lastIndexOf('\n') + 1);
  const text = e.key === 'Tab' ? '    ' : '\n' + line.match(/^ */)[0] + (/:\s*$/.test(line) ? '    ' : '');
  a.setRangeText(text, a.selectionStart, a.selectionEnd, 'end');
  a.oninput();
};
$('example').onchange = () => {
  const ex = EXAMPLES[$('example').value];
  $('example').value = '';
  if (!ex) return;
  state.blocks = copy(ex.blocks);
  /* in Code mode, loading an example is a request to replace the code */
  if (state.mode === 'code' || !handWritten()) state.code = state.generated = blocksToCode(state.blocks);
  save(); showMode(); $('botResult').textContent = '';
};
$('addRule').onclick = () => { state.blocks.push({ kind: 'if', conds: [['front', '<', '100']], action: 'brake' }); changed(true); };

$('runBot').onclick = () => {
  if (!checkCode()) return;
  const r = run(myBot());
  const text = r.error ? r.error : r.time !== null ? 'Finished in ' + r.time.toFixed(2) + ' s with ' + r.hits + ' wall hit' + (r.hits === 1 ? '' : 's') + '.'
    : 'Did not finish: reached ' + r.percent + '% of the lap, ' + r.hits + ' wall hits.';
  $('botResult').textContent = text;
  const d = myDrive(), cars = [{ path: r.path, color: '#ffffff', label: 'Bot' }];
  if (d && $('showGhosts').checked) cars.push({ path: run(d).path, color: MINE, label: 'Your best' });
  startReplay(cars, text);
};
$('weekBtn').onclick = () => {
  if (!checkCode()) return;
  const code = botSource(), lines = [];
  let finished = 0;
  for (let i = 1; i <= 7; i++) {
    const d = R.shiftDate(date, -i), r = R.simulate(d, { type: 'bot', code });
    if (r.time !== null) finished++;
    lines.push(d + '  ' + (r.error || fmt(r)));
  }
  $('botResult').textContent = 'Finished ' + finished + ' of 7 tracks.\n' + lines.join('\n');
};

$('shareDrive').onclick = () => {
  const d = myDrive();
  if (!d) { $('shareOut').hidden = true; $('pasteResult').textContent = 'Finish a lap on the Drive tab first.'; return; }
  $('pasteResult').textContent = '';
  showShare({ ...d, name: state.name });
};
$('shareBot').onclick = () => {
  $('pasteResult').textContent = '';
  if (!botSource().trim() || !checkCode()) { $('shareOut').hidden = true; $('pasteResult').textContent = 'Fix your bot on the Bot tab first.'; return; }
  showShare(myBot());
};
$('copyShare').onclick = () => copyText($('shareText').value, $('shareText'), $('shareNote'));

$('addCodes').onclick = () => {
  const found = $('paste').value.match(/CR1\.[A-Za-z0-9_-]+/g) || [];
  if (!found.length) { $('pasteResult').textContent = 'No code found. Codes start with CR1.'; return; }
  const board = state.boards[date] || (state.boards[date] = []);
  let added = 0;
  const problems = [];
  for (const code of found) {
    try {
      const e = R.decodeShare(code);
      if (e.type === 'drive' && e.date !== date) problems.push(e.name + "'s drive is for the " + e.date + ' track. Change the date to race it.');
      else if (board.includes(code)) problems.push(e.name + ' is already on the grid.');
      else if (board.length >= 40) { problems.push('The grid is full (40 codes).'); break; }
      else { board.push(code); added++; }
    } catch (err) { problems.push(err.message); }
  }
  save(); $('paste').value = ''; refresh();
  $('pasteResult').textContent = ['Added ' + added + '.', ...problems].join('\n');
};
$('raceBtn').onclick = () => {
  const list = grid().sort(rank);
  if (!list.length) return;
  const winner = list[0].result.time !== null ? list[0].label + ' wins in ' + fmt(list[0].result) + '.' : 'Nobody finished.';
  startReplay(list.map(g => ({ path: g.result.path, color: g.color, label: g.label })), 'Racing…');
  replay.done = winner;
};
$('copyResults').onclick = () => {
  const text = ['Code Racers, ' + date].concat(grid().sort(rank).map((g, i) => i + 1 + '. ' + g.label + ' (' + g.kind + '): ' + fmt(g.result))).join('\n');
  $('shareOut').hidden = false; $('shareText').value = text;
  copyText(text, $('shareText'), $('shareNote'));
};

const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };
const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'checkbox';
addEventListener('keydown', e => {
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  const active = mode === 'driving' || mode === 'countdown';
  if (KEYS[e.code] && active) { held[KEYS[e.code]] = true; e.preventDefault(); }
  else if (e.code === 'KeyR' && (active || !document.querySelector('[data-panel=drive]').hidden)) startDrive();
  else if (e.code === 'Escape' && mode !== 'idle') stop('Stopped.');
});
addEventListener('keyup', e => { if (KEYS[e.code]) held[KEYS[e.code]] = false; });
addEventListener('blur', releaseAll);
document.querySelectorAll('.pad button').forEach(b => {
  const set = v => e => { e.preventDefault(); held[b.dataset.key] = v; };
  b.addEventListener('pointerdown', set(true));
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, set(false));
  b.addEventListener('contextmenu', e => e.preventDefault());
});

$('name').value = state.name;
showMode();
setDate(date);
$('status').textContent = 'Drive the track, or write a bot to drive it for you.';
})();
