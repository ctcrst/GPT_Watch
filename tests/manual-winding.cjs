// Run with node --test tests/manual-winding.cjs. Exercise the actual inline
// model and Three.js geometry without starting a renderer or rewriting watch.html.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../watch.html'), 'utf8');
const [three, app] = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const context = vm.createContext({console, AbortController, requestAnimationFrame() {}});
vm.runInContext(three, context);
const {Movement, WatchModel, TAU, BARREL_PERIOD, CAPACITY, rotationRate, manualPair, pair,
  lugsAndCrown, automaticModule, traySet, directory, catalogue, beforeTurn, WatchCues} = vm.runInContext(
  app.split('/* Startup is deliberately last.')[0] + `return {Movement, WatchModel, TAU,
    BARREL_PERIOD, CAPACITY, rotationRate, manualPair, pair, lugsAndCrown, automaticModule,
    traySet, directory, catalogue, beforeTurn, WatchCues};})();`, context);

function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
}

test('one pinion tooth advances one long tooth and two ratchet pitches', () => {
  const m = new Movement(), initial = m.reserve;
  for (let i = 1; i <= 10; ++i) {
    m.windByHand(0.1);
    near(m.hand / TAU * 10, i);
    near(m.angles.crownWheel / TAU * 26, i);
    near(-m.angles.ratchet / TAU * 63, 2 * i);
    near(m.angles.arbor, m.angles.ratchet);
    near(m.crownSlide, 0);
  }
  near(m.reserve - initial, BARREL_PERIOD * 20 / 63);
  near(manualPair.m, pair.wind.to.m);
});

test('displayed rates agree with the animation; a full spring slips', () => {
  const m = new Movement();
  m.reserve = CAPACITY;
  m.manual = 1;
  const hz = rotationRate(m, 'windingPinion') / 60;
  assert.ok(hz < 0, 'clockwise seen from the crown');
  near(rotationRate(m, 'crownWheel') * 26, -hz * 60 * 10);
  near(rotationRate(m, 'ratchet') * 63, hz * 60 * 20);
  m.drive(0.05);
  near(m.hand / TAU, -hz * 0.05);
  assert.ok(m.reserve <= CAPACITY && m.slip > 0);
  m.play = false;
  for (const k of ['windingPinion', 'crownWheel', 'ratchet']) near(rotationRate(m, k), 0);
});

test('crown wheel rpm follows the guide during automatic winding and manual pickup', () => {
  for (const angle of [0, 1, 2.7, 14]) for (const manual of [0, 1]) {
    const m = new Movement(), dt = 1e-7;
    m.spin(angle);
    m.evaluate();
    m.manual = manual;
    m.omega = manual ? 0 : -4;
    const before = m.angles.crownWheel, rpm = rotationRate(m, 'crownWheel');
    m.drive(dt);
    near(rpm, (m.angles.crownWheel - before) / TAU * 60 / dt, .002);
    m.play = false;
    near(rotationRate(m, 'crownWheel'), 0);
  }
});

test('when worn, the slower automatic input overruns a hand-driven ratchet', () => {
  const m = new Movement();
  m.toggleWear(true);
  m.manual = 1;
  m.drive(.05);
  assert.ok(m.rot !== 0);
  near(rotationRate(m, 'ratchet'), m.angles.ratchet / TAU / .05 * 60);
  near(m.angles.ratchet, -m.hand * 20 / 63);
  near(m.crownSlide, 0);
  near(m.harvest, 0);
  m.manual = 0;
  const hand = m.hand;
  m.drive(.05);
  assert.ok(m.harvest > 0);
  near(m.hand, hand);
});

test('automatic winding does not back-drive the stem or snap on re-engagement', () => {
  const m = new Movement();
  m.spin(2.7);
  m.evaluate();
  assert.ok(m.wound > 0 && m.crownSlide > 0);
  near(m.hand, 0);
  const before = m.angles.crownWheel, reserve = m.reserve;
  m.windByHand(1e-8);
  near(m.angles.crownWheel, before, 1e-5);
  near(m.reserve, reserve);
  m.windByHand(0.1);
  near(m.crownSlide, 0);
  const pitches = (m.angles.crownWheel * 52 + m.angles.ratchet * 63) / TAU;
  near(pitches, Math.round(pitches));
  assert.ok(m.reserve > reserve);
});

