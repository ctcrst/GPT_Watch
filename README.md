# 时计实验室 · GPT_Watch

一个交互式 3D 制表学习网站，以 ETA 2824-2 瑞士自动机械机芯为核心，围绕一枚 MÉRIDIEN 自动腕表，拆解机芯结构、追踪动力传递，并通过课程模式学习机械表的运行原理。

> **全部由 GPT-6.3 Astra 生成。**

## ▶ 在线试玩

👉 **[直接打开，在浏览器里玩：https://ctcrst.github.io/GPT_Watch/watch.html](https://ctcrst.github.io/GPT_Watch/watch.html)**

无需下载、无需安装，点开即用（由 GitHub Pages 托管）。

![时计实验室主界面：自由观察模式下的 MÉRIDIEN 自动腕表与 ETA 2824-2 机芯面板](screenshots/horology-lab.png)

## 特性

- **自由观察** — 360° 自由旋转、缩放查看整表，支持实物 / 教学两种显示模式
- **分步拆解** — 61 个可浏览零件，逐步拆解机芯结构
- **动力追踪** — 跟踪从摆轮游丝到指针的动力传递路径
- **学习课程** — 配套课程内容，系统学习自动机械表的原理
- **多视角** — 整表、透视、机芯、内部、爆炸五种视图
- **运行模拟** — 可调速的走时模拟、时间轴、模拟佩戴与动力储备显示

当前示例机芯参数：ETA 2824-2 · 4 Hz 摆频 · 25 宝石轴承 · 典型动力储备 42 小时。

## 本地运行

`watch.html` 是自包含的单文件（内嵌 Three.js，无需构建或安装依赖）：

```bash
# 直接用浏览器打开
open watch.html
```

也可以通过任意静态服务器托管，例如：

```bash
python3 -m http.server 8000
# 打开 http://localhost:8000/watch.html
```

## 文件结构

```text
.
├── watch.html                 # 完整应用（单文件）
├── README.md
├── LICENSE                    # MIT
└── screenshots/
    └── horology-lab.png       # 主界面截图
```

## 许可

本项目采用 [MIT License](LICENSE) 发布：可自由用于任何场景（包括商业用途），包括复制、修改、分发与再授权，唯一要求是保留原作者署名与许可声明。
