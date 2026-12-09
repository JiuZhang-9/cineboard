# CineBoard

CineBoard 是一个面向 Windows 的本地桌面「拉片 + 分镜」工作台。目标是复刻「镜织 Shotloom」的核心工作流，但采用完全不同的技术栈与 clean-room 实现。

> 本项目与 Shotloom / 镜织 无关联，不使用其名称、Logo、贴纸、音效或其它资产。

## 当前版本：0.1.1

这是第一个可安装、可自动更新的测试版本，包含：

- Windows 桌面应用骨架（Electron + React + TypeScript）
- 本地主页：新建项目（选择影片）、打开项目（选择文件夹）、最近项目
- 自动更新：启动检查、后台下载、重启安装
- NSIS 安装包（非网页、非 localhost）
- 发布方式：当前由维护者本地构建并上传 GitHub Releases；GitHub Actions 工作流已准备，待 GitHub 授权补上 `workflow` 权限后启用

影片分析、拉片台、分镜墙、时间线等功能将在后续版本接入。

> 当前版本未做代码签名，Windows 首次安装可能提示“未知发布者”。选择“更多信息 → 仍要运行”即可。

## 下载与安装

1. 打开 [Releases](https://github.com/JiuZhang-9/cineboard/releases)。
2. 下载最新的 `CineBoard-Setup-x.y.z.exe`。
3. 双击安装，按提示完成。
4. 以后有新版本时，应用会自动检查并提示更新。

你不需要安装 Node.js、Python、FFmpeg 或数据库。

## 自动更新

- 应用启动后通过 GitHub API（`api.github.com`）检查最新版本。
- 有新版本时后台下载安装包；只使用 GitHub API 和 releases 资源，不依赖 `github.com` 页面。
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

发布新版本：

```bash
npm version patch
git push
git push origin --tags
```

GitHub Actions 会自动构建并发布。

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面壳 | Electron |
| 界面 | React 19 + TypeScript |
| 构建 | Vite |
| 自动更新 | electron-updater |
| 打包 | electron-builder（NSIS） |
| CI/CD | GitHub Actions |

后续会加入：FFmpeg、SQLite、React Flow、Konva、PptxGenJS、FCP7 XML/FCPXML。

## 项目结构

```
cineboard/
├─ .github/workflows/     # CI 与 Release
├─ electron/              # 主进程与 preload
├─ renderer/              # React 界面
├─ electron-builder.yml   # Windows 安装包配置
├─ package.json
└─ vite.config.ts
```

## Roadmap

- [x] 桌面壳、主页、最近项目
- [x] 自动更新与 GitHub Actions 发布
- [ ] 影片导入、代理转码、缩略图、波形
- [ ] 自动切镜与手动校正
- [ ] 拉片台：播放、逐帧、截帧、代表帧、笔记
- [ ] 分镜墙：画布、卡片、分组、连线、批注
- [ ] 导出：分镜图、总览、PPTX
- [ ] 时间线、音频、MP4、FCP7 XML/FCPXML
- [ ] 可选本地视觉模型

## License

MIT。第三方组件与模型将按各自许可单独署名。
