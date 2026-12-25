# 第三方组件与权利声明 / Third-Party Notices

本仓库的原创代码以 MIT License 发布（见 [LICENSE](LICENSE)）。以下第三方组件、商标与权利归属于各自权利人。

## 运行时内联的第三方代码

### Matter.js 0.19.0

- 文件：`matter.min.js`（被 `build.js` 内联进 `愤怒的小鸟.html` 与 `docs/index.html`）
- 许可：MIT License
- 版权：Copyright (c) 2014-2021 @liabru (http://brm.io/matter-js/)
- 说明：文件头部保留了原始版权与许可注释，未作删改。许可全文见 <https://github.com/liabru/matter-js/blob/master/LICENSE>

## 桌面版使用（不随仓库分发二进制）

### Electron 45

- 用途：桌面版窗口与运行时（`desktop/`）
- 许可：MIT License — <https://github.com/electron/electron/blob/main/LICENSE>
- 说明：打包生成的 exe 内含 Chromium、Node.js 等组件，各自遵循其开源许可（BSD 风格 / MIT 等）。若对外分发打包产物，请自行附上 Electron 的许可文本。

### @electron/packager 20

- 用途：仅构建期打包工具
- 许可：BSD-2-Clause — <https://github.com/electron/packager/blob/main/LICENSE>

## 游戏内容与素材

- **画面**：全部角色、场景、图标、粒子由本仓库代码使用 HTML5 Canvas 2D 实时绘制，没有引入任何外部图片素材。
- **音频**：全部音效由 Web Audio API 实时合成，没有引入任何音频文件。
- **字体**：界面使用系统字体（PingFang SC / Microsoft YaHei / Segoe UI 等），未打包或分发字体文件。
- **数据**：关卡配置、文案均为本项目原创。

## 商标与知识产权

“Angry Birds”“愤怒的小鸟”名称、标识、角色形象及相关知识产权归 **Rovio Entertainment Corporation** 及其关联公司所有。

本项目是**非商业、非官方的粉丝作品**，与 Rovio 无关联，未获其授权、赞助或认可；未使用原版游戏的任何美术、音频、字体、关卡或代码资源。相关名称仅用于说明与指代。请勿将本项目用于商业用途。

如权利人认为本仓库内容不妥，请通过 Issue 联系，作者将立即处理。
