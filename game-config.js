(function (root) {
  var GROUND_Y = 470;

  // crush：被挤压 / 被重物压住时的受伤倍率； crushText：图例用的简短说明
  var MAT = {
    wood: { hp: 45, density: 0.0016, friction: 0.55, restitution: 0.08, crush: 1.0, crushName: '一般' },
    ice: { hp: 20, density: 0.0010, friction: 0.35, restitution: 0.12, crush: 1.9, crushName: '脆弱' },
    stone: { hp: 95, density: 0.0032, friction: 0.65, restitution: 0.05, crush: 0.4, crushName: '坚硬' },
    tnt: { hp: 16, density: 0.0012, friction: 0.6, restitution: 0.05, crush: 1.4, crushName: '敏感' }
  };

  function block(mat, cx, bottom, w, h, angle) {
    return { type: mat, x: cx, y: bottom - h / 2, w: w, h: h, angle: angle || 0 };
  }
  function pig(cx, bottom, r) {
    r = r || 18;
    return { type: 'pig', x: cx, y: bottom - r, r: r };
  }

  var levels = [
    {
      name: '初来乍到',
      birds: ['red', 'red', 'red'],
      tip: '按住小鸟往后拖瞄准，松手发射',
      star2: 14000,
      star3: 21000,
      items: [
        block('wood', 640, 470, 20, 90),
        block('wood', 740, 470, 20, 90),
        block('wood', 690, 380, 150, 20),
        pig(690, 470),
        pig(690, 360)
      ]
    },
    {
      name: '冰火两重天',
      birds: ['red', 'yellow', 'red', 'yellow'],
      tip: '黄鸟飞起来后再点一下，会猛地向前冲刺',
      star2: 17000,
      star3: 26000,
      items: [
        block('ice', 600, 470, 22, 86),
        block('ice', 680, 470, 22, 86),
        block('ice', 640, 384, 124, 18),
        pig(640, 366),

        block('wood', 784, 470, 22, 76),
        block('wood', 864, 470, 22, 76),
        block('wood', 824, 394, 124, 18),
        pig(824, 376),
        pig(738, 470)
      ]
    },
    {
      name: '石头城堡',
      birds: ['red', 'yellow', 'bomb', 'yellow'],
      tip: '黄鸟能冲刺 · 炸弹鸟飞起来后点一下原地爆炸',
      star2: 18000,
      star3: 28000,
      items: [
        block('stone', 700, 470, 24, 104),
        block('stone', 860, 470, 24, 104),
        block('ice', 780, 470, 20, 104),
        block('stone', 780, 366, 210, 22),
        pig(741, 470),
        pig(819, 470),
        block('wood', 735, 344, 20, 84),
        block('wood', 825, 344, 20, 84),
        block('wood', 780, 260, 130, 18),
        pig(780, 242)
      ]
    },
    {
      name: '火药库',
      birds: ['red', 'red', 'bomb'],
      star2: 13000,
      star3: 20000,
      tip: 'TNT 一点就炸 · 炸弹鸟飞起来后点一下也能引爆一片',
      items: [
        block('wood', 620, 470, 20, 96),
        block('wood', 780, 470, 20, 96),
        block('wood', 700, 374, 190, 20),
        block('tnt', 700, 470, 44, 44),
        pig(652, 470),
        pig(748, 470),
        pig(700, 354)
      ]
    },
    {
      name: '气球空投',
      birds: ['red', 'yellow', 'bomb'],
      star2: 17000,
      star3: 23000,
      tip: '气球一碰就破 · 炸弹鸟的爆炸也能掀翻它',
      items: [
        block('stone', 600, 470, 24, 100),
        block('stone', 700, 470, 24, 100),
        block('stone', 650, 370, 150, 20),
        { type: 'helmet', x: 650, y: 332, r: 18 },
        pig(760, 470),
        { type: 'balloon', x: 828, pigY: 282, rope: 92 }
      ]
    },
    {
      name: '蹦床奇兵',
      birds: ['yellow', 'red', 'bomb'],
      star2: 17000,
      star3: 26000,
      tip: '蹦床能把小鸟弹上天 · 黄鸟冲刺飞得更远',
      items: [
        { type: 'tramp', x: 430, y: 439, w: 124, h: 18, angle: -22 },
        block('stone', 700, 470, 26, 150),
        block('stone', 860, 470, 26, 150),
        block('stone', 780, 320, 210, 22),
        pig(780, 298),
        pig(738, 470),
        block('tnt', 806, 470, 44, 44),
        block('wood', 738, 298, 20, 70),
        block('wood', 822, 298, 20, 70),
        block('wood', 780, 228, 130, 18),
        { type: 'big', x: 780, y: 186, r: 24 }
      ]
    }
  ];

  var PIGS = {
    pig: { hp: 26, r: 18, density: 0.0014, name: '普通猪' },
    helmet: { hp: 56, r: 18, density: 0.0016, name: '钢盔猪' },
    big: { hp: 42, r: 24, density: 0.0015, name: '大块头猪' }
  };

  var SKINS = [
    { id: 'classic', bird: 'red', name: '经典红鸟', desc: '原汁原味的暴脾气', cost: 0, look: '' },
    { id: 'red_pirate', bird: 'red', name: '海盗头巾', desc: '头巾一系、独眼一瞪，船长上线', cost: 6, look: 'pirate' },
    { id: 'red_chef', bird: 'red', name: '大厨高帽', desc: '戴上高帽，撞出去的都像刚出炉', cost: 8, look: 'chef' },
    { id: 'red_hero', bird: 'red', name: '超级英雄', desc: '蓝面罩配小披风，正义感拉满', cost: 10, look: 'hero' },
    { id: 'classic_y', bird: 'yellow', name: '经典黄鸟', desc: '天生急性子，冲得最快', cost: 0, look: '' },
    { id: 'yellow_bolt', bird: 'yellow', name: '闪电羽冠', desc: '头顶两道小闪电，冲刺更有冲劲', cost: 8, look: 'bolt' },
    { id: 'yellow_scarf', bird: 'yellow', name: '火红围巾', desc: '围巾往后一飘，飞起来像一阵风', cost: 8, look: 'scarf' },
    { id: 'yellow_crown', bird: 'yellow', name: '小皇冠', desc: '自带主角光环，冲刺也要有排面', cost: 10, look: 'crown' },
    { id: 'classic_b', bird: 'bomb', name: '经典炸弹鸟', desc: '易燃易爆炸的黑色小炮弹', cost: 0, look: '' },
    { id: 'bomb_bolts', bird: 'bomb', name: '科学怪人螺栓', desc: '两侧铆着大螺栓，一碰就要通电', cost: 8, look: 'bolts' },
    { id: 'bomb_hardhat', bird: 'bomb', name: '工程安全帽', desc: '安全帽戴好，然后照炸不误', cost: 10, look: 'hardhat' },
    { id: 'bomb_monocle', bird: 'bomb', name: '绅士单片镜', desc: '单片镜配红领结，引爆前先讲礼貌', cost: 12, look: 'monocle' }
  ];

  var CODEX_BIRDS = [
    { id: 'red', name: '红鸟', desc: '弹弓队的主力，没有特殊技能，但力气不小。' },
    { id: 'yellow', name: '黄鸟', desc: '飞起来后再点一下屏幕，会猛地向前冲刺，专钻木头和冰块。' },
    { id: 'bomb', name: '炸弹鸟', desc: '飞起来后再点一下，原地爆炸，一炸一大片。' }
  ];

  var CODEX_PIGS = [
    { id: 'pig', name: '普通猪', desc: '最常见的绿猪，被砸到或者从高处摔下来就完蛋。' },
    { id: 'helmet', name: '钢盔猪', desc: '戴着铁头盔的硬茬，比普通猪耐打一倍，得砸得更狠。' },
    { id: 'big', name: '大块头猪', desc: '又胖又耐打，用炸弹或者让它摔一跤更稳妥。' },
    { id: 'balloon', name: '气球猪', desc: '靠气球吊在半空，气球一破，它就会摔下来。' }
  ];

  // 建筑材质受压表现（图鉴里的静态说明，不参与收集）
  var CODEX_MATS = [
    { id: 'ice', name: '冰块', desc: '透明好看却不抗压，被重物压住或夹在中间，很快就会碎裂。' },
    { id: 'wood', name: '木头', desc: '中规中矩的承重材料，受挤压时正常掉血，经不起反复碾压。' },
    { id: 'stone', name: '石头', desc: '又沉又硬，自己常是压别人的那一方；被挤压时几乎不掉血。' },
    { id: 'tnt', name: 'TNT 箱', desc: '脾气火爆，被挤压也会慢慢掉血，压过头就直接炸开。' }
  ];

  root.GAME = {
    W: 960,
    H: 540,
    GROUND_Y: GROUND_Y,
    GRAVITY: 1.1,
    MAT: MAT,
    PIG: { hp: 26, r: 18, density: 0.0014 },
    PIGS: PIGS,
    BIRD: { r: 18, density: 0.0075, frictionAir: 0.002, restitution: 0.35, friction: 0.6 },
    BIRDS: {
      // powerMul：发射初速相对 SLING.power 的系数（0.86 即慢 14%）
      // 黄鸟初速略慢，飞得稳一些，方便看清冲刺方向
      red: { r: 18, density: 0.0075, ability: 'none', powerMul: 1 },
      yellow: { r: 17, density: 0.0082, ability: 'dash', powerMul: 0.86 },
      bomb: { r: 20, density: 0.0092, ability: 'boom', powerMul: 1 }
    },
    SLING: { x: 168, y: 366, maxPull: 115, power: 0.14 },
    SCORE: { pig: 5000, block: 500, birdLeft: 5000 },
    SKINS: SKINS,
    CODEX_BIRDS: CODEX_BIRDS,
    CODEX_PIGS: CODEX_PIGS,
    CODEX_MATS: CODEX_MATS,
    levels: levels
  };
})(typeof window !== 'undefined' ? window : globalThis);
