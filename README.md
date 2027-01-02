# 龙泡泡指针 · Paopao Cursor

> **Windows x64** 从 [v2.0.0 全平台发布页](https://github.com/0dusk0/paopao-cursor/releases/tag/v2.0.0) 下载exe或安装包。

夕、黍、年、祀、令、那么长龙泡泡和望，七只龙泡泡可以单独行动，也能结队跟随鼠标。原生支持 Linux（Hyprland、GNOME Wayland、KDE Plasma 6、X11），可在浏览器中预览。

## 声明

> [!IMPORTANT]
> 本项目**完全免费且开源**，作者从未在任何平台以任何形式售卖本软件或收取下载费用。
> - **唯一官方发布地址**：https://github.com/0dusk0/paopao-cursor
> - 如果你在**闲鱼、淘宝、小红书**或其他渠道通过付费购买、付费进群、付费网盘等方式获取了本软件，**请立即申请退款并举报卖家！**

## 开源协议

本项目采用**代码与美术资产分离授权**：
- **源代码**：采用 [GNU General Public License v3.0 (GPL-3.0)](LICENSE) 开源，任何基于本代码的修改与再分发必须同样遵循 GPL-3.0 并公开完整源码。
- **美术与动画资产**：角色造型、贴图、图标、动画数据、UI 素材及音视频受 [ASSETS_LICENSE.md](ASSETS_LICENSE.md) 保护——**仅限个人非商业使用**。


---

### 七角色动作预览

| 夕泡泡 · Dusk | 祀泡泡 · Si |
| :---: | :---: |
| ![夕泡泡动态](docs/grid_dusk.gif) | ![祀泡泡动态](docs/grid_si.gif) |

| 黍泡泡 · Shu | 年泡泡 · Nian |
| :---: | :---: |
| ![黍泡泡动态](docs/grid_shu.gif) | ![年泡泡动态](docs/grid_nian.gif) |

| 令泡泡 · Ling（v1.0.8 起） | 那么长龙泡泡 · Longnian |
| :---: | :---: |
| ![令泡泡动态](docs/grid_ling.gif) | ![那么长龙泡泡动态](docs/grid_longnian.gif) |

| 望泡泡 · Wang | Phase 4 新特性动态演示 |
| :---: | :---: |
| ![望泡泡动态](docs/grid_wang.gif) | ![冲刺足迹、偶遇、趴窗口栏与挤团睡觉](docs/showcase_p4.gif) |

[下载 v2.0.0 七角色 GIF 合集](https://github.com/0dusk0/paopao-cursor/releases/download/v2.0.0/PaopaoCursor-2.0.0-gifs.zip)

<details>
<summary>展开查看七角色 12 宫格全角度高清静态图</summary>

* **夕泡泡（Dusk）**：![](docs/preview_dusk.png)
* **祀泡泡（Si）**：![](docs/preview_si.png)
* **黍泡泡（Shu）**：![](docs/preview_shu.png)
* **年泡泡（Nian）**：![](docs/preview_nian.png)
* **令泡泡（Ling）**：![](docs/preview_ling.png)
* **那么长龙泡泡（Longnian）**：![](docs/preview_longnian.png)
* **望泡泡（Wang）**：![](docs/preview_wang.png)

</details>

---

## 核心技术特性

* **真 3D 透视解析 SDF 双后端渲染（WebGL GPU + CPU 回退）**
  * 共享同一几何与透视帧求解器（[paopao_frame.js](web/engine/paopao_frame.js)），采用 50–65mm 手办级柔和真透视相机（`camDist = 5.8`），具备自然近大远小、透视等宽像素描边与真实 Fresnel 边缘光；
  * [paopao_rig_gl.js](web/engine/paopao_rig_gl.js) 按角色编译特化 Shader（`PAOPAO_FIXED`）并支持 `KHR_parallel_shader_compile` 异步懒编译、局部视口直出与静止/睡眠态自适应降帧（`24 / 15 FPS`）；[paopao_rig_cpu.js](web/engine/paopao_rig_cpu.js) 提供纯 JS 无依赖回退与离线渲染能力；
  * [paopao_rig.js](web/engine/paopao_rig.js) 采用亚像素解析对齐，将小数位移直接注入 SDF 相机中心，慢速滑行零 1px 阶梯抖动、零双线性描边闪烁。
* **丝滑物理动画、多宠组队与挂饰系统**
  * **五次 Hermite 惯性化过渡**（[paopao_pose.js](web/engine/paopao_pose.js)）：带速度指数滤波与防过冲限幅，17 套动作无缝衔接；
  * **二阶临界阻尼转向 + 游龙脊椎弯曲 + 光标视线追踪**（[paopao_controller.js](web/engine/paopao_controller.js)）：转向柔顺不突兀，冲刺加速前倾、转弯自然侧倾，`longnian` 具备游龙过弯 S 形弯曲与胶囊体碰撞；
  * **多泡泡组队与岁家彩蛋**（[paopao_team.js](web/engine/paopao_team.js)）：支持最多 7 只同屏 2.5D 纵深排序、波浪式全队演示与独立角色音效；支持「兄妹互动」同屏偶遇小剧场（年+夕、黍+犯困队友、祀+兄姐、令/望独处小憩）及自由散步挤团睡觉；
  * **二阶弹簧钟摆挂饰与连续动量滚轮**：符牌/酒葫芦/珠串具备 2-DOF 摆角与轴向翻飞扭转，子步积分保证 30 / 60 / 120Hz 一致稳定；快速滚轮或触控板惯性滚动相位连续平滑。
* **多活动模式、主题足迹与创作分享**
  * **四种活动模式**：跟随鼠标（36–340px 可调距离）、自由散步（避让鼠标自主巡游打盹）、原地停驻（四角停靠与桌面任意选点）、**趴窗口栏**（先沿活动窗口侧边逐步攀爬，翻上顶栏后巡游、互动或打盹，侧边空间不足时直接跳上顶栏，无可用窗口平滑回退散步）；
  * **冲刺主题足迹与深夜作息感知**（[ambient_fx.js](web/engine/ambient_fx.js)）：程序化绘制七角色主题足迹（夕青绿泼墨、黍嫩绿小芽、年/长年朱红火星、祀五瓣浅蓝小花、令清酒涟漪、望黑白棋子），支持「跟随角色」或手动切换样式；本地时间 `23:30–05:30` 自动缩短入睡等待并柔和打盹；
  * **完整 Dashboard 控制面板**：实时 3D 互动舞台、七角色卡片、6 个快捷演示卡、17 动作逐帧预览器（8 方向转盘 + 变速 + **一键导出 `240×240` 透明 GIF 表情包**）、自由染色与 **`Base64URL` 配色分享码**（支持 `#p=<code>` 链接直达预览）、12 宫格导出、自定义快捷键录制与 WebAudio 音效；
  * **跨平台原生桌面透明悬浮（Tauri v2）**：Windows 异步 Raw Input、截图隐身开关与全屏游戏白名单；Linux 原生 Hyprland layer-shell / GNOME Wayland D-Bus / KDE Plasma 6 KWin / X11 多屏热插拔、单实例唤醒与 XDG 开机自启；macOS CoreGraphics 多屏逻辑坐标对齐。

---

## Releases 下载与安装

前往 [GitHub Releases](https://github.com/0dusk0/paopao-cursor/releases) 直接下载对应平台开箱即用的便携包或安装包：

| 平台 | 发行文件 | 说明 |
| :--- | :--- | :--- |
| **Windows x64** | `PaopaoCursor-windows-x64.exe` | 便携版直接运行，也可选择安装版 EXE 或 MSI |
| **Linux (x64 单文件)** | `PaopaoCursor-linux-x64.AppImage` | 赋予可执行权限（`chmod +x`）后直接运行 |
| **Linux (Ubuntu / Debian)** | `PaopaoCursor-linux-x64.deb` | `sudo apt install ./PaopaoCursor-linux-x64.deb` |
| **Linux** | `PaopaoCursor-linux-x64-portable.tar.gz` | 解压后运行 `./PaopaoCursor`（内含 Hyprland、GNOME 和 KDE 桥接脚本） |
| **macOS (Apple Silicon / Intel)** | `PaopaoCursor-macos-aarch64.dmg` / `x64.dmg` | 挂载后拖入 Applications；因未购买 Apple 公证证书，首次打开若提示“已损坏”，请见下方终端命令 |

> [!TIP]
> **macOS 首次打开提示“已损坏，无法打开”怎么办？**
> 本项目未购买付费 Apple 开发者公证证书，浏览器下载后会被 macOS Gatekeeper 加上隔离标记并拦截。将 `Paopao Cursor.app` 拖入「应用程序」后，在终端执行一次以下命令即可正常打开：
> ```bash
> xattr -cr "/Applications/Paopao Cursor.app"
> ```



---
首次运行请一次加载龙泡泡进行着色器预渲染有卡顿为正常现象
### Windows 开机自启动

打开「设置 → 声音与系统 → 开机自启动」，默认关闭，启用后只为当前用户登记登录启动项，无需管理员权限。

请把便携版放在固定位置，移动后需要重启以更新路径，卸载或删除前请先关闭自启动。若 Windows 在任务管理器的「启动应用」中禁用了该项目，请在那里恢复启用。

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

### 4. 离线导出动态 GIF 与静态预览图

```bash
npm run preview-gif
npm run preview-sheet
```

输出产物位于 `docs/grid_{dusk,shu,nian,si,ling,longnian,wang}.gif`、`docs/preview_{dusk,shu,nian,si,ling,longnian,wang}.png` 以及 `src-tauri/icons/`。

### 5. Linux 桌面桥接

#### Linux 启动与显示后端

启动时，控制面板会先渲染控件，再逐帧生成预览；悬浮层在接收到首个指针坐标后开始绘制，且在自定义指针完成首次绘制前保留系统光标。Wayland 会话中，托盘服务检测将异步执行，Linux 登录自启动通过用户配置目录下的 `autostart/paopao-cursor.desktop` 实现。

- **Hyprland**：优先使用原生 Wayland，完成首次定位后再检测全屏状态。
- **GNOME Wayland 与 Plasma 6**：存在 XWayland 时优先用其承载悬浮窗，全局坐标仍由扩展或 KWin 提供；如需原生窗口，可通过 `GDK_BACKEND=wayland paopao-cursor` 显式指定。原生 GNOME 在扩展上报坐标前不会显示悬浮层；KWin 脚本启动失败时会自动重试。
- **X11 会话**：直接采样 X11 事件，程序会保留用户显式设置的 `GDK_BACKEND`。当面板显示为 XWayland 时，窗口内的跟随效果可能会不如原生 Wayland 。

#### Arch Linux 与 Hyprland

请在 Hyprland 会话的终端中从项目根目录执行以下命令运行，即可安装并启动本地打包生成的安装包：

```bash
sudo pacman -U dist/paopao-cursor-2.0.0-1-x86_64.pkg.tar.zst
paopao-cursor
```

Arch Linux 同样支持源码构建。安装依赖 `base-devel rust webkit2gtk-4.1 gtk3 gtk-layer-shell libayatana-appindicator nodejs npm` 后，依次执行 `(cd src-tauri && cargo build --release --locked)` 与 `npm run package:arch`。便携包运行时同样依赖 GTK3、WebKitGTK 4.1、`gtk-layer-shell` 与 `libayatana-appindicator`。

- **运行机制**：使用 [Hyprland IPC](https://wiki.hypr.land/ipc/) 获取光标位置及当前工作区的全屏状态；用GTK3 layer-shell 实现悬浮（命名空间为 `paopao-cursor`），无需配置窗口规则，也无需 `root` 或 `input` 组权限。
- **连接排查**：若控制面板未能连接，请确认当前终端已继承 `HYPRLAND_INSTANCE_SIGNATURE`、`WAYLAND_DISPLAY` 和 `XDG_RUNTIME_DIR` 环境变量。若环境中设置过 `GDK_BACKEND=x11`，请改用 `GDK_BACKEND=wayland paopao-cursor` 启动。
- **全局交互（可选）**：如需启用全局按键与滚轮交互，使用 Lua 配置时在 `hyprland.lua` 中加入以下内容（便携包请替换为解压目录下 `linux-bridge/hyprland/paopao.lua` 的绝对路径）。该脚本会透传鼠标按键与滚轮事件，并绑定 `Alt+Shift+D` 用于暂停或恢复；若快捷键冲突，删除脚本末行即可。

  ```lua
  dofile("/usr/share/paopao-cursor/linux-bridge/hyprland/paopao.lua")
  ```

  使用 `hyprland.conf` 时，改用 `source = /usr/share/paopao-cursor/linux-bridge/hyprland/paopao.conf`（两种配置只需加载其一）。Hyprland 的暂停键由合成器配置管理，修改绑定后需重新加载配置。桌面选点操作会透传点击，请选择桌面空白处。

#### GNOME、KDE 与其他平台

- **GNOME Shell 45–51**：在桌面端控制面板点击「安装 GNOME 扩展」，或手动将 `linux-bridge/gnome-extension/` 复制至 `~/.local/share/gnome-shell/extensions/paopao-cursor@local` 后执行 `gnome-extensions enable paopao-cursor@local`（检测到旧版时点击「更新扩展」）。程序仅在点击安装按钮后写入扩展，不会改动全局扩展开关；**首次安装、更新或软件升级后，均需重新安装扩展并注销重登生效**。纯 Wayland 会话需加载随程序提供的新版扩展，才能使悬浮窗置顶并跟随全局鼠标；已有 XWayland 的会话可通过 `GDK_BACKEND=wayland` 显式启用原生 Wayland。
- **KDE Plasma 6**：启动时自动载入位置脚本。X11 与 XWayland 提供的鼠标按键事件会合并至位置数据中；在原生 Wayland 窗口上，需额外启用 [KWin 按键插件](linux-bridge/kwin/buttons/README.md) 才能完整响应按键。
- **滚轮监听**：取决于桌面环境是否向扩展或 KWin 脚本开放事件；在支持的环境中，也会通过 XInput2 进行补充。
- **macOS**：若滚轮或 `Option+Shift+D` 无响应，请检查系统的「输入监控」权限。macOS 与 KDE Wayland 环境下，自定义标记会保留原生指针。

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
* 本项目为纯个人兴趣制作的**非商业同人开源小工具**，形象原型灵感源自《明日方舟》与《明日方舟：终末地》岁家龙泡泡（夕泡泡、黍泡泡、年泡泡、祀泡泡、令泡泡、那么长龙泡泡、望泡泡）相关设定，相关角色版权归原版权方所有；代码部分采用 [GPL-3.0](LICENSE) 开源，美术与动画资产受 [ASSETS_LICENSE.md](ASSETS_LICENSE.md) 约束。
