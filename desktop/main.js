const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

const SMOKE = process.argv.includes('--smoke');
let win = null;

// 纯 2D Canvas 小游戏，关闭硬件加速最稳（远程桌面 / 虚拟机 / 老显卡上都不会黑屏）
app.disableHardwareAcceleration();
// 页面只加载打包内的本地文件（已禁用 nodeIntegration、限制导航），这里关掉 Chromium 沙盒换取最大兼容性
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');
// 存档与缓存放在纯英文目录，避免中文路径带来的编码问题
try { app.setPath('userData', path.join(app.getPath('appData'), 'AngryBirdsMini')); } catch (e) {}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 800,
    minHeight: 450,
    useContentSize: true,
    show: false,
    backgroundColor: '#8fd1ee',
    title: '愤怒的小鸟',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      backgroundThrottling: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.once('ready-to-show', () => {
    if (SMOKE) win.showInactive();
    else win.show();
  });

  // F11 切换全屏；开发模式下 F12 打开调试面板
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    } else if (input.key === 'F12' && !app.isPackaged) {
      win.webContents.toggleDevTools();
      e.preventDefault();
    }
  });

  // 只允许加载打包内的本地页面
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });
  win.on('closed', () => { win = null; });

  // 冒烟测试：加载页面 → 进第 1 关读状态 → 写 json → 退出
  if (SMOKE) {
    const out = path.join(process.env.TEMP || __dirname, 'angrybirds-smoke.json');
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        let res;
        try {
          res = await win.webContents.executeJavaScript(`(function () {
            try {
              var c = document.querySelector('canvas');
              if (!window.__game) return JSON.stringify({ ok: false, why: 'no __game' });
              var ls = false;
              try { localStorage.setItem('__smoke', '1'); ls = localStorage.getItem('__smoke') === '1'; localStorage.removeItem('__smoke'); } catch (e) {}
              __game.load(0);
              __game.tick(40);
              var st0 = __game.state();
              var fired = __game.fire(30, 115);
              __game.tick(30);
              var st1 = __game.state();
              __game.open('shop');
              var cards = document.querySelectorAll('#shop-grid .shop-card').length;
              var portraits = document.querySelectorAll('#shop-grid canvas.portrait').length;
              // 模拟鼠标拖拽发射
              __game.load(0);
              __game.tick(40);
              var cv = document.querySelector('canvas');
              var rect = cv.getBoundingClientRect();
              function pe(type, wx, wy) {
                cv.dispatchEvent(new PointerEvent(type, {
                  clientX: rect.left + wx * rect.width / 960,
                  clientY: rect.top + wy * rect.height / 540,
                  pointerId: 1, bubbles: true, button: 0, buttons: 1
                }));
              }
              pe('pointerdown', 168, 366);
              var phaseDrag = __game.state().phase;
              pe('pointermove', 108, 416);
              pe('pointerup', 108, 416);
              __game.tick(20);
              var st2 = __game.state();
              return JSON.stringify({
                ok: true,
                canvas: c ? c.width + 'x' + c.height : null,
                title: document.title,
                localStorage: ls,
                level0: { phase0: st0.phase, birds: st0.birdsLeft, level: st0.level },
                fired: fired,
                afterFly: { phase: st1.phase, bird: st1.bird && st1.bird.type, vx: st1.bird && st1.bird.vx },
                drag: { phaseDrag: phaseDrag, phase: st2.phase, bird: st2.bird && st2.bird.type, vx: st2.bird && st2.bird.vx, vy: st2.bird && st2.bird.vy },
                shopCards: cards,
                shopPortraits: portraits,
                audio: !!(window.AudioContext || window.webkitAudioContext)
              });
            } catch (e) {
              return JSON.stringify({ ok: false, why: e.message });
            }
          })()`);
        } catch (e) {
          res = JSON.stringify({ ok: false, why: String((e && e.message) || e) });
        }
        try { fs.writeFileSync(out, res); } catch (e) {}
        app.quit();
      }, 1500);
    });
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
