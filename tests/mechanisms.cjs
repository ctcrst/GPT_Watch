// Test the actual single-file model and the meshes before material batching.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../watch.html'), 'utf8');
const [three, app] = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const context = vm.createContext({console, AbortController, requestAnimationFrame() {}});
vm.runInContext(three, context);
const {Movement, WatchModel, TAU, shaft, pair, train, windTrain, manualPair, keyless, Selector, barrelAssembly, rollerBearing,
  goingTrain, handAssembly, lugsAndCrown, mainAssembly, motionWork, autoPlates, automaticModule, balanceAssembly,
  traySet, viewPlan, directory, catalogue, rotationRate, CalendarDrive, beforeTurn, WatchCues, visibleSources} = vm.runInContext(
  app.split('/* Startup is deliberately last.')[0] + `return {Movement, WatchModel, TAU, shaft,
    pair, train, windTrain, manualPair, keyless, Selector, barrelAssembly, rollerBearing, goingTrain,
    handAssembly, lugsAndCrown, mainAssembly, motionWork, autoPlates,
    automaticModule, balanceAssembly, traySet, viewPlan, directory, catalogue, rotationRate, CalendarDrive,
    beforeTurn, WatchCues, visibleSources};})();`, context);
const T = context.T;
function near(a, b, eps = 1e-8) {
  assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
}
function build(...constructors) {
  const s = {watch: new T.Group(), parts: {}, material: (_, name) => ({name, side: T.DoubleSide})};
  constructors.forEach(fn => fn(s));
  const list = Object.values(s.parts);
  s.apply = m => {
    WatchModel.prototype.apply.call({list}, m);
    s.watch.updateMatrixWorld(true);
  };
  return s;
}

test('automatic bridge posts and screws clear the swept rim of the ratchet driver', () => {
  const {parts} = build(autoPlates, automaticModule);
  const rim = parts.driver.batch.get('rhodium')[0];
  rim.computeBoundingBox();
  const r = Math.max(...rim.parameters.shapes.getPoints().map(p => p.length()));
  for (const p of [parts.autoLower, parts.autoUpper]) {
    for (const g of p.batch.get('nickel')) {
      g.computeBoundingBox();
      const {min, max} = g.boundingBox;
      if (min.z > rim.boundingBox.max.z || max.z < rim.boundingBox.min.z) continue;
      const [x, y] = shaft.driver;
      const clearance = Math.hypot((min.x + max.x) / 2 - x, (min.y + max.y) / 2 - y) - (max.x - min.x) / 2 - r;
      assert.ok(clearance > .01, `${p.id} obstructs driver by ${-clearance} mm`);
    }
  }
});

// The red input and lower output of each reverser can rotate independently.
function pairIds(q) {
  const from = {weightA: 'bearing', weightB: 'bearing', reverse: 'outA', stepDown: 'outA', correct: 'settingWheel'}[q.id];
  return [from || q.a, q.id === 'reverse' ? 'outB' : q.b];
}

test('all 15 meshes keep phase; a shared wheel has only one pitch circle', () => {
  near(pair.reduce2.to.r, pair.day1.from.r);
  near(pair.weightA.from.r, pair.weightB.from.r);
  const m = new Movement();
  for (let i = 0; i < 256; i++) {
    m.spin(Math.sin(i * 1.61));
    m.windByHand(i % 2 ? .013 : 0);
    m.drive(.015);
    const a = m.angles;
    for (const q of [...train, ...windTrain]) {
      const [from, to] = pairIds(q);
      near(a[from] * q.teeth + a[to] * q.leaves, 0, 1e-7);
    }
  }
});

