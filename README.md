# 龙泡泡指针 · Paopao Cursor

> **Windows x64** 从 [v1.0.9 全平台发布页](https://github.com/0dusk0/paopao-cursor/releases/tag/v1.0.9) 下载便携版或安装包。需要 Microsoft Edge WebView2 Runtime。

夕、黍、年、祀、令、那么长龙泡泡和望，七只龙泡泡可以单独行动，也能结队跟随鼠标。原生支持 Linux（Hyprland、GNOME Wayland、KDE Plasma 6、X11），可在浏览器中预览。


---

### 七角色动作预览

| 夕泡泡 · Dusk（默认） | 祀泡泡 · Si（v1.0.7 +） |
| :---: | :---: |
| ![夕泡泡动态九宫格](docs/grid_dusk.gif) | ![祀泡泡动态九宫格](docs/grid_si.gif) |

| 黍泡泡 · Shu | 年泡泡 · Nian |
| :---: | :---: |
| ![黍泡泡动态九宫格](docs/grid_shu.gif) | ![年泡泡动态九宫格](docs/grid_nian.gif) |

| 令泡泡 · Ling（v1.0.8 起） | 那么长龙泡泡 · Longnian |
| :---: | :---: |
| ![令泡泡动态九宫格](docs/grid_ling.gif) | ![那么长龙泡泡动态九宫格](docs/grid_longnian.gif) |

| 望泡泡 · Wang |
| :---: |
| ![望泡泡动态九宫格](docs/grid_wang.gif) |

[下载 v1.0.9 五角色 GIF 合集](https://github.com/0dusk0/paopao-cursor/releases/download/v1.0.9/PaopaoCursor-1.0.9-gifs.zip)

<details>
<summary>展开查看七角色 12 宫格全角度高清静态图</summary>

* **夕泡泡（Dusk）**：![夕泡泡 12 宫格](docs/preview_dusk.png)
* **祀泡泡（Si）**：![祀泡泡 12 宫格](docs/preview_si.png)
* **黍泡泡（Shu）**：![黍泡泡 12 宫格](docs/preview_shu.png)
* **年泡泡（Nian）**：![年泡泡 12 宫格](docs/preview_nian.png)
* **令泡泡（Ling）**：![令泡泡 12 宫格](docs/preview_ling.png)
* **那么长龙泡泡（Longnian）**：![那么长龙泡泡 12 宫格](docs/preview_longnian.png)
* **望泡泡（Wang）**：![望泡泡 12 宫格](docs/preview_wang.png)

</details>

---

## 核心技术特性

* **真 3D 透视解析 SDF 双后端渲染（WebGL GPU + CPU 回退）**
  * 共享同一几何与透视帧求解器（[paopao_frame.js](web/engine/paopao_frame.js)），采用 50–65mm 手办级柔和真透视相机（`camDist = 5.8`），具备自然近大远小、透视等宽像素描边与真实 Fresnel 边缘光；
  * [paopao_rig_gl.js](web/engine/paopao_rig_gl.js) 复用零 GC uniform 缓冲实现浏览器/WebView 下毫秒级 60–120 FPS；[paopao_rig_cpu.js](web/engine/paopao_rig_cpu.js) 提供纯 JS 无依赖回退与离线渲染能力；
  * [paopao_rig.js](web/engine/paopao_rig.js) 采用亚像素解析对齐，将小数位移直接注入 SDF 相机中心，慢速滑行零 1px 阶梯抖动、零双线性描边闪烁。
* **丝滑物理动画与挂饰系统**
  * **五次 Hermite 惯性化过渡**（[paopao_pose.js](web/engine/paopao_pose.js)）：带速度指数滤波与防过冲限幅，17 套动作无缝衔接；
  * **二阶临界阻尼转向 + 过弯倾侧 + 光标视线追踪**（[paopao_controller.js](web/engine/paopao_controller.js)）：转向柔顺不突兀，冲刺加速前倾、转弯自然侧倾，眼睛实时跟随光标；
  * **二阶弹簧钟摆挂饰与珠串物理**：符牌/布条具备 2-DOF 摆角与轴向翻飞扭转，角上珠串具备弹性起伏，子步积分保证 30 / 60 / 120Hz 一致稳定；
  * **连续动量滚轮翻滚**：快速滚动鼠标滚轮或触控板惯性滚动时，相位连续平滑积分、双向柔和减速，彻底杜绝滚轮鬼畜。
* **多活动模式与交互体验**
  * **三种活动模式**：跟随鼠标（36–340px 可调距离，根据朝向和角色大小自动留出光标空间）、自由散步（避让鼠标自主巡游打盹）、原地停驻（四角停靠，靠近可互动）；
  * **完整 Dashboard 控制面板**：实时 3D 互动舞台、七角色卡片、6 个快捷演示卡、All States 17 动作逐帧预览器（8 方向转盘 + 变速）、自由染色（身体/角尾/瞳色）、12 宫格在线导出、精准点击热点标记与 WebAudio 真实 MP3 音效；
  * **Linux 原生桌面透明悬浮（Tauri v2）**：全屏透明穿透置顶悬浮窗（`set_ignore_cursor_events(true)`）+ 原生系统托盘（支持一键切换七只龙泡泡与模式），附带适配 GNOME Shell 45–51 的 Wayland D-Bus 扩展 `linux-bridge/gnome-extension/` 与 KDE Plasma 6 KWin 脚本。

---

## Releases 下载与安装

前往 [GitHub Releases](https://github.com/0dusk0/paopao-cursor/releases) 直接下载对应平台开箱即用的便携包或安装包：

| 平台 | 发行文件 | 说明 |
| :--- | :--- | :--- |
| **Windows x64** | `PaopaoCursor-windows-x64.exe` | 便携版直接运行，也可选择安装版 EXE 或 MSI |
| **Linux (x64 单文件)** | `PaopaoCursor-linux-x64.AppImage` | 赋予可执行权限（`chmod +x`）后直接运行 |
| **Linux (Ubuntu / Debian)** | `PaopaoCursor-linux-x64.deb` | `sudo apt install ./PaopaoCursor-linux-x64.deb` |
| **Linux 便携包** | `PaopaoCursor-linux-x64-portable.tar.gz` | 解压后运行 `./PaopaoCursor`（内含 Hyprland、GNOME 和 KDE 桥接脚本） |
| **macOS (Apple Silicon / Intel)** | `PaopaoCursor-macos-aarch64.dmg` / `x64.dmg` | 挂载后拖入 Applications 即可运行 |



---

### Windows 开机自启动

打开「设置 → 声音与系统 → 开机自启动」。默认关闭，启用后只为当前用户登记登录启动项，无需管理员权限。登录时直接运行泡泡和托盘，不加载控制面板。单击托盘图标或再次运行程序可打开面板。退出应用不会取消自启动。

请先把便携版放在固定位置。移动后可在新位置重新开启以更新路径，卸载或删除前请先关闭此开关。若 Windows 在任务管理器的「启动应用」中禁用了该项目，请在那里恢复启用。

## 构建方法（从源码编译）

### 1. 环境依赖

* **Node.js 18+**（运行本地 Web 预览、预览图与 GIF 离线导出）
* **Rust & Cargo（stable）**（编译 Tauri v2 原生桌面应用）
* **ffmpeg**（可选，仅在使用 `npm run preview-gif` 导出动态 GIF 时需要）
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

打包当前平台安装包（`.deb` / `.AppImage` / `.dmg`，输出至 `src-tauri/target/release/bundle/`）：

```bash
npx -y @tauri-apps/cli@2 build
```

开发模式热运行：

```bash
npx -y @tauri-apps/cli@2 dev --no-default-features
```

### 4. 离线导出动态 GIF 与 12 宫格静态预览图

```bash
npm run preview-gif
npm run preview-sheet
```

输出产物位于 `docs/grid_{dusk,shu,nian,si,ling,longnian,wang}.gif`、`docs/preview_{dusk,shu,nian,si,ling,longnian,wang}.png` 以及 `src-tauri/icons/`。

### 5. Linux 桌面桥接

#### Linux 启动与显示后端

控制面板先显示控件，再逐帧生成预览。悬浮层收到首个指针坐标后开始绘制。自定义指针完成首次绘制前会保留系统光标。托盘服务的检测在 Wayland 会话中异步进行，关闭面板后泡泡继续运行。再次启动程序会唤起已有面板，也可以在「声音与系统」中退出程序。Linux 登录自启动使用用户配置目录下的 `autostart/paopao-cursor.desktop`。

- Hyprland 优先使用原生 Wayland，首次定位后再检测全屏状态。缺少 layer-shell 时保留控制面板并提示原因。
- GNOME Wayland 和 Plasma 6 在有 XWayland 时优先用它承载悬浮窗，仍由扩展或 KWin 提供全局坐标。可用 `GDK_BACKEND=wayland paopao-cursor` 指定原生窗口。原生 GNOME 在扩展发来坐标前不会显示悬浮层。KWin 脚本启动失败时会有限次重试。
- X11 会话直接采样 X11，不启动桌面扩展桥接。程序保留用户显式设置的 `GDK_BACKEND`。面板显示 XWayland 时，原生 Wayland 窗口内的跟随可能受限。

#### Arch Linux 与 Hyprland

在 Hyprland 会话的终端内运行。用本地打包命令生成的安装包可直接安装，以下命令从项目根目录执行。

```bash
sudo pacman -U dist/paopao-cursor-1.0.9-1-x86_64.pkg.tar.zst
paopao-cursor
```

也支持在 Arch Linux 上从源码构建。安装依赖 `base-devel rust webkit2gtk-4.1 gtk3 gtk-layer-shell libayatana-appindicator nodejs npm` 后，依次运行 `(cd src-tauri && cargo build --release --locked)` 和 `npm run package:arch`。便携包运行同样依赖 GTK3、WebKitGTK 4.1、`gtk-layer-shell` 和 `libayatana-appindicator`。

- **运行机制**：通过 [Hyprland IPC](https://wiki.hypr.land/ipc/) 获取光标位置及当前工作区的全屏状态；悬浮层基于 GTK3 layer-shell 实现（命名空间为 `paopao-cursor`），无需配置窗口规则，也无需 `root` 或 `input` 组权限。
- **连接排查**：若控制面板未连接，请确认当前终端已继承 `HYPRLAND_INSTANCE_SIGNATURE`、`WAYLAND_DISPLAY` 和 `XDG_RUNTIME_DIR` 环境变量。若环境中设置过 `GDK_BACKEND=x11`，请改用 `GDK_BACKEND=wayland paopao-cursor` 启动。
- **全局交互（可选）**：如需启用全局按键与滚轮交互，使用 Hyprland Lua 配置时将下方一行加入 `hyprland.lua`（便携包请将路径替换为解压目录下 `linux-bridge/hyprland/paopao.lua` 的绝对路径）。该脚本会透传鼠标按键与滚轮事件，并绑定 `Alt+Shift+D` 用于暂停或恢复；若快捷键冲突，删除脚本末行即可。

```lua
dofile("/usr/share/paopao-cursor/linux-bridge/hyprland/paopao.lua")
```

使用 hyprland.conf 时，改用 `source = /usr/share/paopao-cursor/linux-bridge/hyprland/paopao.conf`。两种配置只需加载一种。Hyprland 的暂停键由合成器配置管理，修改绑定后重新加载配置。桌面选点会透传点击，请选择桌面空白位置。

#### GNOME、KDE 和其他平台

* **GNOME Shell 45–51**：在桌面端控制面板点击「安装 GNOME 扩展」，或手动复制 `linux-bridge/gnome-extension/` 至 `~/.local/share/gnome-shell/extensions/paopao-cursor@local` 后执行 `gnome-extensions enable paopao-cursor@local`（Wayland 首次安装后注销重登生效）。
* **KDE Plasma 6** 启动时自动载入位置脚本。X11 和 XWayland 能提供的鼠标按键会合并进位置数据。在原生 Wayland 窗口上需要额外启用 [KWin 按键插件](linux-bridge/kwin/buttons/README.md) 才能完整响应按键。
* **GNOME** 仅在点击安装按钮后写入扩展，不改动全局扩展开关。纯 Wayland 会话需要加载随程序提供的新版扩展，才能让悬浮窗置顶并跟随全局鼠标。已有 XWayland 的会话可用 `GDK_BACKEND=wayland` 显式选择原生 Wayland。升级后需重新安装扩展并注销重登。滚轮监听取决于桌面是否向扩展或 KWin 脚本开放事件，可用时也会通过 XInput2 补充。
* **macOS** 若滚轮或 Option+Shift+D 无响应，请检查系统的输入监控权限。macOS 和 KDE Wayland 上自定义标记保留原生指针。

### 6. 回归测试
```bash
npm test
cd src-tauri
cargo test --locked
# Linux 完整测试需要 dbus-daemon、Xvfb、xauth
env -u WAYLAND_DISPLAY xvfb-run -a cargo test --locked -- --include-ignored
```




---

## 致谢与声明

* 桌面光标伴侣交互创意来源致敬 Bitan Paul（[@bitan_builds](https://x.com/bitan_builds)）的 *Cat Cursor* 概念，以及社区各开源原生实现带来的性能优化思路。
* 年泡泡与黍泡泡造型及参考实现来源：[leaf0329/longpaopao-cursor](https://github.com/leaf0329/longpaopao-cursor)（`git@github.com:leaf0329/longpaopao-cursor.git`）。
* 本项目为纯个人兴趣制作的**非商业同人开源小工具**，形象原型灵感源自《明日方舟》与《明日方舟：终末地》岁家龙泡泡（夕泡泡、黍泡泡、年泡泡、祀泡泡、令泡泡、那么长龙泡泡、望泡泡）相关设定，相关角色版权归原版权方所有；代码部分采用 MIT License 开源。