test('changing the reserve or simulating low power cannot put teeth out of phase', () => {
  const m = new Movement();
  for (const seconds of [0, CAPACITY, 12, 53456]) {
    m.setReserve(seconds);
    m.windByHand(0.1);
    const phase = (m.angles.crownWheel * 52 + m.angles.ratchet * 63) / TAU;
    near(phase, Math.round(phase));
    near(m.crownSlide, 0);
  }
});

test('the click follows the ten passing long teeth, not twenty output pitches', () => {
  const m = new Movement(), hits = [];
  const cues = new WatchCues((group, kind) => {
    if (group === 'wind' && kind.startsWith('pawl')) hits.push(kind);
  }, () => {}, () => {});
  for (let i = 0; i < 100; ++i) {
    const old = beforeTurn(m);
    m.windByHand(0.01);
    cues.drive(m, old, i / 100, 0.01, {drag: true});
  }
  assert.equal(hits.length, 10);
});

function windingAssembly() {
  const s = {watch: new context.T.Group(), parts: {}, material: (_, name) => ({name, side: context.T.DoubleSide})};
  lugsAndCrown(s);
  automaticModule(s);
  return s;
}

test('the rendered driving flanks stay close without intersecting through a tooth cycle', () => {
  const s = windingAssembly(), m = new Movement(), T = context.T;
  const {windingPinion: pinion, crownWheel: wheel} = s.parts;
  function innerFace(part, axis) {
    const teeth = part.batch.get('rhodium').find(g => g.type === 'ExtrudeGeometry');
    teeth.computeBoundingBox();
    return teeth.boundingBox.min[axis];
  }
  // Sample along the common tangent just inside both tooth faces, not on
  // a triangle edge. The pinion drives the long tooth toward negative X.
  const y = innerFace(pinion, 'y'), z = innerFace(wheel, 'z');
  const ray = new T.Raycaster(new T.Vector3(-4, y + .0002, z + .0002), new T.Vector3(1, 0, 0));
  const list = [pinion, wheel];
  list.forEach(p => p.finish());
  const meshes = list.map(p => p.spin.children.find(o => o.material.name === 'rhodium'));
  for (let i = 0; i < 40; ++i) {
    m.windByHand(.1 / 40);
    WatchModel.prototype.apply.call({list}, m);
    s.watch.updateMatrixWorld(true);
    const hits = ray.intersectObjects(meshes, false);
    let gap = Infinity;
    assert.equal(hits.length % 2, 0);
    for (let j = 0; j < hits.length; j += 2) {
      assert.ok(hits[j].object === hits[j + 1].object, `overlap at step ${i}`);
      if (j && hits[j - 1].object === meshes[1] && hits[j].object === meshes[0])
        gap = Math.min(gap, hits[j].distance - hits[j - 1].distance);
    }
    assert.ok(gap > 0 && gap < .012, `driving clearance ${gap} at step ${i}`);
  }
});

test('withdrawal removes only the stem and crown; both pinions stay in the movement', () => {
  const s = windingAssembly();
  const parts = ['stem', 'crown', 'slidingPinion', 'windingPinion'].map(k => {
    assert.ok(s.parts[k] && catalogue[k], k);
    assert.ok(directory.some(group => group.keys.includes(k)), k);
    assert.equal(traySet(3).has(k), k === 'stem' || k === 'crown', k);
    s.parts[k].finish();
    return s.parts[k];
  });
  const m = new Movement();
  m.windByHand(0.377);
  WatchModel.prototype.apply.call({list: parts}, m);
  for (const p of parts) {
    near(p.spin.rotation.y, -m.hand);
    const axis = new context.T.Vector3(0, p.ref.y, p.ref.z);
    near(p.spin.localToWorld(axis.clone()).distanceTo(axis), 0);
  }
});
