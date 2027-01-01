# 龙泡泡指针 · Paopao Cursor for Windows

[**下载 Windows x64 便携版**](https://github.com/0dusk0/paopao-cursor/releases/tag/windows-v1.0.8) · 需要 Microsoft Edge WebView2 Runtime · [运行与设置](#运行与设置) · [从源码编译](#从源码编译)

## 五角色动作预览

| 夕泡泡 · Dusk（默认） | 祀泡泡 · Si |
| :---: | :---: |
| ![夕泡泡动态九宫格](docs/grid_dusk.gif) | ![祀泡泡动态九宫格](docs/grid_si.gif) |

| 黍泡泡 · Shu | 年泡泡 · Nian |
| :---: | :---: |
| ![黍泡泡动态九宫格](docs/grid_shu.gif) | ![年泡泡动态九宫格](docs/grid_nian.gif) |

| 令泡泡 · Ling |
| :---: |
| ![令泡泡动态九宫格](docs/grid_ling.gif) |

[下载五角色 GIF 合集](https://github.com/0dusk0/paopao-cursor/releases/download/v1.0.8/PaopaoCursor-1.0.8-gifs.zip)

<details>
<summary>展开查看五只龙泡泡的高清多角度预览（每只 12 格）</summary>

| 夕泡泡 · Dusk | 祀泡泡 · Si |
| :---: | :---: |
| [![夕泡泡多角度预览](docs/preview_dusk.png)](docs/preview_dusk.png) | [![祀泡泡多角度预览](docs/preview_si.png)](docs/preview_si.png) |
| **黍泡泡 · Shu** | **年泡泡 · Nian** |
| [![黍泡泡多角度预览](docs/preview_shu.png)](docs/preview_shu.png) | [![年泡泡多角度预览](docs/preview_nian.png)](docs/preview_nian.png) |
| **令泡泡 · Ling** | |
| [![令泡泡多角度预览](docs/preview_ling.png)](docs/preview_ling.png) | |

</details>

## 运行与设置

如果已有本分支的便携版，双击 `PaopaoCursor-windows-x64.exe` 即可运行。如果下载的是源码，请先[编译 Windows 版](#从源码编译)。

![Windows 控制面板](docs/windows-dashboard.png)

### GPU 加速与帧率

在控制面板左下角查看「运行状态」。例如，「桌面 GPU · 60 FPS」表示桌面泡泡正在使用 GPU，每秒实际绘制约 60 帧。偏好设置中的 30、60、120 FPS 是帧率上限。

| 功能 | Windows 版的处理方式 |
| --- | --- |
| 启动与渲染 | 优先通过 ANGLE 的 Vulkan 后端运行 WebGL，减少部分设备因编译着色器而长时间黑屏的问题。面板先显示，角色缩略图逐帧加载。 |
| 空闲与暂停 | 鼠标静止时降低采样频率。暂停或触发全屏自动隐藏时，程序隐藏悬浮窗并停止绘制。 |
| 多屏与缩放 | 接入或移除显示器、更改分辨率或缩放比例后，程序会重新检查桌面范围并更新鼠标坐标。 |
| 系统截图 | 使用 `Win + Shift + S` 时，悬浮窗会暂时隐藏，方便选择要截取的窗口。 |

<details>
<summary>显示「桌面 CPU」或动画卡顿怎么办？</summary>

无法识别支持 Vulkan 的硬件渲染器时，程序会切换到 CPU 渲染，并降低实时动画的内部渲染分辨率。导出图片仍保留原分辨率。

如果刚更新过显卡驱动，请从托盘菜单退出程序后重新启动。若仍显示「桌面 CPU」，可以先减少队伍数量。运行中如果 WebGL 上下文暂时丢失，程序会在收到恢复通知后重新启用 GPU。

</details>

## 从源码编译

- **构建可执行文件**需要 Rust stable MSVC 工具链、Visual Studio Build Tools 的「使用 C++ 的桌面开发」工作负载和 Windows SDK。
- **运行前端测试或打包安装程序**还需要 Node.js 18+ 和 npm。

在 `windows` 分支的项目根目录打开 PowerShell，构建并运行桌面版。

```powershell
cargo build --release --locked --manifest-path src-tauri/Cargo.toml
.\src-tauri\target\release\paopao-cursor.exe
```

如需运行前端回归测试或生成安装包，可分别执行以下命令。安装包输出到 `src-tauri\target\release\bundle\`。

```powershell
npm test
npm run tauri:build
```

## 致谢与许可

桌面交互灵感来自 Bitan Paul（[@bitan_builds](https://x.com/bitan_builds)）的 *Cat Cursor*。年泡泡与黍泡泡的造型及实现参考了 [leaf0329/longpaopao-cursor](https://github.com/leaf0329/longpaopao-cursor)。

本项目是非商业同人作品，角色灵感来自《明日方舟》与《明日方舟：终末地》，相关角色版权归原版权方所有。代码采用 [MIT 许可证](LICENSE)。
