import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Compass, X } from '@phosphor-icons/react'
import '../onboarding.css'

type ManualDialogProps = {
  open: boolean
  canStartTour: boolean
  onStartTour: () => void
  onClose: () => void
}

type ManualTab = 'start' | 'views' | 'keys' | 'faq'

const TABS: Array<{ id: ManualTab; label: string }> = [
  { id: 'start', label: '快速上手' },
  { id: 'views', label: '功能详解' },
  { id: 'keys', label: '快捷键' },
  { id: 'faq', label: '常见问题' },
]

const FLOW_STEPS: Array<{ title: string; body: string }> = [
  {
    title: '切镜',
    body: '在拉片台右上角选好切点灵敏度，点「自动切镜」。切得太碎：选中镜头按 M 合并，或把灵敏度调低后重新分析；漏切：把播放头停在镜头内部按 S 分割；也可以直接拖时间线切点。Ctrl+Z 撤销。',
  },
  {
    title: '标注镜头',
    body: '在左侧选中镜头，到右侧「镜头信息」填景别、运镜、台词 / 字幕、标签和镜头笔记，改动会自动保存。设置代表帧后，还可以点「AI 分析」让本机视觉模型给出建议（结果确认后才写入）。',
  },
  {
    title: '设置代表帧',
    body: '用空格播放、←/→ 逐帧找到最想代表这一镜的画面，再点「用当前帧作代表帧」。代表帧会用于镜头缩略图、分镜墙卡片、Animatic，以及导出的分镜文件。',
  },
  {
    title: '整理分镜墙',
    body: '从左侧进入「分镜墙」，镜头会自动铺成卡片。拖动摆位、滚轮缩放、拖空白平移；用「场景组」圈段落、「连线」表关系、「批注」记想法；双击卡片可回到拉片台对应镜头。',
  },
  {
    title: '动态预演',
    body: '从左侧进入「动态预演（Animatic）」，用代表帧按镜头顺序预演并同步播放原片音频。可以选输出分辨率与帧率，点「导出 MP4」合成动态预演视频。',
  },
  {
    title: '导出',
    body: '回到拉片台点右上角「导出」，勾选需要的格式：镜头表 CSV / XLSX、分镜 PDF / PPTX、FCP7 XML / FCPXML。文件会生成在工程目录的 exports/<时间戳>/ 里。',
  },
]

const SHORTCUT_GROUPS: Array<{
  title: string
  items: Array<{ keys: string[]; label: string }>
}> = [
  {
    title: '拉片台 · 播放与导航',
    items: [
      { keys: ['空格'], label: '播放 / 暂停' },
      { keys: ['←', '→'], label: '上一帧 / 下一帧' },
      { keys: ['Shift', '←/→'], label: '后退 / 前进 10 帧' },
      { keys: ['J', 'K', 'L'], label: '上一镜 / 播放暂停 / 下一镜' },
      { keys: ['点击画面'], label: '播放 / 暂停' },
    ],
  },
  {
    title: '拉片台 · 切点与保存',
    items: [
      { keys: ['S'], label: '在播放头位置分割镜头' },
      { keys: ['M'], label: '合并选中镜头与相邻镜头' },
      { keys: ['Ctrl', 'Z'], label: '撤销' },
      { keys: ['Ctrl', 'Shift', 'Z'], label: '重做（也可用 Ctrl+Y）' },
      { keys: ['Ctrl', 'S'], label: '立即保存' },
      { keys: ['Esc'], label: '退出专注模式 / 关闭弹窗' },
    ],
  },
  {
    title: '分镜墙',
    items: [
      { keys: ['滚轮'], label: '缩放画布' },
      { keys: ['拖动空白'], label: '平移画布' },
      { keys: ['双击卡片'], label: '回到拉片台对应镜头' },
      { keys: ['Delete'], label: '删除选中的卡片 / 组 / 连线 / 批注' },
      { keys: ['Esc'], label: '退出连线模式 / 取消选中' },
    ],
  },
  {
    title: '动态预演与引导',
    items: [
      { keys: ['空格'], label: '动态预演 播放 / 暂停' },
      { keys: ['←', '→'], label: '前后移动 1 秒' },
      { keys: ['Ctrl', 'E'], label: '导出动态预演 MP4' },
      { keys: ['→', 'Enter'], label: '界面引导下一步' },
      { keys: ['Esc'], label: '跳过界面引导 / 关闭弹窗' },
    ],
  },
]

