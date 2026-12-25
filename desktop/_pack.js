const path = require('path');
const fs = require('fs');
const { packager } = require('@electron/packager');

const ROOT = __dirname;
const APP_NAME = '愤怒的小鸟';

// 打包前先同步最新的单文件游戏，保证桌面版和网页版内容一致
try {
  fs.mkdirSync(path.join(ROOT, 'app'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, '..', '愤怒的小鸟.html'), path.join(ROOT, 'app', 'index.html'));
} catch (e) {
  console.error('同步 愤怒的小鸟.html 失败：' + e.message);
  process.exit(1);
}

var opts = {
  dir: ROOT,
  name: APP_NAME,
  executableName: APP_NAME,
  appVersion: '1.0.0',
  platform: 'win32',
  arch: 'x64',
  out: path.join(ROOT, '..'),
  overwrite: true,
  asar: true,
  prune: true,
  ignore: [
    /^\/dist($|\/)/,
    /^\/package-lock\.json$/,
    /^\/_pack\.js$/
  ],
  win32metadata: {
    CompanyName: 'Pocket Slingshot',
    FileDescription: '愤怒的小鸟 · 弹弓大作战',
    ProductName: APP_NAME,
    OriginalFilename: APP_NAME + '.exe'
  }
};
// 自定义图标为可选文件：仓库未附带 icon.ico 时退回 Electron 默认图标
if (fs.existsSync(path.join(ROOT, 'icon.ico'))) opts.icon = path.join(ROOT, 'icon.ico');

packager(opts).then(function (paths) {
  console.log('PACKED', JSON.stringify(paths));
}).catch(function (e) {
  console.error('PACK FAIL', e && e.stack || e);
  process.exit(1);
});