// Use the extruded perimeters, not an ideal pitch-circle or an independent
// copy of the gear generator. The two faces must overlap at the working Z.
function toothOutline(p, z) {
  const rims = [...p.batch.values()].flat().filter(g => {
    if (!g.parameters?.shapes) return false;
    g.computeBoundingBox();
    return g.boundingBox.min.z < z && g.boundingBox.max.z > z;
  }).map(g => g.parameters.shapes.getPoints()).sort((a, b) => b.length - a.length);
  assert.ok(rims[0]?.length > 90, `${p.id} has no toothed rim at ${z}`);
  return rims[0];
}
function pointGap(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, x = p.x - a.x, y = p.y - a.y;
  const t = Math.max(0, Math.min(1, (x*dx + y*dy) / (dx*dx + dy*dy || 1)));
  return Math.hypot(x - t*dx, y - t*dy);
}
function edgeGap(A, B) {
  const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  let min = Infinity;
  for (const [a, b] of A) for (const [c, d] of B) {
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
    min = Math.min(min, pointGap(a, c, d), pointGap(b, c, d), pointGap(c, a, b), pointGap(d, a, b));
  }
  return min;
}

test('planar tooth flanks stay close without crossing throughout each pitch', () => {
  const s = build(barrelAssembly, goingTrain, balanceAssembly, motionWork, automaticModule, rollerBearing);
  const m = new Movement();
  for (const q of [...train, ...windTrain, manualPair, Selector.time, Selector.date]) {
    const [from, to] = pairIds(q);
    if (q === Selector.time) m.selectCrown(2, true);
    if (q === Selector.date) m.selectCrown(1, true);
    s.apply(m);
    const rims = [from, to].map(id => {
      const part = s.parts[id], center = part.spin.getWorldPosition(new T.Vector3());
      const path = toothOutline(part, q.z);
      return phase => {
        const t = part.spin.rotation.z + phase, c = Math.cos(t), sn = Math.sin(t);
        const rim = path.map(({x, y}) => new T.Vector3(center.x + x*c - y*sn, center.y + x*sn + y*c, 0));
        const edges = [];
        for (let i = 0; i < rim.length; i++) {
          const a = rim[i], b = rim[(i + 1) % rim.length];
          if (!a.equals(b) && Math.hypot(a.x - q.at[0], a.y - q.at[1]) < 6*q.m) edges.push([a, b]);
        }
        return edges;
      };
    });
    // Long teeth on the crown wheel occur only on alternate output pitches.
    for (let i = 0; i < 32; i++) {
      const t = TAU * i / 32 * (q === manualPair ? 2 : 1);
      const gap = edgeGap(rims[0](t/q.teeth), rims[1](-t/q.leaves));
      assert.ok(gap > .001 && gap < .015, `${q.id} at sample ${i}: ${gap} mm`);
    }
  }
});

test('seconds arbor seats inside the hand pipe without crossing its cap', () => {
  const {parts} = build(goingTrain, handAssembly);
  const arbor = parts.fourth.batch.get('rhodium')[0];
  const cap = parts.secondHand.batch.get('rose')[0], pipe = parts.secondHand.batch.get('nickel')[0];
  for (const g of [arbor, cap, pipe]) g.computeBoundingBox();
  const end = -arbor.boundingBox.min.z; // Hand faces are built in the opposite frame.
  assert.ok(end > pipe.boundingBox.min.z + .3 && end < cap.boundingBox.min.z, `arbor end ${end}`);
});

