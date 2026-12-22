# Third-Party Notices

UniLaunch 的 macOS 四指手势桥接（`src-tauri/src/gesture/macos/bridge.c`）使用了
`MultitouchSupport.framework` 的兼容 `MTTouch` 结构布局与调用约定。相关布局与
实现思路参考了以下 MIT 许可的开源项目；此处保留其版权与许可声明：

## Vatsal057/Glide

- 项目：https://github.com/Vatsal057/Glide
- 参考文件：`Sources/Gestures/Components/GlideMultitouchBridge.c`、`GlideMultitouchBridge.h`、
  `Sources/App/Internal/SystemGestureManager.swift`
- 用途：`MTTouch` 兼容布局、`dlopen`/`dlsym` 符号解析、`MTDeviceCreateList` 与
  `MTDeviceCreateDefault` 的设备枚举方式、`MTRegisterContactFrameCallback` 调用约定；
  以及通过 `NXOpenEventStatus` / `IOConnectSetCFProperties` 即时更新系统手势开关、
  对 trackpad/Dock 偏好键做快照-接管-恢复的思路。

```text
MIT License

Copyright (c) 2026 Vatsal057

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Kyome22/OpenMultitouchSupport

- 项目：https://github.com/Kyome22/OpenMultitouchSupport
- 参考文件：`Framework/OpenMultitouchSupportXCF/OpenMTTouch.h`、`OpenMTTouch.m`、
  `OpenMTManager.m`
- 用途：`MTTouch` 状态枚举（`making = 3`、`touching = 4`）与 `MTDeviceStart/Stop/Release`
  的调用方式。

```text
MIT License

Copyright (c) 2019 TakutoNakamura

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
