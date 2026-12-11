# CineBoard

CineBoard 是一个面向 Windows 的本地桌面「拉片 + 分镜」工作台。目标是复刻「镜织 Shotloom」的核心工作流，但采用完全不同的技术栈与 clean-room 实现。

> 本项目与 Shotloom / 镜织 无关联，不使用其名称、Logo、贴纸、音效或其它资产。

## 当前版本：0.5.0

0.5.0 把「拉片 → 标注 → 分镜墙 → 导出」串成完整工作流：

- Windows 桌面应用（Electron + React + TypeScript），NSIS 安装包
- **零素材上手**：主页「载入示例」自动生成 30 秒六镜头示例，完成切镜、代表帧和示例标注，不需要准备影片
- **分镜墙**：无限画布、镜头卡片拖拽、场景组（拖动组会带走组内卡片）、卡片连线、便签批注、滚轮缩放/空白拖动平移、双击卡片回到拉片台
- 新建项目：选择影片后自动探测元数据、生成缩略图、胶片条与波形；默认保存到「文档 / CineBoard」，也可以「新建到…」指定任意文件夹
- 不支持的容器/编码（包括 AC3/DTS/PCM 音轨）自动生成 720p H.264 代理
- 自动切镜：FFmpeg 场景检测；手动分割（`S`）、相邻合并（`M`）、时间线拖动切点、撤销/重做（`Ctrl+Z` / `Ctrl+Shift+Z`）
- 帧号时间基：镜头边界以帧号存储，帧率保存为有理数，时间码统一为 `HH:MM:SS:FF`
- 拉片字段：景别、运镜、台词/字幕、标签、笔记；镜头列表支持关键词搜索
- 代表帧：把播放头当前帧截取为镜头代表帧，镜头列表与分镜 PDF 统一使用
- 工程 v2：旧工程自动迁移；工程内素材使用相对路径，工程目录可整体复制/移动；原片丢失时可重新定位
- 导出：镜头表 CSV（含景别/运镜/台词/标签/笔记，Excel 可直接打开）+ 分镜 PDF（每页 6 格）
- 内置帮助面板：5 步工作流与快捷键
- 自动保存：笔记防抖保存，返回主页/失焦/`Ctrl+S` 立即落盘；保存采用原子写入
- 最近项目、自动更新（安装包附带 SHA-256 完整性校验）
- 首次导入长片可能需要几分钟生成代理，应用会显示进度遮罩

尚未实现：时间线/Animatic、PPTX/XLSX、FCP7 XML/FCPXML、本地视觉模型。

> 当前版本未做代码签名，Windows 首次安装可能提示“未知发布者”。选择“更多信息 → 仍要运行”即可。

## 怎么测试（5 分钟）

1. 启动后，在主页点「载入示例」。约 10 秒后会得到 6 个镜头、代表帧和示例标注，不需要准备影片。
2. 空格播放；`←`/`→` 逐帧；`J`/`K`/`L` 跳镜头。
3. 把播放头停在某个镜头内部，按 `S` 分割；选中镜头按 `M` 合并；在时间线上拖动切点；`Ctrl+Z` 撤销。
4. 在右侧填景别、运镜、台词、标签和笔记；把播放头移到想要的画面，点「用当前帧作代表帧」。
5. 点右上角「分镜墙」：拖动卡片、滚轮缩放、拖动空白平移；点「新建场景组」「批注」「连线」，再双击卡片回到拉片台对应镜头。
6. 点「导出」，在弹窗里打开导出文件夹，检查 `shotlist.csv` 与 `storyboard.pdf`。
7. 回主页把工程目录复制到别处，再「打开项目」选择新目录，确认切点、笔记、代表帧和分镜墙布局都还在。

## 工程格式（v3）

- `project.json` 使用 `schemaVersion: 3`；旧版（v1 秒制、v2 无分镜墙）打开时自动迁移，迁移结果在下一次保存时写回。
- 镜头以帧号存储：`startFrame` / `endFrame`（`endFrame` 为开区间），代表帧为 `representativeFrame`。
- 代表帧图片保存在工程目录的 `shots/` 下；镜头列表、分镜 PDF 优先使用它。
- 帧率保存为有理数 `fpsNum` / `fpsDen`，避免长片累计漂移；界面时间码为 `HH:MM:SS:FF`（非丢帧）。
- `board` 保存分镜墙：卡片坐标、场景组、连线、批注、缩放与平移。
- 工程目录内的素材路径保存为相对路径；目录外的原片保留绝对路径。
- 保存采用原子写入：先写 `project.json.tmp`，再 rename 覆盖。

## 导出

在拉片台点击「导出」，会在 `<工程目录>/exports/<时间戳>/` 生成：