test('the physical click drops ten times per turn; its anchored spring follows the heel', () => {
  const s = build(mainAssembly, automaticModule), m = new Movement();
  const {click, crownWheel, clickSpring} = s.parts;
  const wheel = crownWheel.batch.get('rhodium')[0];
  wheel.computeBoundingBox();
  const rim = toothOutline(crownWheel, manualPair.z);
  const toe = click.batch.get('rhodium')[0], heel = click.batch.get('steelBlue')[0];
  toe.computeBoundingBox();
  heel.computeBoundingBox();
  assert.ok(toe.boundingBox.min.z < wheel.boundingBox.max.z && toe.boundingBox.max.z > wheel.boundingBox.min.z,
    'the toe must reach into the plane of the crown wheel teeth');
  assert.ok(clickSpring, 'spring needs a fixed end, separate from the pivoting click');
  const spring = clickSpring.spin.children.find(o => o.geometry.attributes.position.usage === T.DynamicDrawUsage);
  const pos = spring.geometry.attributes.position;
  const radius = g => g.boundingBox.getSize(new T.Vector3()).x / 2;
  const center = g => click.spin.localToWorld(g.boundingBox.getCenter(new T.Vector3()));
  function checkContacts() {
    const p = crownWheel.spin.worldToLocal(center(toe));
    let d = Infinity;
    for (let j = 0; j < rim.length; j++) d = Math.min(d, pointGap(p, rim[j], rim[(j + 1) % rim.length]));
    near(d - radius(toe), .003, .0005);
    // The last two cross-sections form the sliding end of the leaf.
    const h = spring.worldToLocal(center(heel)), i = pos.count - 1;
    assert.ok(pos.getX(i - 8) < h.x && h.x < pos.getX(i));
    assert.ok(pos.getZ(i - 1) > heel.boundingBox.min.z && pos.getZ(i) < heel.boundingBox.max.z);
    near(h.y - radius(heel) - pos.getY(i), .003, .0005);
  }
  s.apply(m);
  const start = click.spin.rotation.z, end = new T.Vector3().fromBufferAttribute(pos, pos.count - 1);
  const anchor = new T.Vector3().fromBufferAttribute(pos, 0);
  let last = start, stroke = 0, drops = 0;
  for (let i = 1; i <= 1000; i++) {
    m.windByHand(.001);
    s.apply(m);
    checkContacts();
    if (click.spin.rotation.z - last > .07) drops++;
    last = click.spin.rotation.z;
    near(anchor.distanceTo(new T.Vector3().fromBufferAttribute(pos, 0)), 0);
    stroke = Math.max(stroke, end.distanceTo(new T.Vector3().fromBufferAttribute(pos, pos.count - 1)));
  }
  assert.equal(drops, 10);
  assert.ok(stroke > .1);
  near(last, start);
  m.spin(2.7);
  m.evaluate();
  s.apply(m);
  checkContacts();
  assert.ok(Math.abs(click.spin.rotation.z - start) > .01, 'follows the sliding crown wheel too');
});

test('reverse crown travel lifts the saw clutch without undoing any winding', () => {
  const s = build(lugsAndCrown), m = new Movement();
  const {stem, slidingPinion, windingPinion} = s.parts;
  m.windByHand(.25);
  const {hand, wound, reserve} = m, {crownWheel, click} = m.angles;
  m.windByHand(-.1875); // one freewheel pitch plus half of the following ramp
  s.apply(m);
  near(m.hand, hand);
  near(m.wound, wound);
  near(m.reserve, reserve);
  near(m.angles.crownWheel, crownWheel);
  near(m.angles.click, click);
  near(windingPinion.spin.rotation.y, -hand);
  near(stem.spin.rotation.y, -.0625 * TAU);
  near(slidingPinion.spin.rotation.y, stem.spin.rotation.y);
  near(slidingPinion.spin.position.y, -.085);
  near(m.windByHand(.0625), 0);
  s.apply(m);
  near(slidingPinion.spin.position.y, 0);
  assert.ok(m.windByHand(.01) > 0);
  near(m.hand, hand + .01 * TAU);
});

