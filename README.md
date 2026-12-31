# 龙泡泡指针 · Paopao Cursor

支持 **夕泡泡（Dusk）**、**黍泡泡（Shu）**、**年泡泡（Nian）** 与 **祀泡泡（Si）** 四角色热切换的桌面伴侣应用，采用真 3D 透视解析 SDF 渲染与多活动模式，支持 Linux（GNOME Wayland / KDE Plasma 6 / X11）与浏览器运行。

---

## 动态九宫格展示（3×3 全动作循环 GIF）

> 每张九宫格依次展示：**360° 立体旋转 · 待机微动（眨眼/视线追踪） · 小碎步 / 涡轮冲刺（专属拖尾） · 开心蹦跳 · 扑跳与滚轮翻滚 / 拉长豆 · 眩晕（蚊香眼与旋转星环） · 专属酣睡（夕画卷 / 黍稻穗 / 年辣椒 / 祀南瓜）**

| 夕泡泡 · Dusk（默认） | 祀泡泡 · Si（岁十三） |
| :---: | :---: |
| ![夕泡泡动态九宫格](docs/grid_dusk.gif) | ![祀泡泡动态九宫格](docs/grid_si.gif) |

| 黍泡泡 · Shu | 年泡泡 · Nian |
| :---: | :---: |
| ![黍泡泡动态九宫格](docs/grid_shu.gif) | ![年泡泡动态九宫格](docs/grid_nian.gif) |

<details>
<summary>展开查看四角色 12 宫格全角度高清静态图</summary>

* **夕泡泡（Dusk）**：![夕泡泡 12 宫格](docs/preview_dusk.png)
* **祀泡泡（Si）**：![祀泡泡 12 宫格](docs/preview_si.png)
* **黍泡泡（Shu）**：![黍泡泡 12 宫格](docs/preview_shu.png)
* **年泡泡（Nian）**：![年泡泡 12 宫格](docs/preview_nian.png)

</details>

---

## 四只龙泡泡角色档案

| 角色 | 造型与专属挂饰 | 专属动作与特效 |
| :--- | :--- | :--- |
| **夕泡泡（Dusk）** | 圆润炭灰毛绒团子 · 青蓝分叉双角 / 4 枚背刺 / 4 只短脚 / 双峰尾 · 左角红绳盘结 + 带黄铜孔眼与红折线纹的金红符牌 · 琥珀橙渐变眼 + 撇嘴（`︵`） · 腰背淡金回纹带 | **青绿水墨画卷小憩**（趴睡于半展开青绿山水手卷，含卷筒、青玉轴头与朱红落款印章）· 水墨丹青青金拖尾 · 青金星芒 |
| **祀泡泡（Si / 岁十三）** | 雪白圆润包子脸体型 · 银灰→墨黑渐变短叉角 · **右角 9 颗圆润金珠串 + 左角矢车菊蓝珠与蓝顶明黄符牌** · 浅葱绿高拱开心傲娇弯眉/背刺/短脚 · 高卷墨云尾 · 无下框天蓝水光眼 + 常驻 `//` 双斜腮红 + 小虎牙 | **活泼小恶魔性格**（待机俏皮歪头踮脚小跳、高频摇尾、走跑弹跳更欢脱、自由散步更勤）· **寒墨星尘拖尾**（墨龙核心 + 冰晶青蓝 + 浅葱金星）· **抱着圆滚滚橘金小南瓜睡觉** |
| **黍泡泡（Shu）** | 温润雪白团子 · 黄→钴蓝渐变双角 · 右角 13 颗乳白玉珠串 · 左角白绳与金边朱红布条 · 鼠尾草绿渐变眼 · 灰稻田格纹 | 柔和彩虹丝带冲刺拖尾 · 粉色爱心开心蹦跳 · **抱着红绳系束的金黄稻穗/黍穗睡觉** |
| **年泡泡（Nian）** | 暖米白团子 · 朱红火焰 V 角与双峰火尾 · 奶金珠与朱印金红符牌 · 拽拽淡紫渐变眼斜红眉 · 环腰回纹 | 喷火冲刺尾焰 · 小火苗开心蹦跳 · 红辣椒睡枕流口水 |

---

## 核心技术特性

* **真 3D 透视解析 SDF 双后端渲染（WebGL GPU + CPU 回退）**
  * 共享同一几何与透视帧求解器（[paopao_frame.js](web/engine/paopao_frame.js)），采用 50–65mm 手办级柔和真透视相机（`camDist = 5.8`），具备自然近大远小、透视等宽像素描边与真实 Fresnel 边缘光；
  * [paopao_rig_gl.js](web/engine/paopao_rig_gl.js) 复用零 GC uniform 缓冲实现浏览器/WebView 下毫秒级 60–120 FPS；[paopao_rig_cpu.js](web/engine/paopao_rig_cpu.js) 提供纯 JS 无依赖回退与离线渲染能力；
  * [paopao_rig.js](web/engine/paopao_rig.js) 采用**亚像素解析对齐**，将小数位移直接注入 SDF 相机中心，慢速滑行零 1px 阶梯抖动、零双线性描边闪烁。
* **丝滑物理动画与二阶弹簧挂饰系统**
  * **五次 Hermite 惯性化过渡**（[paopao_pose.js](web/engine/paopao_pose.js)）：带速度指数滤波与防过冲限幅，17 套动作无缝衔接；
  * **二阶临界阻尼转向 + 过弯倾侧 + 光标视线追踪**（[paopao_controller.js](web/engine/paopao_controller.js)）：转向柔顺不突兀，冲刺加速前倾、转弯自然侧倾，眼睛实时跟随光标；
  * **二阶弹簧钟摆挂饰与珠串物理**：符牌/布条具备 2-DOF 摆角与轴向翻飞扭转，角上珠串具备弹性起伏，子步积分保证 30 / 60 / 120Hz 一致稳定；
  * **连续动量滚轮翻滚**：快速滚动鼠标滚轮或触控板惯性滚动时，相位连续平滑积分、双向柔和减速，彻底杜绝滚轮鬼畜。
