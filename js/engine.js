/* Code Racers engine: deterministic, no DOM, runs in browser and Node.
   Only + - * / and Math.sqrt are used for simulation maths, so the same code
   gives the same lap time on every device. */
(function (root) {
'use strict';

const W = 1000, H = 700, CELL = 4, GW = W / CELL, GH = H / CELL;
const HZ = 60, MAX_TICKS = 90 * HZ, SENSOR_RANGE = 240, CAR_R = 7;
const PI = 3.141592653589793, TAU = 2 * PI;

function sin(a) {
  a -= TAU * Math.floor((a + PI) / TAU);
  if (a > PI / 2) a = PI - a; else if (a < -PI / 2) a = -PI - a;
  const a2 = a * a;
  return a * (1 - a2 / 6 * (1 - a2 / 20 * (1 - a2 / 42 * (1 - a2 / 72 * (1 - a2 / 110)))));
}
const cos = a => sin(a + PI / 2);

function rng(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return function () {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The day rolls over at midnight Singapore time for everyone. */
function today(now) { return new Date((now || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10); }
function shiftDate(date, days) { return new Date(Date.parse(date + 'T00:00:00Z') + days * 864e5).toISOString().slice(0, 10); }
function isDate(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z')) && shiftDate(d, 0) === d;
}

/* ---------- Track ---------- */
function candidate(rand) {
  const n = 11 + Math.floor(rand() * 5), ctrl = [];
  for (let i = 0; i < n; i++) {
    const a = (i + (rand() - 0.5) * 0.5) * TAU / n, r = 0.42 + rand() * 0.58;
    ctrl.push([W / 2 + cos(a) * r * 430, H / 2 + sin(a) * r * 285]);
  }
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i + n - 1) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    for (let s = 0; s < 40; s++) {
      const t = s / 40, t2 = t * t, t3 = t2 * t;
      raw.push([0, 1].map(k => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  /* resample to even spacing */
  const dist = (a, b) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
  let total = 0;
  for (let i = 0; i < raw.length; i++) total += dist(raw[i], raw[(i + 1) % raw.length]);
  const count = Math.round(total / 8), step = total / count, pts = [];
  let acc = 0, next = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = raw[(i + 1) % raw.length], d = dist(a, b);
    while (d > 0 && next <= acc + d && pts.length < count) {
      const f = (next - acc) / d;
      pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      next += step;
    }
    acc += d;
  }
  if (rand() < 0.5) pts.reverse();           // some days run clockwise, some anticlockwise
  return pts;
}

function acceptable(pts, hw) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i];
    if (x < hw + 8 || x > W - hw - 8 || y < hw + 8 || y > H - hw - 8) return false;
    const a = pts[(i + n - 8) % n], b = pts[(i + 8) % n];
    const ux = x - a[0], uy = y - a[1], vx = b[0] - x, vy = b[1] - y;
    const c = (ux * vx + uy * vy) / Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
    if (c < 0.05) return false;              // corner too sharp
    for (let j = i + 1; j < n; j++) {
      if (Math.min(j - i, n - j + i) * 8 < hw * 5) continue;
      const dx = x - pts[j][0], dy = y - pts[j][1];
      if (dx * dx + dy * dy < (2 * hw + 14) * (2 * hw + 14)) return false;  // road too close to itself
    }
  }
  return true;
}

const cache = new Map();
function makeTrack(date) {
  if (cache.has(date)) return cache.get(date);
  const rand = rng('code-racers:' + date);
  let pts, hw;
  for (let tries = 0; ; tries++) {
    hw = 27 + Math.floor(rand() * 8);
    pts = candidate(rand);
    if (acceptable(pts, hw)) break;
    if (tries > 5000) throw new Error('no track for ' + date);
  }
  const grid = new Uint8Array(GW * GH);
  for (const [px, py] of pts) {
    for (let gy = Math.max(0, Math.floor((py - hw) / CELL)); gy <= Math.min(GH - 1, Math.floor((py + hw) / CELL)); gy++)
      for (let gx = Math.max(0, Math.floor((px - hw) / CELL)); gx <= Math.min(GW - 1, Math.floor((px + hw) / CELL)); gx++) {
        const dx = (gx + 0.5) * CELL - px, dy = (gy + 0.5) * CELL - py;
        if (dx * dx + dy * dy <= hw * hw) grid[gy * GW + gx] = 1;
      }
  }
  const t = { date, pts, hw, grid };
  cache.set(date, t);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return t;
}

/* ---------- Car ---------- */
function newCar(track) {
  const p = track.pts[0], q = track.pts[3];
  const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.sqrt(dx * dx + dy * dy);
  return { x: p[0], y: p[1], hx: dx / d, hy: dy / d, speed: 0, idx: 0, progress: 0, ticks: 0, hits: 0, touching: false, done: false };
}

const clamp = v => (v > 1 ? 1 : v < -1 ? -1 : v || 0);

/* steer: -1 (left) .. 1 (right). throttle: -1 (brake) .. 1 (gas). */
function step(track, car, steer, throttle) {
  if (car.done) return car;
  steer = clamp(steer); throttle = clamp(throttle);
  const dt = 1 / HZ;
  car.speed += (throttle > 0 ? throttle * 170 : throttle * 320) * dt;
  car.speed -= car.speed * 0.55 * dt;
  if (car.speed < 0) car.speed = 0;
  if (car.speed > 260) car.speed = 260;
  const turn = steer * 3.0 * dt * Math.min(1, car.speed / 70) * (1 - 0.3 * car.speed / 260);
  const c = cos(turn), s = sin(turn);
  const hx = car.hx * c - car.hy * s, hy = car.hx * s + car.hy * c;   // screen y points down: + is right
  const len = Math.sqrt(hx * hx + hy * hy);
  car.hx = hx / len; car.hy = hy / len;
  car.x += car.hx * car.speed * dt;
  car.y += car.hy * car.speed * dt;

  const pts = track.pts, n = pts.length;
  let best = car.idx, bd = Infinity;
  for (let o = -6; o <= 10; o++) {
    const i = (car.idx + o + n) % n, dx = car.x - pts[i][0], dy = car.y - pts[i][1], d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  let delta = best - car.idx;
  if (delta > n / 2) delta -= n; else if (delta < -n / 2) delta += n;
  car.idx = best; car.progress += delta;

  const limit = track.hw - CAR_R, d = Math.sqrt(bd);
  if (d > limit) {
    car.x = pts[best][0] + (car.x - pts[best][0]) * limit / d;
    car.y = pts[best][1] + (car.y - pts[best][1]) * limit / d;
    if (!car.touching) { car.hits++; car.speed *= 0.55; }
    car.speed *= 0.975;
    car.touching = true;
  } else if (d < limit - 2) car.touching = false;

  car.ticks++;
  if (car.progress >= n) car.done = true;
  return car;
}

function ray(track, x, y, dx, dy) {
  for (let d = CELL; d < SENSOR_RANGE; d += CELL) {
    const gx = Math.floor((x + dx * d) / CELL), gy = Math.floor((y + dy * d) / CELL);
    if (gx < 0 || gy < 0 || gx >= GW || gy >= GH || !track.grid[gy * GW + gx]) return d;
  }
  return SENSOR_RANGE;
}

const R2 = Math.SQRT1_2;
function sensors(track, car) {
  const { x, y, hx, hy } = car, lx = hy, ly = -hx;   // unit vector to the car's left
  const s = {
    front: ray(track, x, y, hx, hy),
    left: ray(track, x, y, lx, ly),
    right: ray(track, x, y, -lx, -ly),
    front_left: ray(track, x, y, (hx + lx) * R2, (hy + ly) * R2),
    front_right: ray(track, x, y, (hx - lx) * R2, (hy - ly) * R2),
    speed: car.speed,
    time: car.ticks / HZ
  };
  s.wall_ahead = s.front < 70;
  s.wall_left = s.left < 18;
  s.wall_right = s.right < 18;
  return s;
}

/* ---------- Rule language: a tiny, safe subset of Python ----------
   Parsed into closures. Shared code is never passed to eval or Function. */
const SENSOR_NAMES = ['front', 'left', 'right', 'front_left', 'front_right', 'speed', 'time', 'wall_ahead', 'wall_left', 'wall_right'];
const COMMANDS = {
  turn_left: m => { m.steer = -1; }, turn_right: m => { m.steer = 1; }, straight: m => { m.steer = 0; },
  gas: m => { m.throttle = 1; }, brake: m => { m.throttle = -1; }, coast: m => { m.throttle = 0; }
};
const FUNCS = { abs: [1, 1, Math.abs], min: [2, 8, Math.min], max: [2, 8, Math.max] };
const KEYWORDS = new Set(['if', 'elif', 'else', 'and', 'or', 'not', 'pass', 'True', 'False']);
const MAX_SOURCE = 4000;

class CodeError extends Error {
  constructor(line, msg) { super('Line ' + line + ': ' + msg); this.line = line; }
}

function tokenize(text, line) {
  const out = [], re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([A-Za-z_]\w*)|(<=|>=|==|!=|\+=|-=|[-+*/<>=():,])|(\S))/y;
  let m;
  while ((m = re.exec(text))) {
    if (m[4]) throw new CodeError(line, 'unexpected "' + m[4] + '"');
    out.push(m[1] ? { n: Number(m[1]) } : { t: m[2] || m[3] });
  }
  return out;
}

function parseExpr(tk, pos, line, depth) {
  const peek = () => (tk[pos.i] ? tk[pos.i].t : undefined);
  const need = t => { if (peek() !== t) throw new CodeError(line, 'expected "' + t + '"'); pos.i++; };
  const deeper = () => { if (++depth > 40) throw new CodeError(line, 'expression is nested too deeply'); };
  function or() { let a = and(); while (peek() === 'or') { pos.i++; const l = a, r = and(); a = v => l(v) || r(v); } return a; }
  function and() { let a = not(); while (peek() === 'and') { pos.i++; const l = a, r = not(); a = v => l(v) && r(v); } return a; }
  function not() { if (peek() === 'not') { pos.i++; deeper(); const a = not(); depth--; return v => !a(v); } return cmp(); }
  function cmp() {
    const a = sum(), op = peek();
    const f = { '<': (x, y) => x < y, '>': (x, y) => x > y, '<=': (x, y) => x <= y, '>=': (x, y) => x >= y,
      '==': (x, y) => Number(x) === Number(y), '!=': (x, y) => Number(x) !== Number(y) };
    if (!Object.prototype.hasOwnProperty.call(f, op)) return a;
    pos.i++; const b = sum(), g = f[op];
    if (Object.prototype.hasOwnProperty.call(f, peek())) throw new CodeError(line, 'join two comparisons with "and"');
    return v => g(a(v), b(v));
  }
  function chain(next, ops) {
    let a = next(), count = 0;
    while (Object.prototype.hasOwnProperty.call(ops, peek())) {
      if (++count > 60) throw new CodeError(line, 'expression is too long');
      const f = ops[tk[pos.i++].t], l = a, r = next(); a = v => f(l(v), r(v));
    }
    return a;
  }
  function sum() { return chain(term, { '+': (x, y) => +x + +y, '-': (x, y) => x - y }); }
  function term() { return chain(unary, { '*': (x, y) => x * y, '/': (x, y) => (Number(y) === 0 ? 0 : x / y) }); }
  function unary() { if (peek() === '-') { pos.i++; deeper(); const a = unary(); depth--; return v => -a(v); } return atom(); }
  function atom() {
    const tok = tk[pos.i++];
    if (!tok) throw new CodeError(line, 'something is missing at the end');
    if ('n' in tok) return () => tok.n;
    if (tok.t === '(') { deeper(); const a = or(); depth--; need(')'); return a; }
    if (tok.t === 'True') return () => true;
    if (tok.t === 'False') return () => false;
    if (Object.prototype.hasOwnProperty.call(FUNCS, tok.t)) {
      const [lo, hi, f] = FUNCS[tok.t], args = [];
      need('('); deeper();
      do { args.push(or()); } while (peek() === ',' && ++pos.i);
      depth--; need(')');
      if (args.length < lo || args.length > hi) throw new CodeError(line, 'wrong number of values for ' + tok.t + '()');
      return v => f(...args.map(a => +a(v)));
    }
    if (/^[A-Za-z_]/.test(tok.t) && !KEYWORDS.has(tok.t)) {
      const name = tok.t;
      return v => { if (!v.has(name)) throw new CodeError(line, '"' + name + '" has no value here'); return v.get(name); };
    }
    throw new CodeError(line, 'did not expect "' + tok.t + '"');
  }
  return or();
}

function compile(source) {
  if (typeof source !== 'string') throw new CodeError(1, 'no code');
  if (source.length > MAX_SOURCE) throw new CodeError(1, 'code is longer than ' + MAX_SOURCE + ' characters');
  const lines = [];
  source.replace(/\r/g, '').split('\n').forEach((raw, i) => {
    const text = raw.replace(/#.*$/, '').replace(/\t/g, '    ').replace(/\s+$/, '');
    if (text.trim()) lines.push({ no: i + 1, indent: text.length - text.trimStart().length, tk: tokenize(text.trim(), i + 1) });
  });
  const names = new Set(SENSOR_NAMES.concat('steer', 'throttle'));
  for (const l of lines) if (l.tk[1] && ['=', '+=', '-='].includes(l.tk[1].t)) names.add(l.tk[0].t);
  for (const l of lines) l.tk.forEach((t, i) => {
    if (t.t && /^[A-Za-z_]/.test(t.t) && !KEYWORDS.has(t.t) && !names.has(t.t) && !(t.t in FUNCS && l.tk[i + 1] && l.tk[i + 1].t === '(') &&
        !(Object.prototype.hasOwnProperty.call(COMMANDS, t.t) || t.t === 'turn'))
      throw new CodeError(l.no, 'unknown name "' + t.t + '"');
  });

  let at = 0;
  function block(indent, depth) {
    if (depth > 12) throw new CodeError(lines[at].no, 'too many nested blocks');
    const stmts = [];
    while (at < lines.length && lines[at].indent >= indent) {
      if (lines[at].indent > indent) throw new CodeError(lines[at].no, 'unexpected indent');
      stmts.push(statement(indent, depth));
    }
    return v => { for (const s of stmts) s(v); };
  }
  /* parses "<head> [expr]: [simple statement]" plus its body */
  function suite(l, from, indent, depth) {
    if (!l.tk[from] || l.tk[from].t !== ':') throw new CodeError(l.no, 'expected ":"');
    if (l.tk.length > from + 1) return simple(l.tk.slice(from + 1), l.no);
    if (at >= lines.length || lines[at].indent <= indent) throw new CodeError(l.no, 'add an indented line under this');
    return block(lines[at].indent, depth + 1);
  }
  function statement(indent, depth) {
    const l = lines[at++], head = l.tk[0].t;
    if (head === 'elif' || head === 'else') throw new CodeError(l.no, '"' + head + '" needs an "if" above it');
    if (head !== 'if') return simple(l.tk, l.no);
    const branches = [];
    let line = l, otherwise = null;
    for (;;) {
      const pos = { i: 1 }, test = parseExpr(line.tk, pos, line.no, 0);
      branches.push([test, suite(line, pos.i, indent, depth)]);
      const nx = lines[at];
      if (!nx || nx.indent !== indent) break;
      if (nx.tk[0].t === 'elif') { if (branches.length > 60) throw new CodeError(nx.no, 'too many "elif"s'); line = nx; at++; continue; }
      if (nx.tk[0].t === 'else') { at++; otherwise = suite(nx, 1, indent, depth); }
      break;
    }
    return v => { for (const [test, body] of branches) if (test(v)) return body(v); if (otherwise) otherwise(v); };
  }
  function simple(tk, no) {
    const head = tk[0].t;
    if (head === 'pass' && tk.length === 1) return () => {};
    if (tk[1] && ['=', '+=', '-='].includes(tk[1].t)) {
      if (!head || !/^[A-Za-z_]/.test(head) || KEYWORDS.has(head) || SENSOR_NAMES.includes(head) || head in COMMANDS)
        throw new CodeError(no, 'you cannot assign to "' + (head || tk[0].n) + '"');
      const pos = { i: 2 }, value = parseExpr(tk, pos, no, 0), op = tk[1].t;
      if (pos.i !== tk.length) throw new CodeError(no, 'extra text at the end');
      return v => {
        if (op !== '=' && !v.has(head)) throw new CodeError(no, '"' + head + '" has no value yet');
        const x = Number(value(v));
        v.set(head, op === '=' ? x : op === '+=' ? v.get(head) + x : v.get(head) - x);
      };
    }
    if (tk[1] && tk[1].t === '(' && tk[tk.length - 1].t === ')') {
      if (head === 'turn') {
        const pos = { i: 2 }, value = parseExpr(tk, pos, no, 0);
        if (pos.i !== tk.length - 1) throw new CodeError(no, 'turn() takes one number');
        return v => v.set('steer', Number(value(v)));
      }
      if (Object.prototype.hasOwnProperty.call(COMMANDS, head) && tk.length === 3) {
        const out = {}; COMMANDS[head](out);
        const [key] = Object.keys(out);
        return v => v.set(key, out[key]);
      }
    }
    throw new CodeError(no, 'not a rule I understand. Try turn_left(), gas() or steer = 0.5');
  }
  const body = lines.length ? block(lines[0].indent, 0) : () => {};
  if (at < lines.length) throw new CodeError(lines[at].no, 'indent does not match');

  /* Every tick starts with full gas and straight wheels. */
  return function (s) {
    const v = new Map();
    for (const k of SENSOR_NAMES) v.set(k, s[k]);
    v.set('steer', 0); v.set('throttle', 1);
    body(v);
    return { steer: clamp(v.get('steer')), throttle: clamp(v.get('throttle')) };
  };
}

/* ---------- Runs ---------- */
/* A driven run is a list of inputs, one per tick: 0..8 = (steer+1)*3 + (throttle+1). */
const encodeInput = (steer, throttle) => (steer + 1) * 3 + (throttle + 1);
const decodeInput = i => ({ steer: Math.floor(i / 3) - 1, throttle: (i % 3) - 1 });

/* entry: {type:'bot', code} or {type:'drive', inputs}.  Returns time (s) or null, plus the path. */
function simulate(date, entry) {
  const track = makeTrack(date), car = newCar(track), path = [[car.x, car.y, car.hx, car.hy]];
  const bot = entry.type === 'bot' ? compile(entry.code) : null;
  const limit = bot ? MAX_TICKS : Math.min(MAX_TICKS, entry.inputs.length);
  let error = null;
  for (let t = 0; t < limit && !car.done; t++) {
    let a;
    try { a = bot ? bot(sensors(track, car)) : decodeInput(entry.inputs[t]); }
    catch (e) { if (!(e instanceof CodeError)) throw e; error = e.message; break; }
    step(track, car, a.steer, a.throttle);
    path.push([car.x, car.y, car.hx, car.hy]);
  }
  return { time: car.done ? car.ticks / HZ : null, hits: car.hits, path, error,
    percent: car.done ? 100 : Math.max(0, Math.floor(100 * car.progress / track.pts.length)) };
}

/* ---------- Blocks and examples ---------- */
const EXAMPLES = {
  first: { blocks: [
    { kind: 'if', conds: [['wall_ahead'], ['front_left', '>', 'front_right']], action: 'turn_left' },
    { kind: 'elif', conds: [['wall_ahead']], action: 'turn_right' },
    { kind: 'if', conds: [['wall_left']], action: 'turn_right' },
    { kind: 'if', conds: [['wall_right']], action: 'turn_left' } ] },
  follow: { blocks: [
    { kind: 'if', conds: [['front_left', '>', 'front_right']], action: 'turn_left' },
    { kind: 'else', conds: [], action: 'turn_right' },
    { kind: 'if', conds: [['front', '<', '90'], ['speed', '>', '110']], action: 'brake' } ] }
};

const BOOLS = ['wall_ahead', 'wall_left', 'wall_right'];
const ACTIONS = { turn_left: 'turn left', turn_right: 'turn right', straight: 'go straight', gas: 'gas', brake: 'brake', coast: 'coast' };

/* Saved blocks are user data: only known words reach the generated code. */
function condText(c) {
  const s = SENSOR_NAMES.includes(c[0]) ? c[0] : 'front';
  if (BOOLS.includes(s)) return s;
  const v = SENSOR_NAMES.includes(c[2]) ? c[2] : String(Number(c[2]) || 0);
  return s + ' ' + (c[1] === '>' ? '>' : '<') + ' ' + v;
}
function blocksToCode(blocks) {
  let chain = false;
  return blocks.map(b => {
    const act = '    ' + (Object.prototype.hasOwnProperty.call(ACTIONS, b.action) ? b.action : 'gas') + '()';
    if (b.kind === 'always') { chain = false; return act.trim(); }
    if (b.kind === 'else' && chain) { chain = false; return 'else:\n' + act; }
    const word = b.kind === 'elif' && chain ? 'elif' : 'if';
    chain = true;
    return word + ' ' + ((b.conds || []).map(condText).join(' and ') || 'wall_ahead') + ':\n' + act;
  }).join('\n');
}

/* ---------- Share codes ---------- */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function toB64(bytes) {
  let out = '', buf = 0, bits = 0;
  for (const b of bytes) { buf = ((buf << 8) | b) & 0xFFFFFF; bits += 8; while (bits >= 6) { bits -= 6; out += B64[(buf >> bits) & 63]; } }
  if (bits) out += B64[(buf << (6 - bits)) & 63];
  return out;
}
function fromB64(str) {
  const out = []; let buf = 0, bits = 0;
  for (const ch of str) {
    const v = B64.indexOf(ch); if (v < 0) throw new Error('bad character');
    buf = ((buf << 6) | v) & 0xFFFFFF; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return out;
}
function checksum(bytes) { let h = 0x811c; for (const b of bytes) h = (Math.imul(h ^ b, 0x0193) >>> 0) & 0xFFFF; return h; }
/* Cut to 20 characters without splitting an emoji; a name nobody can see counts as no name. */
function cleanName(n) {
  const text = String(n || '').replace(/[\u0000-\u001f\u007f-\u009f­​⁠﻿‪-‮⁦-⁩]/g, '').trim();
  const parts = typeof Intl !== 'undefined' && Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(text), p => p.segment) : Array.from(text);
  let out = '';
  for (const p of parts) { if (out.length + p.length > 20) break; out += p; }
  return /^[\s\p{Default_Ignorable_Code_Point}]*$/u.test(out) ? 'Anonymous' : out.trim();
}

function shrink(code) {   // drop comments and blank lines, use 1-space steps
  const levels = [0];
  return code.replace(/\r/g, '').split('\n').map(l => l.replace(/#.*$/, '').replace(/\t/g, '    ').replace(/\s+$/, ''))
    .filter(l => l.trim()).map(l => {
      const ind = l.length - l.trimStart().length;
      while (levels[levels.length - 1] > ind) levels.pop();
      if (levels[levels.length - 1] < ind) levels.push(ind);
      return ' '.repeat(levels.length - 1) + l.trim();
    }).join('\n');
}

/* Layout: type(1) year(2) month day nameLen name payload checksum(2).  The lap time is
   deliberately not stored: the receiver re-runs the entry, so a code cannot claim a fake time. */
function encodeShare(entry) {
  const [y, m, d] = entry.date.split('-').map(Number);
  const name = new TextEncoder().encode(cleanName(entry.name));
  const bytes = [entry.type === 'bot' ? 1 : 2, y >> 8, y & 255, m, d, name.length, ...name];
  if (entry.type === 'bot') bytes.push(...new TextEncoder().encode(shrink(entry.code)));
  else {
    const inp = entry.inputs;
    for (let i = 0; i < inp.length;) {
      let j = i; while (j < inp.length && inp[j] === inp[i]) j++;
      let v = (j - i) * 9 + inp[i];
      while (v >= 128) { bytes.push((v & 127) | 128); v >>>= 7; }
      bytes.push(v); i = j;
    }
  }
  const sum = checksum(bytes);
  return 'CR1.' + toB64([...bytes, sum >> 8, sum & 255]);
}

function decodeShare(text) {
  const bad = () => new Error('That code is damaged or incomplete. Copy the whole thing and try again.');
  const m = /^CR1\.([A-Za-z0-9_-]{8,24000})$/.exec(String(text).trim());
  if (!m) throw bad();
  const bytes = fromB64(m[1]), sum = bytes.splice(-2);
  if (checksum(bytes) !== sum[0] * 256 + sum[1]) throw bad();
  const [type, yh, yl, mo, da, n] = bytes;
  const date = String(yh * 256 + yl).padStart(4, '0') + '-' + String(mo).padStart(2, '0') + '-' + String(da).padStart(2, '0');
  if ((type !== 1 && type !== 2) || !isDate(date) || bytes.length < 6 + n) throw bad();
  const text8 = a => new TextDecoder().decode(new Uint8Array(a));
  const entry = { type: type === 1 ? 'bot' : 'drive', date, name: cleanName(text8(bytes.slice(6, 6 + n))) };
  const body = bytes.slice(6 + n);
  if (type === 1) { entry.code = text8(body); compile(entry.code); }
  else {
    const inputs = [];
    for (let i = 0; i < body.length;) {
      let v = 0, shift = 0, b;
      do { b = body[i++]; if (b === undefined || shift > 21) throw bad(); v += (b & 127) * 2 ** shift; shift += 7; } while (b & 128);
      const run = Math.floor(v / 9), val = v % 9;
      if (run < 1 || inputs.length + run > MAX_TICKS) throw bad();
      for (let k = 0; k < run; k++) inputs.push(val);
    }
    entry.inputs = inputs;
  }
  return entry;
}

/* Pull share codes out of pasted text. Chat apps wrap long codes, so pieces are joined until the checksum fits. */
function findCodes(text) {
  return String(text).split(/(?=CR1\.)/).filter(chunk => chunk.startsWith('CR1.')).map(chunk => {
    const [first, ...rest] = chunk.split(/\s+/).filter(Boolean);
    const head = /^CR1\.[A-Za-z0-9_-]*/.exec(first)[0];
    let joined = head;
    for (let i = 0; ; i++) {
      try { decodeShare(joined); return joined; } catch (e) { /* maybe the rest is on the next line */ }
      const next = rest[i];
      if (head !== first || i >= 400 || !next || !/^[A-Za-z0-9_-]+$/.test(next) || joined.length + next.length > 24004) return head;
      joined += next;
    }
  });
}

const api = { findCodes, W, H, HZ, MAX_TICKS, SENSOR_RANGE, SENSOR_NAMES, today, shiftDate, isDate, makeTrack, newCar, step, sensors,
  compile, CodeError, simulate, encodeInput, decodeInput, encodeShare, decodeShare, cleanName, shrink, sin, cos,
  EXAMPLES, BOOLS, ACTIONS, blocksToCode };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Racer = api;
})(this);