test('pulling to time-set stops the escapement, not the motion work or calendar', () => {
  const m = new Movement();
  m.drive(.138);
  m.windByHand(.09);
  const start = {...m.angles}, {time, beat, reserve, wound} = m;
  m.selectCrown(2, true);
  assert.ok(m.hacked && !m.available);
  near(m.time, time);
  near(m.windByHand(1), 0);
  const wheel = m.angles.settingWheel, spindle = m.spindle;
  m.turnCrown(-.5); // 8 axial teeth drive a 16-leaf cannon through two idlers.
  m.drive(.37);
  for (const k of ['balance', 'lever', 'escape', 'third', 'fourth', 'cannonDrive', 'secondHand', 'crownWheel', 'ratchet'])
    near(m.angles[k], start[k]);
  near(m.reserve, reserve);
  near(m.beat, beat);
  near(m.time, time + 900);
  near((m.spindle - spindle) * 8, -(m.angles.settingWheel - wheel) * 10);
  near(m.angles.cannon - start.cannon, TAU / 4);
  near(m.angles.minuteHand - start.minuteHand, TAU / 4);
  near(m.angles.hourHand - start.hourHand, TAU / 48);
  near(m.angles.calendar - start.calendar, TAU / 96);
  m.turnCrown(.5);
  near(m.time, time);
  m.turnCrown(-2 / 60);
  m.selectCrown(0, true);
  near(m.wound, wound);
  near(m.time, time + 60);
  assert.ok(m.active);
  m.drive(.5);
  near(m.beat, beat + 4);
  near(m.time, time + 60.5);
  near(m.angles.cannon - m.angles.cannonDrive, TAU / 60);
});

test('quickset indexes one tooth, leaves the hands coupled, and cannot fight the night driver', () => {
  const m = new Movement(), normal = new Movement();
  m.selectCrown(1, true);
  assert.ok(m.quickSet());
  assert.equal(m.selectCrown(2), false, 'do not leave the finger in the date teeth');
  let partial = 0, last = 0;
  for (let i = 0; i < 240; i++) {
    m.drive(.01);
    normal.drive(.01);
    near(m.time, normal.time);
    near(m.angles.cannon, normal.angles.cannon);
    near(m.angles.secondHand, normal.angles.secondHand);
    near(m.wound, 0);
    const step = m.angles.dateRing / CalendarDrive.spacing;
    assert.ok(step >= last - 1e-10 && step <= 1 + 1e-10);
    if (step > .01 && step < .99) partial++;
    last = step;
  }
  assert.ok(partial > 4);
  near(last, 1);
  near(m.angles.dateCorrector, TAU);
  assert.equal(m.day, normal.day + 1);
  m.selectCrown(2, true);
  m.turnCrown(-24); // 12 hours forward
  m.selectCrown(1, true);
  assert.equal(m.quickSet(), false);
  m.selectCrown(2, true);
  m.turnCrown(-6);
  assert.equal(m.day, normal.day + 2);
  near(m.angles.dateRing, 2 * CalendarDrive.spacing);
  m.turnCrown(6);
  near(m.angles.dateRing, CalendarDrive.spacing);
});

test('quickset protection follows the indicated hour after a long adjustment in either direction', () => {
  // Start exactly on a minute, then integrate the actual queued command in
  // uneven frames. Tiny residual angles must not move a boundary by a tick.
  for (const [hour, dt] of [[3, .015], [20, .02], [44, .0231]]) {
    const m = new Movement();
    m.scrub(23 * 8);
    m.selectCrown(2, true);
    m.manual = (m.time - hour * 3600) / Selector.seconds;
    for (let t = 0; m.manual && t < 60; t += dt) m.drive(dt);
    assert.equal(m.manual, 0);
    m.selectCrown(1, true);
    assert.equal(m.reading, hour * 3600);
    assert.equal(m.quickSet(), hour % 24 === 3);
  }
});

test('partial pull, pause, reversal, and interrupted winding do not drive an unseated clutch', () => {
  const m = new Movement();
  m.manual = 2;
  m.drive(.043);
  const {hand, wound} = m;
  m.selectCrown(2);
  m.drive(.14);
  const t = m.position;
  assert.ok(t > 0 && t < 1);
  assert.equal(m.manual, 0);
  m.windByHand(1);
  m.play = false;
  m.drive(2);
  near(m.position, t);
  m.play = true;
  m.selectCrown(0);
  m.drive(1);
  near(m.position, 0);
  near(m.wound, wound);
  near(m.hand, hand);
  m.selectCrown(2);
  m.drive(1);
  assert.ok(m.hacked);
  m.manual = -.5;
  const time = m.time;
  m.drive(1);
  near(m.time, time + 900);
  m.reset();
  near(m.position, 0);
  near(m.angles.cannon, m.angles.cannonDrive);
});