const FAQ_ITEMS: Array<{ question: string; answer: string }> = [
  {
    question: '分镜墙具体能做什么？卡片怎么操作？',
    answer:
      '分镜墙是把镜头摊开看叙事关系的画布：拖动卡片摆位，滚轮缩放、拖动空白平移；用「场景组」圈段落（拖住组头可整组移动）、「连线」表达镜头关系、「批注」记想法；双击卡片回到拉片台对应镜头；右键卡片或空白处有更多操作（打开镜头、从这里连线、重命名/删除场景组、编辑批注等）。删除的修改同样支持 Ctrl+Z 撤销。',
  },
  {
    question: '「AI 分析」怎么接入？需要什么条件？',
    answer:
      '打开顶栏齿轮「设置 → 本地视觉模型」：填服务地址（默认 http://127.0.0.1:11434）后点「测试连接」读取模型并选择。以 Ollama 为例：安装后运行 ollama serve，再执行 ollama pull llava（或其他支持图片输入的模型）。之后在拉片台选中镜头、设好代表帧，点「AI 分析」即可；结果先预览，确认后才写入。',
  },
  {
    question: '设置入口在哪里？',
    answer:
      '顶栏右侧的齿轮图标，或按 ? 打开「使用说明」旁的「设置」。设置里有主题、拉片流程条开关、新手引导重播、本地视觉模型连接测试、启动自动检查更新开关和当前工程目录。',
  },
  {
    question: '自动切镜切得太碎，或者漏切了怎么办？',
    answer:
      '看右上角的「切点」灵敏度：高（0.2）更敏感、切得更多；标准（0.3）；低（0.4）切得更少。调整后重新点「自动切镜」，已有笔记、代表帧和分镜墙卡片会按时间重叠尽量迁移。也可以在拉片台用 S 分割、M 合并，或直接拖时间线上的切点微调。',
  },
  {
    question: '为什么导出的分镜 / 表格里没有画面？',
    answer:
      '因为镜头还没有代表帧。选中镜头 → 把播放头移到想要的画面 → 点右侧「用当前帧作代表帧」。没有代表帧的镜头在 PDF / PPTX / XLSX 中会用占位图；Animatic 中也会显示「未设置代表帧」。',
  },
  {
    question: '「AI 分析」按钮为什么是灰的？',
    answer:
      '先给当前镜头设置代表帧，按钮才会启用。AI 分析需要本机运行兼容 OpenAI 接口的视觉模型服务（例如 Ollama，默认地址 http://127.0.0.1:11434），只允许连接本机地址，素材不会上传；分析结果先预览，选择「只填补空白」或「覆盖现有字段」后才写入。',
  },
  {
    question: '导入后为什么显示「代理」？第一次导入为什么要等几分钟？',
    answer:
      '可变帧率或不便直接播放的素材会自动转成 720p H.264 恒定帧率代理，保证拖动和逐帧播放流畅；截帧和代表帧仍优先取原片。长片生成代理、缩略图和胶片条需要一些时间，进度会显示在遮罩上，请保持应用打开。',
  },
  {
    question: '工程文件、代表帧和导出结果存在哪里？',
    answer:
      '都在工程目录里：工程数据在 project.json，代表帧在 shots/，截帧在 captures/，导出在 exports/<时间戳>/。整个工程目录可以复制或移动到别处，再用「打开项目」选择该目录继续。',
  },
  {
    question: '原片被移动、改名或删除了怎么办？',
    answer:
      '打开工程时会提示重新定位原片。若新原片的时长或帧率与工程不一致，应用会要求确认，并按比例重排帧号、尽量迁移切点、标注与分镜墙卡片，迁移后需要人工复核。',
  },
  {
    question: '不小心把顶部「拉片流程」条隐藏了，怎么恢复？',
    answer:
      '点顶栏右侧的清单图标（显示 / 隐藏拉片流程条）即可重新显示。也可以随时点「使用说明」查看完整流程，或点流程条上的指南针图标重播界面引导。',
  },
]