* **多活动模式与交互体验**
  * **三种活动模式**：跟随鼠标（36–340px 可调距离，≥100px 自动侧身让路）、自由散步（避让鼠标自主巡游打盹）、原地停驻（四角停靠，靠近可互动）；
  * **完整 Dashboard 控制面板**：实时 3D 互动舞台、2×2 四角色卡片、6 个快捷演示卡、All States 17 动作逐帧预览器（8 方向转盘 + 变速）、自由染色（身体/角尾/瞳色）、12 宫格在线导出、精准点击热点标记与 WebAudio 真实 MP3 音效；
  * **Linux 原生桌面透明悬浮（Tauri v2）**：全屏透明穿透置顶悬浮窗（`set_ignore_cursor_events(true)`）+ 原生系统托盘（支持一键切换四只龙泡泡与模式），附带适配 GNOME Shell 45–51 的 Wayland D-Bus 扩展 `linux-bridge/gnome-extension/` 与 KDE Plasma 6 KWin 脚本。

---

## Releases 下载与安装

前往 [GitHub Releases](https://github.com/0dusk0/paopao-cursor/releases) 下载对应平台的预编译安装包：

| 平台 | 发行格式 | 说明 |
| :--- | :--- | :--- |
| **Linux (Ubuntu / Debian / Arch 等)** | `.deb` / `.AppImage` | 安装 `.deb` 或直接赋予 `.AppImage` 可执行权限后运行；GNOME Wayland 用户可在面板中一键安装扩展以启用全屏原生指针追踪 |
| **Windows (x64)** | `.exe` (NSIS) / `.msi` | 双击安装运行，支持系统托盘切换角色与活动模式 |
| **macOS (Apple Silicon / Intel)** | `.dmg` | 拖入 Applications 即可运行 |

> 推送 `v*` 标签（如 `v1.0.0`）或手动触发 GitHub Actions 工作流 `.github/workflows/release.yml`，即可自动为 Linux / Windows / macOS 构建并发布新的 Release。

---

## 构建方法（从源码编译）

### 1. 环境依赖

* **Node.js 18+**（运行本地 Web 预览、预览图与 GIF 离线导出）
* **Rust & Cargo（stable）**（编译 Tauri v2 原生桌面应用）
* **ffmpeg**（可选，仅在使用 `npm run preview-gif` 导出动态九宫格 GIF 时需要）
* **Linux 系统构建依赖（Ubuntu / Debian）**：

```bash
sudo apt-get update
sudo apt-get install -y build-essential curl wget file libssl-dev \
  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libxdo-dev
```

### 2. 浏览器零编译预览

```bash
git clone git@github.com:0dusk0/paopao-cursor.git
cd paopao-cursor
npm run web
```

启动后在浏览器打开：
* 控制面板：`http://127.0.0.1:1420/dashboard.html`
* 全屏悬浮试玩：`http://127.0.0.1:1420/overlay.html`

### 3. 编译 Tauri v2 桌面端可执行文件或安装包

仅编译本地发布二进制（位于 `src-tauri/target/release/paopao-cursor`）：

```bash
cd src-tauri
cargo build --release
./target/release/paopao-cursor
```

打包当前平台安装包（`.deb` / `.AppImage` / `.msi` / `.exe` / `.dmg`，输出至 `src-tauri/target/release/bundle/`）：

```bash
npx -y @tauri-apps/cli@2 build
```

开发模式热运行：

```bash
npx -y @tauri-apps/cli@2 dev
```

### 4. 离线导出动态九宫格 GIF 与 12 宫格静态预览图

```bash
npm run preview-gif
npm run preview-sheet
```

输出产物位于 `docs/grid_{dusk,shu,nian,si}.gif`、`docs/preview_{dusk,shu,nian,si}.png` 以及 `src-tauri/icons/`。

### 5. Linux Wayland 桌面桥接（可选）

* **GNOME Shell 45–51**：在桌面端控制面板点击「安装 GNOME 扩展」，或手动复制 `linux-bridge/gnome-extension/` 至 `~/.local/share/gnome-shell/extensions/paopao-cursor@local` 后执行 `gnome-extensions enable paopao-cursor@local`（Wayland 首次安装后注销重登生效）。
* **KDE Plasma 6**：在 KWin 脚本设置中导入并启用 `linux-bridge/kwin/paopao-cursor.js`。

### 6. 发布新版本 Release

```bash
git tag v1.0.0
git push origin v1.0.0
```

---

## 致谢与声明

* 桌面光标伴侣交互创意来源致敬 Bitan Paul（[@bitan_builds](https://x.com/bitan_builds)）的 *Cat Cursor* 概念，以及社区各开源原生实现带来的性能优化思路。
* 年泡泡与黍泡泡造型及参考实现来源：[leaf0329/longpaopao-cursor](https://github.com/leaf0329/longpaopao-cursor)（`git@github.com:leaf0329/longpaopao-cursor.git`）。
* 本项目为纯个人兴趣制作的**非商业同人开源小工具**，形象原型灵感源自《明日方舟》与《明日方舟：终末地》岁家龙泡泡（夕泡泡、黍泡泡、年泡泡、祀泡泡）相关设定，相关角色版权归原版权方所有；代码部分采用 MIT License 开源。