test('the moving setting wheel indexes once in neutral, without tooth jumps during a pull', () => {
  const m = new Movement();
  for (const elapsed of [0, 102, 487, 690, 915, 1120]) {
    m.reset();
    m.scrub(8 * elapsed);
    m.windByHand(.379);
    m.selectCrown(2);
    while (m.shifting) {
      const previous = m.angles.settingWheel;
      m.drive(.001);
      assert.ok(Math.abs(m.angles.settingWheel - previous) < .02, `wheel skipped at ${m.position}`);
    }
    const teeth = (m.angles.minuteWheel * 36 + m.angles.settingWheel * 10) / TAU;
    near(teeth, Math.round(teeth));
  }
});

test('the sliding pinion selects a real pair of gears and the stem moves the other way', () => {
  const s = build(motionWork, lugsAndCrown), m = new Movement();
  const {crown, stem, slidingPinion, windingPinion, settingWheel, dateCorrector, cannonDrive, cannon} = s.parts;
  assert.ok(settingWheel && dateCorrector && cannonDrive, 'setting gears and friction hub are separate parts');
  const heights = [];
  for (const i of [0, 1, 2]) {
    m.selectCrown(i, true);
    s.apply(m);
    heights.push(settingWheel.spin.position.y);
    near(stem.spin.position.y, crown.spin.position.y);
    near(windingPinion.spin.position.y, 0);
    if (i) {
      assert.ok(stem.spin.position.y > .3 * i);
      assert.ok(slidingPinion.spin.position.y < -.3 * i);
    }
  }
  near(heights[0], heights[1]);
  assert.ok(heights[2] < heights[1] - .3);
  const lower = settingWheel.batch.get('gold')[0];
  lower.computeBoundingBox();
  near((lower.boundingBox.min.z + lower.boundingBox.max.z) / 2, pair.reduce1.z, 1e-6);
  const teeth = slidingPinion.batch.get('rhodium')[0];
  const rim = settingWheel.batch.get('rhodium')[0];
  teeth.computeBoundingBox();
  rim.computeBoundingBox();
  const y = teeth.boundingBox.min.y - m.clutchLift + .0002, z = rim.boundingBox.max.z - .0002;
  const ray = new T.Raycaster(new T.Vector3(-2, y, z), new T.Vector3(1, 0, 0));
  const meshes = [slidingPinion, settingWheel].map(p => {
    p.finish();
    return p.spin.children.find(o => o.material.name === 'rhodium');
  });
  for (let j = 0; j < 64; j++) {
    m.turnCrown(-1 / 512);
    s.apply(m);
    const hits = ray.intersectObjects(meshes, false);
    assert.equal(hits.length % 2, 0);
    let gap = Infinity;
    for (let i = 0; i < hits.length; i += 2) {
      assert.equal(hits[i].object, hits[i + 1].object, 'teeth must not overlap');
      if (i && hits[i - 1].object !== hits[i].object) gap = Math.min(gap, hits[i].distance - hits[i - 1].distance);
    }
    assert.ok(gap > .001 && gap < .012, `cross-axis tooth clearance ${gap} at ${j}`);
  }
  near(cannonDrive.spin.rotation.z, 0);
  near(cannon.spin.rotation.z, TAU / 16);
});

