# KDE Wayland 鼠标按键

此插件只向运行中的 Paopao Cursor 发送左、中、右键的状态变化。位置由随应用加载的 KWin 脚本提供。插件默认关闭，应用不会自动安装。X11 用户通常无需安装。

使用与当前 KWin 版本匹配的开发包。Ubuntu 上需要 CMake、C++ 编译器、extra-cmake-modules、kwin-dev 和 Qt 6 开发文件。在项目根目录执行以下命令。

```sh
cmake -S linux-bridge/kwin/buttons -B /tmp/paopao-buttons-build -DCMAKE_INSTALL_PREFIX=/usr
cmake --build /tmp/paopao-buttons-build
sudo cmake --install /tmp/paopao-buttons-build
```

在系统设置的桌面特效中启用 **Paopao Cursor Buttons**。若未显示，请注销后重新登录。KWin 升级后需要用新版本的开发包重新编译。卸载前先禁用特效，并根据构建目录的 `install_manifest.txt` 确认安装的插件路径。

验证时在原生 Wayland 应用上依次测试左键点击、拖动、释放、中键及右键。关闭特效后重启 Paopao Cursor 即可回到 XWayland 提供的按键状态。
