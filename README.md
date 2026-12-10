# CineBoard

CineBoard 是一个面向 Windows 的本地桌面「拉片 + 分镜」工作台。目标是复刻「镜织 Shotloom」的核心工作流，但采用完全不同的技术栈与 clean-room 实现。

> 本项目与 Shotloom / 镜织 无关联，不使用其名称、Logo、贴纸、音效或其它资产。

## 当前版本：0.2.0

0.2.0 是第一个具备完整“导入 → 切镜 → 拉片”链路的测试版本：

- Windows 桌面应用（Electron + React + TypeScript），NSIS 安装包
- 新建项目：选择影片后自动探测元数据、生成缩略图、胶片条与波形
- 不支持的容器/编码自动生成 720p H.264 代理（例如 MKV/AVI）
- 自动切镜：FFmpeg 场景检测，生成镜头列表与切点
- 拉片台：视频播放、逐帧、镜头跳转、镜头列表、镜头信息、笔记、截取当前帧、专注模式
- 工程保存/重开：`project.json` + 素材 + 截图，自动保存笔记
- 最近项目、自动更新
- 首次导入长片可能需要几分钟生成代理，应用会显示进度遮罩

尚未实现：手动分割/合并切点、代表帧自选、分镜墙、时间线、导出 PPT/XML/视频。这些会在后续版本接入。

> 当前版本未做代码签名，Windows 首次安装可能提示“未知发布者”。选择“更多信息 → 仍要运行”即可。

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
│  ├─ project.cjs         # 工程创建/保存/切镜/截帧
│  ├─ protocol.cjs        # cineboard-media:// 本地媒体协议
│  └─ update.cjs          # GitHub API 自动更新
├─ renderer/
│  ├─ src/components/     # Home / Review
│  ├─ src/App.tsx
│  └─ src/styles.css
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
- [ ] 手动分割/合并切点、代表帧自选
- [ ] 分镜墙：画布、卡片、分组、连线、批注
- [ ] 导出：分镜图、总览、PPTX
- [ ] 时间线、音频、MP4、FCP7 XML/FCPXML
- [ ] 可选本地视觉模型

## License

MIT。第三方组件与 FFmpeg 分发说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