test('stem dog, fork, three detents and balance brake follow the same pull', () => {
  const s = build(mainAssembly, lugsAndCrown, balanceAssembly), m = new Movement();
  const {setting, yoke, jumper, stopLever, correctorLever, slidingPinion, stem} = s.parts;
  assert.ok(setting && yoke && jumper && stopLever && correctorLever);
  const shoe = jumper.spin.children.find(o => o.geometry.type === 'ExtrudeGeometry');
  const blade = jumper.spin.children.find(o => o.geometry.attributes.position.usage === T.DynamicDrawUsage);
  const world = (p, g) => {
    g.computeBoundingBox();
    return p.spin.localToWorld(g.boundingBox.getCenter(new T.Vector3()));
  };
  const dog = setting.batch.get('rhodium')[0], fork = yoke.batch.get('nickel')[0];
  const pad = stopLever.batch.get('bronze')[0];
  const initial = new T.Vector3();
  let flex = 0;
  for (let j = 0; j <= 200; j++) {
    if (!j) m.selectCrown(2);
    else m.shift(.01);
    m.evaluate();
    s.apply(m);
    near(world(setting, dog).y, 10.62 + stem.spin.position.y, 1e-5);
    near(world(yoke, fork).y, 8.70 + slidingPinion.spin.position.y, 1e-5);
    near(correctorLever.spin.position.y, -m.carrier);
    const padPt = world(stopLever, pad);
    const clearance = Math.hypot(padPt.x - shaft.balance[0], padPt.y - shaft.balance[1]) - 5.175 - .092;
    if (j === 200) assert.ok(clearance > 0 && clearance < .004);
    else if (j <= 100) assert.ok(clearance > .1, `brake drag during winding/quickset at ${j}`);
    const pos = blade.geometry.attributes.position;
    if (!j) initial.fromBufferAttribute(pos, 0);
    near(initial.distanceTo(new T.Vector3().fromBufferAttribute(pos, 0)), 0);
    flex = Math.max(flex, Math.abs(shoe.position.y));
    if (j % 100 === 0) near(shoe.position.y, 0, .0001);
    if (j % 100 === 50) assert.ok(Math.abs(shoe.position.y) > .08);
  }
  assert.ok(flex > .11);
});

test('the midnight driver approaches its working flank without intersecting it', () => {
  const {parts} = build(motionWork);
  const tip = parts.calendar.spin.children.find(o => o.geometry.type === 'BufferGeometry');
  tip.geometry.computeBoundingBox();
  const gap = CalendarDrive.pin - tip.geometry.boundingBox.getSize(new T.Vector3()).x / 2;
  assert.ok(gap > .001 && gap < .005, `night finger clearance ${gap}`);
});

test('signed RPM follows the selected path, including the stopped seconds and freewheel', () => {
  for (const [notch, turns] of [[0, -.25], [1, 1.25], [2, .5], [2, -.5]]) {
    const m = new Movement();
    m.selectCrown(notch, true);
    m.manual = turns;
    m.drive(.031);
    const coords = () => ({...m.angles, windingPinion: -m.hand, stem: -m.spindle, slidingPinion: -m.spindle});
    const a = coords(), dt = 1e-6, rates = {};
    for (const k of Object.keys(a)) rates[k] = rotationRate(m, k);
    m.drive(dt);
    const b = coords();
    const parts = ['settingWheel', 'dateCorrector', 'stem', 'slidingPinion', 'windingPinion', 'crownWheel', 'ratchet'];
    if (notch === 2) parts.push('cannon', 'cannonDrive', 'minuteWheel', 'hourWheel', 'minuteHand', 'hourHand',
      'secondHand', 'fourth', 'calendar', 'dateRelay');
    for (const k of parts) near(rates[k], (b[k] - a[k]) * 60 / (dt * TAU), .0001);
    m.play = false;
    for (const k of parts) near(rotationRate(m, k), 0);
  }
});