- `shotlist.csv`：镜号、开始/结束帧、时间码、时长、代表帧、景别、运镜、台词/字幕、标签、笔记；带 UTF-8 BOM，Excel 可直接打开。
- `storyboard.pdf`：A4 分镜表，每页 6 格，包含代表帧、时间码、景别/运镜、台词、标签与笔记；未设代表帧的镜头显示占位。

导出完成后可用「打开导出文件夹」直接定位到 PDF。

## 下载与安装

1. 打开 [Releases](https://github.com/JiuZhang-9/cineboard/releases)。
2. 下载最新的 `CineBoard-Setup-x.y.z.exe`。
3. 双击安装，按提示完成。
4. 以后有新版本时，应用会自动检查并提示更新。

你不需要安装 Node.js、Python、FFmpeg 或数据库。

## 自动更新

- 应用启动后通过 GitHub API（`api.github.com`）检查最新版本。
- 有新版本时后台下载安装包；只使用 GitHub API 和 Release 资产 API，不依赖被阻断的 `github.com` 页面。
- 下载完成后提示重启，点击「重启更新」即可。
- 更新失败会保留旧版本，不影响工程数据。

> 由于自动更新需要公开可下载的 Release 资源，本仓库为公开仓库。源码采用 MIT 协议。

## 开发

```bash
npm install
npm run dev
```

检查与测试：

```bash
npm run typecheck   # TypeScript
npm test            # 单元测试（node --test）
npm run build       # 渲染层构建
npm run check       # typecheck + test + build
```

构建 Windows 安装包：

```bash
npm run dist
```

构建产物在 `release/`：

- `CineBoard-Setup-x.y.z.exe`
- `CineBoard-Setup-x.y.z.exe.blockmap`
- `latest.yml`

发布新版本时，把安装包、blockmap、latest.yml 上传到 GitHub Release。当前发布由维护者本地构建并上传；GitHub Actions 工作流已准备，待 GitHub 授权补上 `workflow` 权限后启用。

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面壳 | Electron |
| 界面 | React 19 + TypeScript |
| 构建 | Vite |
| 视频/音频处理 | FFmpeg / FFprobe（随安装包分发） |
| 自动更新 | 自研 GitHub API 更新器（`api.github.com`） |
| 打包 | electron-builder（NSIS） |
| 工程存储 | JSON 工程文件 + 本地素材/缓存 |

后续会加入：SQLite、React Flow、Konva、PptxGenJS、FCP7 XML/FCPXML。

## 项目结构

```
cineboard/
├─ electron/
│  ├─ main.cjs            # 窗口、IPC、更新
│  ├─ preload.cjs         # 安全桥
│  ├─ media.cjs           # FFmpeg/FFprobe 封装
│  ├─ project.cjs         # 工程创建/保存/切镜/截帧、重定位与 v2 迁移
│  ├─ shot-model.cjs      # 纯函数：迁移、镜头归一化、切点生成
│  ├─ timecode.cjs        # 有理数帧率、帧/秒换算与时间码
│  ├─ export-format.cjs   # 纯函数：镜头表 CSV 与分镜 HTML
│  ├─ export.cjs          # 导出目录、PDF 渲染
│  ├─ protocol.cjs        # cineboard-media:// 本地媒体协议
│  └─ update.cjs          # GitHub API 自动更新 + SHA-256 校验
├─ renderer/
│  ├─ src/components/     # Home / Review / Timeline / Board
│  ├─ src/timecode.ts     # 时间码与帧换算（渲染层）
│  ├─ src/shot-ops.ts     # 分割/合并/边界调整纯函数
│  ├─ src/board-ops.ts    # 分镜墙卡片布局与视图适配
│  ├─ src/App.tsx
│  └─ src/styles.css
├─ tests/                 # node --test 单元测试
├─ .github/workflows/     # CI：typecheck + test + build
├─ electron-builder.yml
├─ package.json
└─ vite.config.ts
```

## Roadmap

- [x] 桌面壳、主页、最近项目
- [x] 自动更新（GitHub API，适配国内网络）
- [x] 影片导入、代理转码、缩略图、胶片条、波形
- [x] 自动切镜（FFmpeg 场景检测）
- [x] 拉片台：播放、逐帧、镜头导航、镜头信息、笔记、截帧、专注模式
- [x] 帧号时间基、工程 v2 迁移、工程内相对路径
- [x] 手动分割/合并、拖动切点、撤销/重做、时间线缩放
- [x] 代表帧自选与每镜缩略图
- [x] 工程目录选择、原片重新定位
- [x] 导出：镜头表 CSV、分镜 PDF
- [x] 示例工程、结构化拉片字段、镜头搜索、帮助面板
- [x] 分镜墙：画布、卡片、场景组、连线、批注、缩放平移
- [x] 自动更新安装包 SHA-256 校验、Windows CI
- [ ] 导出 PPTX / XLSX
- [ ] 时间线、音频、MP4、FCP7 XML/FCPXML
- [ ] 可选本地视觉模型

## License

MIT。第三方组件与 FFmpeg 分发说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
