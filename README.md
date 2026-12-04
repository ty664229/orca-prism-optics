# Prism for Orca

![Prism for Orca](images/injector-chat-dark.webp)

这是一套 [Orca](https://github.com/stablyai/orca) 美化工具，把
[Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)（作者 RMvdesi）的光学界面搬到了 Orca
里。属于非官方移植，Obsidian Prism 作者没有参与，也没有为它背书。

包含两部分，可以只用一个，也可以一起用：

| | **注入版**（推荐，接近完整复刻） | **主题插件**（Orca 官方插件接口） |
| --- | --- | --- |
| 原理 | 和 Prism 一样：用本机调试端口启动 Orca，往界面里注入 CSS 和 JS | `orca-plugin.json` 纯数据插件，只有颜色、壁纸、字体 |
| 效果 | 四套配色、环境光、毛玻璃、光谱边、发光指示、动效、像素伙伴、控制面板 | 四套配色、静态或视频壁纸、终端配色、Google Sans Code 字体 |
| 代价 | 非官方改法，需要从 `Prism-Orca.cmd` 或桌面快捷方式启动 Orca | 效果有限：Orca 不允许插件写 CSS |

---

## 注入版

### 效果

| 终端：Agent 运行时顶部光谱流光，伙伴蹦跳 | 浅色：Daylight Crystal |
| --- | --- |
| ![终端运行状态](images/injector-terminal-working.webp) | ![浅色配色](images/injector-light.webp) |

![状态栏 Prism 控制面板](images/injector-panel.webp)

- **悬浮烟熏水晶外壳（Floating Crystal Shell）**：四套配色（Obsidian Dark、Warm Charcoal、
  Daylight Crystal、Warm Alabaster）。去掉左右栏之间生硬的直线分割框和左侧项目栏不透明黑条，
  左右侧栏、顶栏与底栏融为一块无边框的黑曜石/浅水晶底盘，全宽极光从左到右连续铺开；中间的终端、
  聊天、编辑器以及设置页 / 任务等二级页面统一以 14px 圆角悬浮玻璃视口浮在底盘之上，顶部标签页变成圆角磨砂胶囊。
- **全窗口低开销环境光**：不用耗 GPU 的 CSS `filter: blur()` 和整栏 `backdrop-filter`，改为合成器层
  径向渐变 + 顶部细微扫光；若你之前装过带视频壁纸的 Orca 主题插件，Prism 启动时会自动暂停并隐藏
  旧插件壁纸，避免叠色卡顿。
- **鼠标流光折射边（Prism Rim Canvas）**：鼠标靠近或掠过悬浮视口、输入框、标签页、工作区卡片、
  按钮、弹窗和设置卡片时，边缘会实时折射出光谱高光与镜面反光；鼠标静止 0.7 秒后自动休眠（0% CPU）。
- **弹簧动效与滑轨（Spring Motion）**：
  - 切换标签页时，底部的青白光谱指示条按阻尼弹簧物理轨迹滑行过去，页面轻柔过渡；
  - 鼠标在左右侧栏上下扫过时，半透明高光胶囊平滑磁吸追踪；
  - 分段切换（如「名称 / 内容」「工作区 / 项目 / 全部」）带弹簧滑动；
  - 图标悬停微动、按钮按压回弹、点击光晕涟漪与声呐扩散环。
- **顺滑光晕光标（Smooth Caret）**：在终端和聊天输入框里打字或移动光标时，发光光标带淡淡彗尾平滑
  滑行，敲击键盘时底部极光同步闪过一道微光脉冲（全屏 TUI 重绘大跳时自动静默贴合，不乱飞）。
- **终端实时流式响应与不挡字伙伴**：直接监听 Orca 的终端 PTY 输出流——你在 SSH 终端里跑
  Claude Code / Antigravity / Codex 等 CLI 输出内容时，悬浮视口顶部亮起流动的光谱光带，并出现
  发光的「输出中 / Streaming」胶囊；像素伙伴蹲在悬浮终端视口的右上边沿（和聊天输入框一样，不再
  遮挡终端底部的 CLI 状态栏），输出时蹦跳撒像素火花，点一下还会跳起来撒花。
- **终端融合同步 & 全屏 TUI 自动融透**：通过 Orca 自己的设置接口写入四套 Prism 终端配色并将终端背景不透明度同步到
  `0.18`（轻透烟熏玻璃），同时对终端视口启用 GPU 原生光学混合（深色 `lighten` / 浅色 `darken`）——即便是 Grok Build、
  Vim、btop、lazygit 这类全屏涂黑底的 TUI，也能直接融透出 Prism 极光而无需修改远程配置；
  关闭或执行 `remove` 时自动恢复你原来的终端主题与不透明度。
- **控制面板**：点状态栏左下角的「Prism」，可切换「黑曜石 / 暖调」、调光强，并单独开关环境光、
  流光折射边、顺滑光标、弹簧动效、点击涟漪、像素伙伴和终端同步。

### 使用方法（Windows）

1. 把整个 `orca-prism-optics` 文件夹放到任意位置，比如 `C:\Users\你\Downloads\orca-prism-optics`。
2. 双击 **`Prism-Orca.cmd`**。
   - 如果 Orca 没在运行，它会带着 Prism 启动 Orca。
   - 如果 Orca 已经在运行，会问你要不要重启 Orca（需要重启才能打开调试端口）。按 `Y` 即可。
3. 想每天都用，在命令行里执行一次：

   ```bat
   Prism-Orca.cmd shortcut
   ```

   桌面上会多一个「Orca Prism」快捷方式，以后用它启动 Orca 就行。

不需要安装 Node.js：脚本借用 Orca 自带的运行时（`ELECTRON_RUN_AS_NODE=1 Orca.exe`）来运行。
macOS 和 Linux 用 `./prism-orca.sh`，用法相同。

### 其他命令

```bat
Prism-Orca.cmd status     :: 看端口、后台守护进程和注入状态
Prism-Orca.cmd remove     :: 移除 Prism，恢复原来的终端配色（Orca 不用重启）
Prism-Orca.cmd stop       :: 只停止后台守护进程
Prism-Orca.cmd inject     :: 对已开启端口的 Orca 立即注入一次
```

找不到 Orca 时，把环境变量 `PRISM_ORCA_EXE` 设为 `Orca.exe` 的完整路径；端口冲突时用 `--port 9444` 换一个。
运行日志在 `injector\.state\prism-orca.log`。

### 工作原理和注意事项

- `Prism-Orca.cmd` 用 `--remote-debugging-port=9333` 启动 Orca。这个端口只监听本机 `127.0.0.1`。
  后台守护进程会连上它，把 `injector/payload/` 里的 CSS 和 JS 注入 Orca 窗口；Orca 刷新或打开新窗口时
  会自动重新注入，Orca 退出后守护进程也会退出。
- Orca 的安装文件一个都不改。不经过 `Prism-Orca.cmd`、正常启动 Orca，就是原版界面
  （只有终端配色会保留，执行一次 `remove` 就能恢复）。
- 调试端口开着时，本机其他程序也能连上并控制 Orca。只在自己信任的电脑上使用。
- Orca 自动更新后的那一次重启不会带上端口参数，这一次 Prism 不会生效；再用快捷方式重启一次 Orca 就好。
- 这套样式是按 Orca 1.4.288 的界面结构写的。Orca 大改界面后，部分细节可能需要适配，配色和环境光通常不受影响。

### 修改样式

- 视觉层：[`injector/payload/prism.css`](injector/payload/prism.css)，按「配色 → 环境光 → 玻璃表面 → 光学细节 → 动效」分段。
- 弹簧动效：[`injector/payload/motion.js`](injector/payload/motion.js)，标签/侧栏/分段弹簧滑轨、图标微动、点击涟漪与声呐环。
- 光学引擎：[`injector/payload/optics.js`](injector/payload/optics.js)，鼠标流光折射边画布、终端/聊天顺滑光晕光标与 PTY 实时流式感知。
- 运行时：[`injector/payload/runtime.js`](injector/payload/runtime.js)，像素伙伴、控制面板、旧壁纸暂停与终端融合同步。
- 开发时执行 `prism-orca watch --dev --foreground`，保存文件后会实时重新注入。

---

## 主题插件（官方插件接口）

![Prism Optics](images/cover.png)

只想用 Orca 官方插件接口的话，这个文件夹本身也是一个纯数据插件（`execution: "data"`），装的时候不用授权：

```bash
orca plugin install /path/to/orca-prism-optics
```

需要 Orca 1.4.254 或更高版本。包含 8 套 app 主题（4 种配色，各分静态壁纸版和 `(Live)` 视频壁纸版）、
4 套终端配色、代码高亮 `tokenColors` 和 Google Sans Code 字体。

启用方法：

1. **设置 → 外观 → 界面**：深色、浅色主题选 `Prism · …`。
2. **设置 → 外观 → 终端**：选同名终端配色，字体家族选 `Google Sans Code`。
3. 同一组里展开主题预览下方的 **「高级」**，在 **「窗户」** 里把 **「背景不透明度」** 设为 **0.6**，壁纸才会透到终端后面。

注入版和主题插件可以同时装：注入版的配色优先级更高，会覆盖插件主题的颜色。

### 重新生成主题和壁纸

```bash
pip install numpy pillow imageio-ffmpeg
python3 tools/build_themes.py        # 生成主题 JSON，并检查 Orca 的对比度规则
python3 tools/render_wallpapers.py   # 渲染 WebP 和 MP4 壁纸
BRAND_FONT=/path/GoogleSansCode.ttf python3 tools/render_brand.py   # 生成图标和封面
```

---

## 许可

GPL-3.0-only，和 Obsidian Prism 保持一致，详见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)（里面有署名和修改说明）。
Google Sans Code 字体用的是 SIL OFL 1.1，见 [fonts/OFL-GoogleSansCode.txt](fonts/OFL-GoogleSansCode.txt)。
