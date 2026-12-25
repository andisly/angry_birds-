const path = require('path');
const Matter = require('./matter.min.js');
global.Matter = Matter;
require('./game-config.js');

function el(id) {
  const listeners = {};
  const stub = {
    id, textContent: '', innerHTML: '', style: {}, width: 0, height: 0, offsetWidth: 0,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    querySelectorAll() { return [el('s1'), el('s2'), el('s3')]; },
    setPointerCapture() {},
    appendChild() {}, removeChild() {}, remove() {},
    dataset: {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 540 }; },
    getContext() { return new Proxy({}, { get(t, p) { if (p in t) return t[p]; return () => ({ addColorStop() {} }); }, set(t, p, v) { t[p] = v; return true; } }); },
    __listeners: listeners
  };
  return stub;
}
const els = {};
global.document = {
  getElementById(id) { return els[id] || (els[id] = el(id)); },
  createElement(tag) { return el(tag + '_' + Object.keys(els).length); }
};
global.window = global;
global.devicePixelRatio = 1;
global.localStorage = { getItem() { return null; }, setItem() {} };
global.addEventListener = function () {};
let raf = null;
global.requestAnimationFrame = function (fn) { raf = fn; };

require('./game.js');

global.__game.load(0);   // 进入第 1 关（默认停在主界面，主界面只跑待机动画）

let now = performance.now();
let frames = 0;
function advance(n) {
  for (let i = 0; i < n; i++) { now += 16.7; frames++; raf(now); }
}
function fire(type, x, y) {
  const ls = els.game.__listeners[type] || [];
  ls.forEach(fn => fn({ type, clientX: x, clientY: y, button: 0, pointerId: 1, preventDefault() {} }));
}
function shoot(pullX, pullY) {
  if (global.__game.state().phase === 6) advance(40);   // 等小鸟跳上弹弓
  const ax = 168, ay = 366;
  fire('pointerdown', ax, ay);
  fire('pointermove', ax + pullX, ay + pullY);
  // 稍微推进一两帧再松手
  advance(2);
  fire('pointerup', ax + pullX, ay + pullY);
}

console.log('init:', JSON.stringify(global.__game.state()));
advance(40);
console.log('after 40 frames idle:', JSON.stringify(global.__game.state()));

const shots = [[-100, 45], [-105, 30], [-95, 58], [-110, 20]];
for (const s of shots) {
  let st = global.__game.state();
  if (st.phase === 4 || st.phase === 5) break;
  shoot(s[0], s[1]);
  advance(3);
  console.log('launched', s, '->', JSON.stringify(global.__game.state()));
  advance(420);
  st = global.__game.state();
  console.log('  settled ->', JSON.stringify(st));
}

// 检查窗口里的 DOM 文本
console.log('score label:', els['score-label'].innerHTML, '| modal title:', els['m-title'].textContent, '| modal score:', els['m-score'].textContent);
// 连打几发直到结束，验证流程能走到结算
let guard = 0;
while (guard++ < 6) {
  const st = global.__game.state();
  if (st.phase === 4 || st.phase === 5) break;
  if (st.phase === 0) { shoot(-104, 36); advance(380); }
  else advance(60);
}
console.log('final:', JSON.stringify(global.__game.state()), '| modal:', els['m-title'].textContent, els['m-score'].textContent, els['m-best'].textContent);
