const Matter = require('./matter.min.js');
const { Engine, Composite, Bodies, Body, Constraint } = Matter;
require('./game-config.js');
const CFG = globalThis.GAME;
const TICK = 1000 / 60;
const TICK_ACC = 0.001 * CFG.GRAVITY * TICK * TICK;

function build(level) {
  const engine = Engine.create();
  engine.gravity.y = CFG.GRAVITY;
  const world = engine.world;
  Composite.add(world, Bodies.rectangle(480, CFG.GROUND_Y + 80, 2600, 160, { isStatic: true, friction: 0.9 }));
  const actors = [];
  const balloons = [];
  const track = (b, label) => { actors.push({ b, x: b.position.x, y: b.position.y, label: label || (b.game.kind + '/' + (b.game.mat || '')) }); };

  for (const it of level.items) {
    if (it.type === 'pig' || it.type === 'helmet' || it.type === 'big') {
      const def = (CFG.PIGS && CFG.PIGS[it.type]) || CFG.PIG;
      const b = Bodies.circle(it.x, it.y, it.r, { density: def.density || CFG.PIG.density, friction: 0.55, restitution: 0.2 });
      Body.setInertia(b, Infinity);
      b.game = { kind: 'pig', hp: def.hp, maxHp: def.hp, r: it.r };
      Composite.add(world, b);
      track(b, it.type);
    } else if (it.type === 'balloon') {
      const rope = it.rope || 80;
      const pigB = Bodies.circle(it.x, it.pigY, CFG.PIG.r, { density: CFG.PIG.density, friction: 0.55, restitution: 0.2 });
      Body.setInertia(pigB, Infinity);
      pigB.game = { kind: 'pig', hp: CFG.PIG.hp, maxHp: CFG.PIG.hp, r: CFG.PIG.r };
      Composite.add(world, pigB);
      track(pigB, 'balloonPig');
      const bal = Bodies.circle(it.x, it.pigY - rope, 24, { density: 0.0005, frictionAir: 0.04, friction: 0.2, restitution: 0.1 });
      bal.game = { kind: 'balloon' };
      Composite.add(world, bal);
      track(bal, 'balloon');
      balloons.push({ bal, pigB });
      const anchor = Bodies.circle(it.x, CFG.GROUND_Y + 4, 4, { isStatic: true });
      Composite.add(world, anchor);
      Composite.add(world, Constraint.create({ bodyA: pigB, bodyB: bal, length: rope, stiffness: 0.85, damping: 0.25 }));
      Composite.add(world, Constraint.create({ bodyA: pigB, bodyB: anchor, length: CFG.GROUND_Y + 4 - it.pigY, stiffness: 0.92, damping: 0.3 }));
    } else if (it.type === 'tramp') {
      const b = Bodies.rectangle(it.x, it.y, it.w, it.h, { isStatic: true, angle: (it.angle || 0) * Math.PI / 180, friction: 0.1, restitution: 0.985 });
      b.game = { kind: 'tramp' };
      Composite.add(world, b);
    } else {
      const m = CFG.MAT[it.type];
      const b = Bodies.rectangle(it.x, it.y, it.w, it.h, { density: m.density, friction: m.friction, frictionStatic: 0.9, restitution: m.restitution, angle: (it.angle || 0) * Math.PI / 180 });
      b.game = { kind: 'block', mat: it.type, hp: m.hp, maxHp: m.hp, w: it.w, h: it.h };
      Composite.add(world, b);
      track(b);
    }
  }
  return { engine, actors, balloons };
}

let ok = true;
CFG.levels.forEach((lv, li) => {
  const { engine, actors, balloons } = build(lv);
  for (let i = 0; i < 240; i++) {
    for (const { bal, pigB } of balloons) {
      Body.applyForce(bal, bal.position, { x: 0, y: -(bal.mass + pigB.mass) * TICK_ACC * 1.4 });
    }
    Engine.update(engine, TICK);
  }
  let maxD = 0, who = '';
  for (const a of actors) {
    const d = Math.hypot(a.b.position.x - a.x, a.b.position.y - a.y);
    if (d > maxD) { maxD = d; who = a.label; }
  }
  const okLv = maxD < 12;
  if (!okLv) ok = false;
  console.log('Level', li + 1, lv.name, '| max drift 4s:', maxD.toFixed(2), 'px at', who, '| bodies:', actors.length, '| balloons:', balloons.length, okLv ? 'STABLE' : 'UNSTABLE!');
});
process.exit(ok ? 0 : 1);
