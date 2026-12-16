import type { Project, Shot } from './types'

const TOUR_SEEN_KEY = 'cineboard.tour.review.seen.v1'
const ACTIVITY_KEY = 'cineboard.workflow.activity.v1'
const WORKFLOW_HIDDEN_KEY = 'cineboard.workflow.bar.hidden.v1'
const MAX_ACTIVITY_ENTRIES = 40

export type TourPlacement =
  | 'center'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'viewport-bottom'

export type TourStep = {
  id: string
  title: string
  body: string
  /** CSS selector of the element to spotlight. Omit for a centered welcome card. */
  target?: string
  placement: TourPlacement
  hint?: string
}

/**
 * 拉片台新手引导。顺序对应真实工作流：
 * 看镜头列表 → 播放/逐帧 → 切点工具 → 填镜头信息 → 设代表帧 → 时间线 → 分镜墙/Animatic → 导出 → 流程条。
 */
export const REVIEW_TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: '用 1 分钟看懂拉片台',
    body: 'CineBoard 的拉片流程只有六步：切镜 → 标注 → 代表帧 → 分镜墙 → 动态预演 → 导出。先认识一下界面，之后照着顶部的「拉片流程」条点「下一步」就不会迷路。',
    placement: 'center',
  },
  {
    id: 'shot-list',
    title: '左侧：镜头列表',
    body: '每个镜头都在这里。点击任意镜头即可跳转；顶部搜索框可以按笔记、景别、台词或标签筛选镜头。带小圆点的镜头表示已经写了笔记。',
    target: '[data-tour="shot-list"]',
    placement: 'right',
    hint: '自动切镜后，列表会按时间顺序自动更新。',
  },
  {
    id: 'player',
    title: '中间：画面与播放',
    body: '空格播放 / 暂停，← / → 逐帧（按住 Shift 一次 10 帧），J / K / L 上一镜 / 播放 / 下一镜。也可以直接点击画面播放。',
    target: '[data-tour="player"]',
    placement: 'viewport-bottom',
  },
  {
    id: 'cut-tools',
    title: '切点工具：分割与合并',
    body: '把播放头停在镜头内部按 S 分割；选中镜头按 M 与相邻镜头合并；Ctrl+Z 撤销。自动切镜在右侧：切点灵敏度「高」切得更碎，「低」切得更少，重新分析会尽量保留已有标注。',
    target: '[data-tour="cut-tools"]',
    placement: 'bottom',
    hint: '切点也可以直接在底部时间线上拖动，见下一步。',
  },
  {
    id: 'inspector',
    title: '右侧：镜头信息与标注',
    body: '选中镜头后，在这里标景别、运镜，填台词 / 字幕、标签和镜头笔记。修改会自动保存（顶部显示「已保存」）。',
    target: '[data-tour="inspector"]',
    placement: 'left',
  },
  {
    id: 'rep-button',
    title: '代表帧：这一镜的「名片」',
    body: '把播放头移到最想代表这一镜的画面，再点「用当前帧作代表帧」。代表帧会出现在镜头缩略图、分镜墙、动态预演和导出的分镜里。',
    target: '[data-tour="rep-button"]',
    placement: 'left',
    hint: '设好代表帧后，「AI 分析」按钮也可用（本机运行视觉模型，如 Ollama；在设置里测试连接，结果确认后才写入）。',
  },
  {
    id: 'timeline',
    title: '底部：时间线与胶片条',
    body: '时间线显示所有镜头块和切点：点击定位、拖动切点微调镜头边界，放大后能更精确地对齐画面。',
    target: '[data-tour="timeline"]',
    placement: 'top',
  },
  {
    id: 'nav',
    title: '左侧导航：分镜墙与动态预演',
    body: '「分镜墙」把每个镜头铺成卡片：拖动摆位、建场景组、连线和批注，双击卡片回到对应镜头，右键卡片或空白处有更多操作；「动态预演（Animatic）」用代表帧按时间线预演，并同步播放原片音频。',
    target: '[data-tour="nav-board"]',
    placement: 'right',
  },
  {
    id: 'export',
    title: '右上角：导出',
    body: '标注完成后点「导出」，勾选需要的格式：镜头表 CSV / XLSX、分镜 PDF / PPTX、FCP7 XML / FCPXML。文件会生成在工程目录的 exports 文件夹里。',
    target: '[data-tour="export-button"]',
    placement: 'bottom',
  },
  {
    id: 'workflow-bar',
    title: '拿不准下一步？看这里',
    body: '顶部「拉片流程」条会显示当前进度，并高亮下一步该做的事。随时点这里或顶栏「使用说明」查看完整说明，也可以再播一次这个引导。',
    target: '[data-tour="workflow-bar"]',
    placement: 'bottom',
    hint: '流程条右侧的 × 可以隐藏它，顶栏的清单图标可以重新显示。',
  },
]