test('the directory, loupes and trays include the actual setting and click components', () => {
  const s = build(motionWork, mainAssembly, lugsAndCrown, automaticModule);
  const names = directory.flatMap(g => g.keys);
  assert.equal(new Set(names).size, names.length);
  for (const id of Object.keys(s.parts)) {
    assert.ok(names.includes(id) && catalogue[id], `missing entry: ${id}`);
    for (const k of catalogue[id].links) assert.ok(catalogue[k], `missing link: ${id} → ${k}`);
  }
  for (const [name, parts] of Object.entries({
    keyless: 'stem setting yoke jumper keySeat slidingPinion correctorLever settingWheel stopLever balance',
    pawl: 'crownWheel click clickPost clickSpring', brake: 'stopLever balance',
    settingTrain: 'slidingPinion settingWheel minuteWheel cannon cannonDrive keySeat correctorLever',
    quickDate: 'settingWheel dateCorrector dateRing keySeat correctorLever'
  })) {
    const plan = viewPlan(name, s);
    for (const k of parts.split(' ')) assert.ok(plan.keys.includes(k), `${k} missing in ${name}`);
  }
  assert.ok(traySet(3).has('stem') && !traySet(3).has('slidingPinion'));
  for (const k of ['settingWheel', 'dateCorrector', 'cannonDrive', 'cannon']) assert.ok(traySet(6).has(k));
  for (const k of ['click', 'clickPost', 'clickSpring']) assert.ok(traySet(12).has(k));
  for (const k of ['setting', 'yoke', 'jumper', 'keySeat', 'correctorLever', 'stopLever']) assert.ok(!traySet(19).has(k));
});

test('click sound is on the geometric drop, and the jumper seats at each notch in both directions', () => {
  const m = new Movement(), drops = [], seats = [];
  let start, position;
  const cues = new WatchCues((group, kind, t, volume, rate, path) => {
    if (path === 'hand') drops.push(t);
    if (path === 'detent') {
      // An intermediate detent may fall between two rendered frames.
      const at = position + (m.position - position) * (t - start) / .01;
      near(at, Math.round(at));
      seats.push(Math.round(at));
    }
  }, () => {});
  let drop;
  for (let i = 0; i < 1000; i++) {
    const old = beforeTurn(m), angle = m.angles.click;
    m.windByHand(.0001);
    if (m.angles.click - angle > .07) drop = i;
    cues.drive(m, old, i / 1000, .001, {drag: true});
  }
  assert.equal(drops.length, 1);
  assert.equal(Math.floor(drops[0] * 1000), drop);
  let t = 1;
  for (const notch of [2, 0]) {
    m.selectCrown(notch);
    while (m.shifting) {
      const old = beforeTurn(m);
      start = t;
      position = m.position;
      m.drive(.01);
      cues.drive(m, old, t, .01);
      t += .01;
    }
  }
  assert.deepEqual(seats, [1, 2, 1, 0]);
  assert.equal(drops.length, 1, 'no winding clicks when pulling the stem');
  for (const [name, part, path] of [
    ['pawl', 'clickSpring', 'hand'], ['keyless', 'jumper', 'detent'], ['quickDate', 'dateCorrector', 'quick'],
    ['quickDate', 'jumper', 'detent'], ['settingTrain', 'jumper', 'detent'],
    ['keyless', 'slidingPinion', 'adjust'], ['settingTrain', 'settingWheel', 'adjust']
  ]) {
    const a = {ids: new Set(viewPlan(name).keys)};
    a.visibilityBase = new Set(a.ids);
    assert.ok(visibleSources(a)[path], `${path} missing in ${name}`);
    a.ids.delete(part);
    assert.ok(!visibleSources(a)[path], `${path} remains audible without ${part}`);
  }
});

test('leaving the crown bench mid-command never leaves a half-set date or a fractional minute', () => {
  const m = new Movement();
  m.selectCrown(1, true);
  assert.ok(m.quickSet());
  m.drive(.39);
  m.selectCrown(0, true);
  near(m.corrector, TAU);
  near(m.angles.dateRing, CalendarDrive.spacing);
  m.selectCrown(2, true);
  m.manual = -.5;
  m.drive(.12);
  assert.equal(m.selectCrown(0), false);
  m.selectCrown(0, true);
  near(m.timeShift, 900);
  near(m.manual, 0);
  m.stemOut = true;
  const a = {...m.angles};
  assert.equal(m.selectCrown(2), false);
  m.turnCrown(-1);
  m.windByHand(.2);
  assert.deepEqual({...m.angles}, a);
});
