const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/engine.js');

const FOLLOW = 'if front_left > front_right:\n    turn_left()\nelse:\n    turn_right()\nif front < 90 and speed > 110:\n    brake()';
const day = i => R.shiftDate('2026-12-01', i);

test('sin and cos match Math closely', () => {
  for (let a = -10; a < 10; a += 0.013) {
    assert.ok(Math.abs(R.sin(a) - Math.sin(a)) < 1e-6);
    assert.ok(Math.abs(R.cos(a) - Math.cos(a)) < 1e-6);
  }
});

test('the day rolls over at Singapore midnight', () => {
  assert.equal(R.today(Date.parse('2026-11-30T15:59:00Z')), '2026-11-30');
  assert.equal(R.today(Date.parse('2026-11-30T16:00:00Z')), '2026-12-01');
});

test('two years of daily tracks generate, differ and are drivable', () => {
  const seen = new Set();
  for (let i = 0; i < 730; i++) {
    const r = R.simulate(day(i), { type: 'bot', code: FOLLOW });
    assert.ok(r.time !== null, 'example bot should finish ' + day(i));
    seen.add(JSON.stringify(R.makeTrack(day(i)).pts.slice(0, 5)));
  }
  assert.equal(seen.size, 730);
});

test('always turning one way does not win', () => {
  assert.equal(R.simulate(day(0), { type: 'bot', code: 'turn_left()' }).time, null);
});

test('bot share codes round-trip and give the same result', () => {
  const entry = { type: 'bot', date: day(3), name: 'Deva 🏎', code: '# comment\n\n' + FOLLOW };
  const back = R.decodeShare('  ' + R.encodeShare(entry) + '\n');
  assert.equal(back.name, 'Deva 🏎');
  assert.equal(back.date, day(3));
  assert.equal(R.simulate(day(3), back).time, R.simulate(day(3), entry).time);
});

test('driven runs replay exactly from their share code', () => {
  const date = day(5), track = R.makeTrack(date), car = R.newCar(track), inputs = [], bot = R.compile(FOLLOW);
  while (!car.done) {
    const a = bot(R.sensors(track, car)), s = Math.sign(a.steer), t = Math.sign(a.throttle);
    inputs.push(R.encodeInput(s, t));
    R.step(track, car, s, t);
  }
  const back = R.decodeShare(R.encodeShare({ type: 'drive', date, name: 'x', inputs }));
  assert.deepEqual(back.inputs, inputs);
  assert.equal(R.simulate(date, back).time, car.ticks / R.HZ);
});

test('damaged codes are rejected', () => {
  const code = R.encodeShare({ type: 'bot', date: day(0), name: 'a', code: FOLLOW });
  for (const bad of ['', 'hello', code.slice(0, -4), code.slice(0, 20) + (code[20] === 'A' ? 'B' : 'A') + code.slice(21)])
    assert.throws(() => R.decodeShare(bad));
});

test('the rule language does what it says', () => {
  const s = { front: 50, left: 30, right: 90, front_left: 40, front_right: 80, speed: 100, time: 1, wall_ahead: true, wall_left: false, wall_right: false };
  const go = code => R.compile(code)(s);
  assert.deepEqual(go(''), { steer: 0, throttle: 1 });
  assert.deepEqual(go('if wall ahead:'.replace(' ahead', '_ahead') + ' turn_left()'), { steer: -1, throttle: 1 });
  assert.equal(go('x = (right - left) / 120\nturn(x)').steer, 0.5);
  assert.equal(go('if front > 100:\n    gas()\nelif speed > 50 and not wall_left:\n    brake()\nelse:\n    coast()').throttle, -1);
  assert.equal(go('steer = 99').steer, 1);
  assert.equal(go('steer = 1 / 0').steer, 0);
  assert.equal(go('throttle = min(0.5, abs(-3))').throttle, 0.5);
});

test('shared code cannot reach JavaScript', () => {
  for (const code of ['alert(1)', 'x = window', 'constructor()', 'toString()', '__proto__ = 1\nsteer = constructor', 'x = front.constructor',
    'while True:\n    pass', 'import os', 'steer = "a"', 'front = 1', 'else:\n    gas()', 'x = ' + '('.repeat(500) + '1' + ')'.repeat(500)]) {
    assert.throws(() => R.compile(code)({}), R.CodeError, code.slice(0, 40));
  }
});

test('every built-in example finishes a year of daily tracks', () => {
  for (const [name, example] of Object.entries(R.EXAMPLES)) {
    const code = R.blocksToCode(example.blocks);
    for (let i = 0; i < 365; i++)
      assert.ok(R.simulate(day(i), { type: 'bot', code }).time !== null, name + ' should finish ' + day(i));
  }
});

test('names are cut without splitting characters and cannot be invisible', () => {
  assert.equal(R.cleanName('abcdefghijklmnopqrs🏎'), 'abcdefghijklmnopqrs');
  assert.equal(R.cleanName('abcdefghijklmnopqr🏎'), 'abcdefghijklmnopqr🏎');
  assert.equal(R.cleanName('​​‍'), 'Anonymous');
  assert.equal(R.cleanName(' Deva​ '), 'Deva');
});

test('share codes survive line wrapping and several can be pasted at once', () => {
  const a = R.encodeShare({ type: 'bot', date: day(0), name: 'a', code: FOLLOW });
  const b = R.encodeShare({ type: 'bot', date: day(0), name: 'b', code: 'turn_left()' });
  const wrap = c => c.match(/.{1,20}/g).join('\n');
  assert.deepEqual(R.findCodes(a), [a]);
  assert.deepEqual(R.findCodes('Here: ' + wrap(a) + '\nthanks\n' + b + ' ' + wrap(a)), [a, b, a]);
  assert.deepEqual(R.findCodes('CR1.\n' + a.slice(4)), [a]);
  assert.deepEqual(R.findCodes(a.slice(0, -6) + ' good luck'), [a.slice(0, -6)]);
  assert.deepEqual(R.findCodes('no codes here'), []);
});