export function hasSeenReviewTour(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markReviewTourSeen(): void {
  try {
    localStorage.setItem(TOUR_SEEN_KEY, '1')
  } catch {
    // localStorage 不可用时忽略，不影响使用。
  }
}

export type WorkflowActivity = {
  boardVisited?: boolean
  animaticVisited?: boolean
  exportedAt?: number
  animaticExportedAt?: number
}

function readActivityMap(): Record<string, WorkflowActivity> {
  try {
    const raw = localStorage.getItem(ACTIVITY_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return parsed as Record<string, WorkflowActivity>
  } catch {
    return {}
  }
}

function writeActivityMap(map: Record<string, WorkflowActivity>): void {
  try {
    const entries = Object.entries(map)
      .filter(([, value]) => value && typeof value === 'object')
      .slice(-MAX_ACTIVITY_ENTRIES)
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // 忽略写入失败
  }
}

export function readWorkflowActivity(projectId: string): WorkflowActivity {
  if (!projectId) return {}
  const map = readActivityMap()
  const value = map[projectId]
  return value && typeof value === 'object' ? value : {}
}

export function updateWorkflowActivity(
  projectId: string,
  patch: Partial<WorkflowActivity>,
): WorkflowActivity {
  if (!projectId) return {}
  const map = readActivityMap()
  const next: WorkflowActivity = { ...(map[projectId] ?? {}), ...patch }
  const rest = Object.fromEntries(
    Object.entries(map).filter(([key]) => key !== projectId),
  )
  writeActivityMap({ ...rest, [projectId]: next })
  return next
}

export function readWorkflowHidden(): boolean {
  try {
    return localStorage.getItem(WORKFLOW_HIDDEN_KEY) === '1'
  } catch {
    return false
  }
}

export function writeWorkflowHidden(hidden: boolean): void {
  try {
    localStorage.setItem(WORKFLOW_HIDDEN_KEY, hidden ? '1' : '0')
  } catch {
    // 忽略
  }
}

export type WorkflowStepId =
  | 'cut'
  | 'annotate'
  | 'representative'
  | 'board'
  | 'animatic'
  | 'export'

export type WorkflowStepState = {
  id: WorkflowStepId
  /** 1-based 序号 */
  index: number
  label: string
  /** 点击「下一步」按钮时展示的动词短语 */
  actionLabel: string
  hint: string
  done: boolean
  progress?: { done: number; total: number }
}

export function isShotAnnotated(shot: Shot): boolean {
  return Boolean(
    shot.shotSize.trim() ||
      shot.movement.trim() ||
      shot.dialogue.trim() ||
      shot.tags.trim() ||
      shot.note.trim(),
  )
}

export function buildWorkflowSteps(
  project: Project,
  activity: WorkflowActivity,
): WorkflowStepState[] {
  const shots = project.shots
  const total = shots.length
  const annotated = shots.filter(isShotAnnotated).length
  const withRepresentative = shots.filter(
    (shot) => Boolean(shot.representativeFramePath),
  ).length
  const hasBoardCards =
    project.board.cards.length > 0 || Boolean(activity.boardVisited)
  const hasAnimatic = Boolean(
    activity.animaticVisited || activity.animaticExportedAt,
  )
  const hasExported = Boolean(
    activity.exportedAt || activity.animaticExportedAt,
  )

  return [
    {
      id: 'cut',
      index: 1,
      label: '切镜',
      actionLabel: total > 0 ? '去切镜' : '自动切镜',
      hint: '点击「自动切镜」识别切点；再用 S 分割、M 合并或拖动时间线微调。',
      done: total > 0,
    },
    {
      id: 'annotate',
      index: 2,
      label: '标注',
      actionLabel: '标注镜头',
      hint: '逐个镜头填写景别、运镜、台词/字幕、标签或镜头笔记，放在右侧「镜头信息」里。',
      done: total > 0 && annotated === total,
      progress: { done: annotated, total },
    },
    {
      id: 'representative',
      index: 3,
      label: '代表帧',
      actionLabel: '设置代表帧',
      hint: '把播放头移到想要的画面，点右侧「用当前帧作代表帧」。',
      done: total > 0 && withRepresentative === total,
      progress: { done: withRepresentative, total },
    },
    {
      id: 'board',
      index: 4,
      label: '分镜墙',
      actionLabel: '打开分镜墙',
      hint: '进入分镜墙自动铺卡；拖动摆位，用场景组、连线、批注整理叙事。',
      done: hasBoardCards,
    },
    {
      id: 'animatic',
      index: 5,
      label: '动态预演',
      actionLabel: '打开动态预演',
      hint: '用代表帧逐镜预演、同步原片音频，可导出 MP4。',
      done: hasAnimatic,
    },
    {
      id: 'export',
      index: 6,
      label: '导出',
      actionLabel: '导出',
      hint: '导出镜头表 CSV/XLSX、分镜 PDF/PPTX 和剪辑交换格式 FCP7 XML / FCPXML。',
      done: hasExported,
    },
  ]
}

export function nextWorkflowStep(
  steps: WorkflowStepState[],
): WorkflowStepState | null {
  return steps.find((step) => !step.done) ?? null
}