export default function ManualDialog({
  open,
  canStartTour,
  onStartTour,
  onClose,
}: ManualDialogProps) {
  const [tab, setTab] = useState<ManualTab>('start')

  useEffect(() => {
    if (open) setTab('start')
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="help-overlay manual-overlay"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="manual-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="manual-head">
          <div>
            <span className="manual-kicker">MANUAL / 使用说明</span>
            <h2 id="manual-title">怎么用 CineBoard</h2>
            <p>
              从导入影片到镜头表、分镜与动态预演（Animatic）的完整拉片流程。所有素材都在本机处理。
            </p>
          </div>
          <button
            type="button"
            className="manual-close"
            onClick={onClose}
            title="关闭 (Esc)"
            aria-label="关闭使用说明"
          >
            <X size={16} weight="regular" />
          </button>
        </div>

        <div className="manual-tabs" role="tablist" aria-label="使用说明分类">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`manual-tab${tab === item.id ? ' is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="manual-body" role="tabpanel">
          <div className="manual-pane" key={tab}>
          {tab === 'start' ? (
            <>
              <div className="manual-callout">
                <strong>一句话记住整个流程：</strong>
                切镜 → 标注 → 代表帧 → 分镜墙 → 动态预演 → 导出。
                在项目库点「新建项目」导入影片（或点「载入示例」直接体验）；
                切完镜不知道干嘛时，看顶部的「拉片流程」条，点高亮的「下一步」。
              </div>
              <ol className="manual-flow">
                {FLOW_STEPS.map((step, index) => (
                  <li key={step.title} className="manual-step">
                    <span className="manual-step-index">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div>
                      <strong>{step.title}</strong>
                      <p>{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="manual-note">
                第一次使用建议点下方「播放界面引导」，会用高亮圈出界面上各个区域，大约 1 分钟。
              </p>
            </>
          ) : null}

          {tab === 'views' ? (
            <div className="manual-blocks">
              <section className="manual-block">
                <h3>拉片台</h3>
                <ul>
                  <li><strong>播放与导航：</strong>空格播放 / 暂停；←/→ 逐帧，按住 Shift 一次 10 帧；J/K/L 上一镜 / 播放暂停 / 下一镜；点击画面也可播放。</li>
                  <li><strong>自动切镜与微调：</strong>右上角「切点」选灵敏度后点「自动切镜」；S 在播放头分割；M 合并选中镜头与相邻镜头；时间线上拖动切点；Ctrl+Z / Ctrl+Shift+Z 撤销重做。</li>
                  <li><strong>镜头信息：</strong>右侧填写景别、运镜、台词 / 字幕、标签与镜头笔记；左侧搜索框可按笔记、景别、台词、标签筛选镜头。</li>
                  <li><strong>代表帧与截帧：</strong>把播放头移到想要的画面，点「用当前帧作代表帧」；相机图标把当前帧另存到工程 captures/ 目录。</li>
                  <li><strong>专注模式：</strong>点右上角放大图标，只保留画面与播放控制，Esc 退出。</li>
                  <li><strong>AI 分析：</strong>先给镜头设置代表帧；连接本机 OpenAI 兼容模型服务（默认 Ollama http://127.0.0.1:11434），结果先预览，确认后才写入。</li>
                </ul>
              </section>

              <section className="manual-block">
                <h3>分镜墙</h3>
                <ul>
                  <li>首次进入会自动为每个镜头铺卡片并适配画面；「补全卡片」补齐新镜头，「整理卡片」按镜头顺序重排。</li>
                  <li>拖动卡片摆位，拖动场景组会带着组内卡片一起移动；滚轮缩放，拖动空白平移，点「适应」回到全览。</li>
                  <li>「场景组」圈出段落，「连线」表达镜头关系（Esc 退出连线模式），「批注」写文字便签；选中后按 Delete 删除。</li>
                  <li>双击卡片回到拉片台对应镜头；分镜墙的修改也支持 Ctrl+Z / Ctrl+Shift+Z 撤销重做。</li>
                </ul>
              </section>

              <section className="manual-block">
                <h3>动态预演（Animatic）</h3>
                <ul>
                  <li>用镜头代表帧按时间线顺序预演，并同步播放原片音频（可取消勾选「原片音频」）。</li>
                  <li>空格播放 / 暂停，←/→ 移动 1 秒；点击或拖动时间线定位到任意镜头。</li>
                  <li>右上角选择分辨率与帧率，点「导出 MP4」（Ctrl+E）逐镜合成代表帧并接入原片音频；未设代表帧的镜头会显示占位。</li>
                </ul>
              </section>

              <section className="manual-block">
                <h3>导出与工程数据</h3>
                <ul>
                  <li>拉片台点「导出」，可同时勾选：镜头表 shotlist.csv、分镜表 storyboard.pdf、演示稿 storyboard.pptx、表格 shotlist.xlsx、FCP7 XML、FCPXML。</li>
                  <li>导出文件位于工程目录 exports/&lt;时间戳&gt;/，完成后可直接打开导出文件夹。</li>
                  <li>工程自动保存（原子写入）；Ctrl+S 立即保存；整个工程目录可复制 / 移动；原片丢失时可重新定位并按比例重排。</li>
                </ul>
              </section>
            </div>
          ) : null}

          {tab === 'keys' ? (
            <div className="manual-shortcuts">
              {SHORTCUT_GROUPS.map((group) => (
                <section key={group.title} className="manual-shortcut-group">
                  <h3>{group.title}</h3>
                  <div className="manual-shortcut-list">
                    {group.items.map((item) => (
                      <div key={item.label} className="manual-shortcut-row">
                        <span className="manual-keys-combo">
                          {item.keys.map((key) => (
                            <kbd key={key}>{key}</kbd>
                          ))}
                        </span>
                        <span>{item.label}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : null}

          {tab === 'faq' ? (
            <div className="manual-faq">
              {FAQ_ITEMS.map((item) => (
                <details key={item.question}>
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>
          ) : null}
          </div>
        </div>

        <div className="manual-foot">
          <span className="manual-foot-hint">
            {canStartTour
              ? '界面引导会依次指出关键区域，约 1 分钟，随时可按 Esc 跳过。'
              : '打开一个工程后，就可以播放界面引导。'}
          </span>
          <div className="manual-foot-actions">
            <button
              type="button"
              className="secondary-button compact"
              onClick={onClose}
            >
              关闭
            </button>
            <button
              type="button"
              className="primary-button compact"
              onClick={onStartTour}
              disabled={!canStartTour}
              title={canStartTour ? '播放界面引导' : '打开工程后可用'}
            >
              <Compass size={13} weight="regular" />
              播放界面引导
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
