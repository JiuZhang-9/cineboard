import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ArrowLeft,
  ArrowUUpLeft,
  ArrowUUpRight,
  CheckSquare,
  GridFour,
  LinkSimple,
  Minus,
  NotePencil,
  Plus,
  SquaresFour,
} from '@phosphor-icons/react'
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  MAX_BOARD_ZOOM,
  MIN_BOARD_ZOOM,
  arrangeCards,
  clamp,
  ensureBoard,
  fitBoard,
  sanitizeBoard,
  viewportCenter,
} from '../board-ops'
import { mediaUrl } from '../media'
import { formatTimecode, normalizeRate } from '../timecode'
import {
  pushHistory,
  redoHistory,
  resetHistory,
  subscribeHistory,
  undoHistory,
} from '../history-store'
import type {
  Board,
  BoardAnnotation,
  BoardConnection,
  BoardGroup,
  Project,
} from '../types'

type BoardViewProps = {
  project: Project
  onSave: (project: Project, immediate?: boolean) => void
  onFlush: () => Promise<boolean>
  onBack: () => void
  onOpenShot: (shotId: string) => void
  onNotice: (message: string) => void
}

type Selected =
  | { type: 'card'; id: string }
  | { type: 'group'; id: string }
  | { type: 'connection'; id: string }
  | { type: 'annotation'; id: string }
  | null

type ContextMenuState = {
  x: number
  y: number
  target: Selected
}

type DragState = {
  type: 'pan' | 'card' | 'group' | 'annotation' | 'resize'
  id?: string
  startX: number
  startY: number
  zoom: number
  moved: boolean
  panX?: number
  panY?: number
  x?: number
  y?: number
  width?: number
  height?: number
  cards?: Array<{ id: string; x: number; y: number }>
}

const GROUP_COLORS = ['#8b5cf6', '#22d3ee', '#f59e0b', '#34d399', '#f472b6']

export default function BoardView({
  project,
  onSave,
  onFlush,
  onBack,
  onOpenShot,
  onNotice,
}: BoardViewProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const projectRef = useRef(project)
  const boardRef = useRef<Board>(project.board)
  const dragRef = useRef<DragState | null>(null)

  const [board, setBoard] = useState<Board>(project.board)
  const [selected, setSelected] = useState<Selected>(null)
  const [linkMode, setLinkMode] = useState(false)
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [historyState, setHistoryState] = useState({ undo: 0, redo: 0 })

  const rate = useMemo(
    () =>
      normalizeRate(
        project.media.fpsNum,
        project.media.fpsDen,
        project.media.fps,
      ),
    [project.media.fpsNum, project.media.fpsDen, project.media.fps],
  )

  const shotById = useMemo(
    () => new Map(project.shots.map((shot) => [shot.id, shot])),
    [project.shots],
  )
  const shotIndexById = useMemo(
    () =>
      new Map(
        project.shots.map((shot, index) => [shot.id, index]),
      ),
    [project.shots],
  )
  const cardById = useMemo(
    () => new Map(board.cards.map((card) => [card.id, card])),
    [board.cards],
  )

  useEffect(() => {
    projectRef.current = project
  }, [project])

  useEffect(() => subscribeHistory(setHistoryState), [])

  useEffect(() => {
    resetHistory(project.id)
    // 只在切换工程时重置跨视图历史
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id])

  useEffect(() => {
    if (project.board !== boardRef.current) {
      boardRef.current = project.board
      setBoard(project.board)
    }
  }, [project.board])

  const setBoardLive = useCallback((next: Board) => {
    boardRef.current = next
    setBoard(next)
  }, [])

  const scheduleSave = useCallback(
    (nextProject: Project, immediate = false) => {
      onSave(nextProject, immediate)
    },
    [onSave],
  )

  const commitBoard = useCallback(
    (nextBoard: Board, immediate = true) => {
      pushHistory(projectRef.current)
      setBoardLive(nextBoard)
      const nextProject = {
        ...projectRef.current,
        board: nextBoard,
      }
      scheduleSave(nextProject, immediate)
    },
    [scheduleSave, setBoardLive],
  )

  const handleUndo = useCallback(() => {
    const previous = undoHistory(projectRef.current)
    if (!previous) return
    boardRef.current = previous.board
    setBoard(previous.board)
    onSave(previous, true)
  }, [onSave])

  const handleRedo = useCallback(() => {
    const next = redoHistory(projectRef.current)
    if (!next) return
    boardRef.current = next.board
    setBoard(next.board)
    onSave(next, true)
  }, [onSave])

  useEffect(() => {
    return () => {
      void onFlush()
    }
  }, [onFlush])

  useEffect(() => {
    const sanitized = sanitizeBoard(project.board, project.shots)
    let nextBoard = sanitized.board
    let changed = sanitized.changed

    if (nextBoard.cards.length === 0 && project.shots.length > 0) {
      const seeded = ensureBoard(nextBoard, project.shots)
      nextBoard = seeded.board
      changed = changed || seeded.changed
    }
    const viewport = viewportRef.current
    if (viewport && nextBoard.cards.length > 0) {
      nextBoard = {
        ...nextBoard,
        ...fitBoard(nextBoard, viewport.clientWidth, viewport.clientHeight),
      }
      changed = true
    }

    if (!changed) return

    boardRef.current = nextBoard
    setBoard(nextBoard)
    const nextProject = { ...project, board: nextBoard }
    onSave(nextProject, true)
    // 只在进入分镜墙时清理/首次铺卡
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const zoomAt = useCallback(
    (factor: number, anchorX?: number, anchorY?: number) => {
      const viewport = viewportRef.current
      if (!viewport) return
      const rect = viewport.getBoundingClientRect()
      const ax = anchorX ?? rect.width / 2
      const ay = anchorY ?? rect.height / 2
      const current = boardRef.current
      const nextZoom = clamp(
        current.zoom * factor,
        MIN_BOARD_ZOOM,
        MAX_BOARD_ZOOM,
      )
      if (nextZoom === current.zoom) return
      const scale = nextZoom / current.zoom
      commitBoard(
        {
          ...current,
          zoom: nextZoom,
          panX: ax - (ax - current.panX) * scale,
          panY: ay - (ay - current.panY) * scale,
        },
        false,
      )
    },
    [commitBoard],
  )

  const zoomAtRef = useRef(zoomAt)
  useEffect(() => {
    zoomAtRef.current = zoomAt
  }, [zoomAt])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = viewport.getBoundingClientRect()
      const factor = Math.exp(-event.deltaY * 0.0015)
      zoomAtRef.current(
        factor,
        event.clientX - rect.left,
        event.clientY - rect.top,
      )
    }
    viewport.addEventListener('wheel', handleWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', handleWheel)
  }, [])

  const handleFit = () => {
    const viewport = viewportRef.current
    if (!viewport) return
    const fitted = fitBoard(
      boardRef.current,
      viewport.clientWidth,
      viewport.clientHeight,
    )
    commitBoard({ ...boardRef.current, ...fitted }, true)
  }

  const handleLink = useCallback(
    (cardId: string) => {
      if (!linkSourceId) {
        setLinkSourceId(cardId)
        onNotice('已选择起点，再点击终点。')
        return
      }
      if (linkSourceId === cardId) {
        setLinkSourceId(null)
        onNotice('已取消起点。')
        return
      }

      const current = boardRef.current
      const exists = current.connections.some(
        (connection) =>
          connection.fromCardId === linkSourceId &&
          connection.toCardId === cardId,
      )
      if (exists) {
        onNotice('这条连线已存在。')
        return
      }

      const connection: BoardConnection = {
        id: crypto.randomUUID(),
        fromCardId: linkSourceId,
        toCardId: cardId,
        label: '',
      }
      commitBoard(
        {
          ...current,
          connections: [...current.connections, connection],
        },
        true,
      )
      setLinkSourceId(cardId)
      onNotice('已连线。继续点击可接着连，Esc 退出。')
    },
    [linkSourceId, commitBoard, onNotice],
  )

  const removeItem = useCallback((target: Selected) => {
    if (!target) return
    const current = boardRef.current
    let next = current

    if (target.type === 'card') {
      const cards = current.cards.filter(
        (card) => card.id !== target.id,
      )
      const cardIds = new Set(cards.map((card) => card.id))
      next = {
        ...current,
        cards,
        connections: current.connections.filter(
          (connection) =>
            cardIds.has(connection.fromCardId) &&
            cardIds.has(connection.toCardId),
        ),
      }
    } else if (target.type === 'group') {
      next = {
        ...current,
        groups: current.groups.filter(
          (group) => group.id !== target.id,
        ),
      }
    } else if (target.type === 'connection') {
      next = {
        ...current,
        connections: current.connections.filter(
          (connection) => connection.id !== target.id,
        ),
      }
    } else if (target.type === 'annotation') {
      next = {
        ...current,
        annotations: current.annotations.filter(
          (annotation) => annotation.id !== target.id,
        ),
      }
    }

    if (next === current) return
    setSelected(null)
    commitBoard(next, true)
  }, [commitBoard])

  const deleteSelected = useCallback(() => {
    removeItem(selected)
  }, [removeItem, selected])

  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  const resolveBoardTarget = (
    element: HTMLElement,
    current: Board,
  ): Selected => {
    const cardElement = element.closest(
      '[data-card-id]',
    ) as HTMLElement | null
    if (cardElement?.dataset.cardId) {
      const id = cardElement.dataset.cardId
      if (current.cards.some((card) => card.id === id)) {
        return { type: 'card', id }
      }
    }
    const groupElement = element.closest(
      '[data-group-id]',
    ) as HTMLElement | null
    if (groupElement?.dataset.groupId) {
      const id = groupElement.dataset.groupId
      if (current.groups.some((group) => group.id === id)) {
        return { type: 'group', id }
      }
    }
    const connectionElement = element.closest(
      '[data-connection-id]',
    ) as HTMLElement | null
    if (connectionElement?.dataset.connectionId) {
      const id = connectionElement.dataset.connectionId
      if (current.connections.some((item) => item.id === id)) {
        return { type: 'connection', id }
      }
    }
    const annotationElement = element.closest(
      '[data-annotation-id]',
    ) as HTMLElement | null
    if (annotationElement?.dataset.annotationId) {
      const id = annotationElement.dataset.annotationId
      if (current.annotations.some((item) => item.id === id)) {
        return { type: 'annotation', id }
      }
    }
    return null
  }

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    const target = resolveBoardTarget(
      event.target as HTMLElement,
      boardRef.current,
    )
    if (target) setSelected(target)
    setContextMenu({ x: event.clientX, y: event.clientY, target })
  }

  const renameGroup = useCallback(
    (groupId: string) => {
      const current = boardRef.current
      const group = current.groups.find((item) => item.id === groupId)
      if (!group) return
      const text = window.prompt('场景组名称', group.title)
      if (text === null) return
      const nextTitle = text.trim()
      if (!nextTitle || nextTitle === group.title) return
      commitBoard(
        {
          ...current,
          groups: current.groups.map((item) =>
            item.id === groupId ? { ...item, title: nextTitle } : item,
          ),
        },
        true,
      )
    },
    [commitBoard],
  )

  const editAnnotation = useCallback(
    (annotationId: string) => {
      const current = boardRef.current
      const annotation = current.annotations.find(
        (item) => item.id === annotationId,
      )
      if (!annotation) return
      const text = window.prompt('批注内容', annotation.text)
      if (text === null) return
      commitBoard(
        {
          ...current,
          annotations: current.annotations.map((item) =>
            item.id === annotationId
              ? { ...item, text: text.trim() }
              : item,
          ),
        },
        true,
      )
    },
    [commitBoard],
  )

  const editConnectionLabel = useCallback(
    (connectionId: string) => {
      const current = boardRef.current
      const connection = current.connections.find(
        (item) => item.id === connectionId,
      )
      if (!connection) return
      const text = window.prompt(
        '连线备注（这两镜的关系，如「因果」「并列」「闪回」）',
        connection.label,
      )
      if (text === null) return
      commitBoard(
        {
          ...current,
          connections: current.connections.map((item) =>
            item.id === connectionId
              ? { ...item, label: text.trim() }
              : item,
          ),
        },
        true,
      )
    },
    [commitBoard],
  )

  useEffect(() => {
    if (!contextMenu) return
    const handlePointerDown = (event: PointerEvent) => {
      const element = event.target as HTMLElement | null
      if (element?.closest('[data-context-menu]')) return
      setContextMenu(null)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContextMenu(null)
    }
    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [contextMenu])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.isContentEditable)
      ) {
        return
      }

      if (event.key === 'Escape') {
        if (linkMode) {
          setLinkMode(false)
          setLinkSourceId(null)
        } else {
          setSelected(null)
        }
        return
      }

      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        selected
      ) {
        event.preventDefault()
        deleteSelected()
        return
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) handleRedo()
        else handleUndo()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        handleRedo()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        scheduleSave(
          { ...projectRef.current, board: boardRef.current },
          true,
        )
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [linkMode, selected, deleteSelected, scheduleSave, handleUndo, handleRedo])

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return
    // 阻止浏览器原生的文本选择 / 图片拖拽，否则拖卡片时会被「框选」打断。
    event.preventDefault()
    const target = event.target as HTMLElement
    if (target.closest('button')) return

    const viewport = viewportRef.current
    const current = boardRef.current
    const resizeElement = target.closest(
      '[data-resize-id]',
    ) as HTMLElement | null
    const cardElement = target.closest(
      '[data-card-id]',
    ) as HTMLElement | null
    const groupElement = target.closest(
      '[data-group-id]',
    ) as HTMLElement | null
    const annotationElement = target.closest(
      '[data-annotation-id]',
    ) as HTMLElement | null

    const base = {
      startX: event.clientX,
      startY: event.clientY,
      zoom: current.zoom,
      moved: false,
    }

    let drag: DragState
    if (resizeElement) {
      const group = current.groups.find(
        (item) => item.id === resizeElement.dataset.resizeId,
      )
      if (!group) return
      drag = {
        ...base,
        type: 'resize',
        id: group.id,
        width: group.width,
        height: group.height,
      }
      setSelected({ type: 'group', id: group.id })
    } else if (cardElement) {
      const card = current.cards.find(
        (item) => item.id === cardElement.dataset.cardId,
      )
      if (!card) return
      drag = {
        ...base,
        type: 'card',
        id: card.id,
        x: card.x,
        y: card.y,
      }
      setSelected({ type: 'card', id: card.id })
    } else if (groupElement) {
      const group = current.groups.find(
        (item) => item.id === groupElement.dataset.groupId,
      )
      if (!group) return
      const cards = current.cards
        .filter((card) => {
          const centerX = card.x + CARD_WIDTH / 2
          const centerY = card.y + CARD_HEIGHT / 2
          return (
            centerX >= group.x &&
            centerX <= group.x + group.width &&
            centerY >= group.y &&
            centerY <= group.y + group.height
          )
        })
        .map((card) => ({ id: card.id, x: card.x, y: card.y }))
      drag = {
        ...base,
        type: 'group',
        id: group.id,
        x: group.x,
        y: group.y,
        cards,
      }
      setSelected({ type: 'group', id: group.id })
    } else if (annotationElement) {
      const annotation = current.annotations.find(
        (item) =>
          item.id === annotationElement.dataset.annotationId,
      )
      if (!annotation) return
      drag = {
        ...base,
        type: 'annotation',
        id: annotation.id,
        x: annotation.x,
        y: annotation.y,
      }
      setSelected({ type: 'annotation', id: annotation.id })
    } else {
      drag = {
        ...base,
        type: 'pan',
        panX: current.panX,
        panY: current.panY,
      }
      setSelected(null)
    }

    dragRef.current = drag
    setDragging(drag.type === 'pan' ? 'pan' : drag.type)
    setDraggingId(
      drag.type === 'card' ||
        drag.type === 'group' ||
        drag.type === 'annotation'
        ? drag.id ?? null
        : null,
    )
    viewport?.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragRef.current
    if (!drag) return

    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true

    if (drag.type === 'pan') {
      setBoardLive({
        ...boardRef.current,
        panX: (drag.panX ?? 0) + dx,
        panY: (drag.panY ?? 0) + dy,
      })
      return
    }

    const current = boardRef.current
    const boardDx = dx / drag.zoom
    const boardDy = dy / drag.zoom

    if (drag.type === 'card' && drag.id) {
      setBoardLive({
        ...current,
        cards: current.cards.map((card) =>
          card.id === drag.id
            ? {
                ...card,
                x: (drag.x ?? 0) + boardDx,
                y: (drag.y ?? 0) + boardDy,
              }
            : card,
        ),
      })
    } else if (drag.type === 'group' && drag.id) {
      const group = current.groups.find((item) => item.id === drag.id)
      if (!group) return
      const cards = current.cards.map((card) => {
        const original = drag.cards?.find(
          (item) => item.id === card.id,
        )
        return original
          ? {
              ...card,
              x: original.x + boardDx,
              y: original.y + boardDy,
            }
          : card
      })
      setBoardLive({
        ...current,
        groups: current.groups.map((item) =>
          item.id === drag.id
            ? {
                ...item,
                x: (drag.x ?? 0) + boardDx,
                y: (drag.y ?? 0) + boardDy,
              }
            : item,
        ),
        cards,
      })
    } else if (drag.type === 'annotation' && drag.id) {
      setBoardLive({
        ...current,
        annotations: current.annotations.map((annotation) =>
          annotation.id === drag.id
            ? {
                ...annotation,
                x: (drag.x ?? 0) + boardDx,
                y: (drag.y ?? 0) + boardDy,
              }
            : annotation,
        ),
      })
    } else if (drag.type === 'resize' && drag.id) {
      setBoardLive({
        ...current,
        groups: current.groups.map((group) =>
          group.id === drag.id
            ? {
                ...group,
                width: Math.max(160, (drag.width ?? 160) + boardDx),
                height: Math.max(120, (drag.height ?? 120) + boardDy),
              }
            : group,
        ),
      })
    }
  }

  const handlePointerUp = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    setDragging(null)
    setDraggingId(null)
    const viewport = viewportRef.current
    if (viewport?.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId)
    }

    if (drag.type === 'card' && drag.id && !drag.moved) {
      if (linkMode) {
        handleLink(drag.id)
      }
      return
    }

    if (drag.moved) {
      commitBoard(boardRef.current, true)
    }
  }

  const handlePointerCancel = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragRef.current
    dragRef.current = null
    setDragging(null)
    setDraggingId(null)
    const viewport = viewportRef.current
    if (viewport?.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId)
    }
    if (drag?.moved) {
      commitBoard(boardRef.current, true)
    }
  }

  const handleArrange = () => {
    commitBoard(
      arrangeCards(boardRef.current, projectRef.current.shots),
      true,
    )
    onNotice('已按镜头顺序整理卡片。')
  }

  const handleComplete = () => {
    const ensured = ensureBoard(
      boardRef.current,
      projectRef.current.shots,
    )
    if (!ensured.changed) {
      onNotice('所有镜头都已有卡片。')
      return
    }
    commitBoard(ensured.board, true)
    onNotice('已补全缺少的镜头卡片。')
  }

  const handleAddGroup = () => {
    const viewport = viewportRef.current
    if (!viewport) return
    const center = viewportCenter(
      boardRef.current,
      viewport.clientWidth,
      viewport.clientHeight,
    )
    const id = crypto.randomUUID()
    const group: BoardGroup = {
      id,
      title: `场景 ${boardRef.current.groups.length + 1}`,
      color:
        GROUP_COLORS[
          boardRef.current.groups.length % GROUP_COLORS.length
        ],
      x: center.x - 300,
      y: center.y - 200,
      width: 600,
      height: 400,
    }
    commitBoard(
      {
        ...boardRef.current,
        groups: [...boardRef.current.groups, group],
      },
      true,
    )
    setSelected({ type: 'group', id })
  }

  const handleAddAnnotation = () => {
    const text = window.prompt('批注内容')
    if (!text || !text.trim()) return
    const viewport = viewportRef.current
    if (!viewport) return
    const center = viewportCenter(
      boardRef.current,
      viewport.clientWidth,
      viewport.clientHeight,
    )
    const id = crypto.randomUUID()
    const annotation: BoardAnnotation = {
      id,
      x: center.x - 110,
      y: center.y - 48,
      text: text.trim(),
      color: '#fbbf24',
    }
    commitBoard(
      {
        ...boardRef.current,
        annotations: [
          ...boardRef.current.annotations,
          annotation,
        ],
      },
      true,
    )
    setSelected({ type: 'annotation', id })
  }

  const handleRenameGroup = (group: BoardGroup) => {
    const title = window.prompt('场景名称', group.title)
    if (title === null) return
    const trimmed = title.trim()
    if (!trimmed || trimmed === group.title) return
    commitBoard(
      {
        ...boardRef.current,
        groups: boardRef.current.groups.map((item) =>
          item.id === group.id ? { ...item, title: trimmed } : item,
        ),
      },
      true,
    )
  }

  const handleEditAnnotation = (annotation: BoardAnnotation) => {
    const text = window.prompt('批注内容', annotation.text)
    if (text === null) return
    const trimmed = text.trim()
    if (!trimmed) {
      commitBoard(
        {
          ...boardRef.current,
          annotations: boardRef.current.annotations.filter(
            (item) => item.id !== annotation.id,
          ),
        },
        true,
      )
      return
    }
    commitBoard(
      {
        ...boardRef.current,
        annotations: boardRef.current.annotations.map((item) =>
          item.id === annotation.id ? { ...item, text: trimmed } : item,
        ),
      },
      true,
    )
  }

  const handleDeleteGroup = (id: string) => {
    commitBoard(
      {
        ...boardRef.current,
        groups: boardRef.current.groups.filter(
          (group) => group.id !== id,
        ),
      },
      true,
    )
    if (selected?.type === 'group' && selected.id === id) {
      setSelected(null)
    }
  }

  return (
    <div className="board-view">
      <header className="board-toolbar">
        <div className="board-toolbar-left">
          <button type="button" className="back-button" onClick={onBack}>
            <ArrowLeft size={13} weight="regular" />
            拉片台
          </button>
          <div className="board-title">
            <span className="workspace-kicker">STORYBOARD / 02</span>
            <strong>{project.name}</strong>
            <span>{project.shots.length} 镜 · {board.cards.length} 卡 · 右键更多操作</span>
          </div>
        </div>

        <div className="board-actions">
          <div className="action-group">
            <button
              type="button"
              className="icon-action"
              onClick={handleUndo}
              disabled={historyState.undo === 0}
              title="撤销 (Ctrl+Z)"
              aria-label="撤销"
            >
              <ArrowUUpLeft size={14} weight="regular" />
            </button>
            <button
              type="button"
              className="icon-action"
              onClick={handleRedo}
              disabled={historyState.redo === 0}
              title="重做 (Ctrl+Shift+Z)"
              aria-label="重做"
            >
              <ArrowUUpRight size={14} weight="regular" />
            </button>
          </div>
          <div className="action-group">
            <button type="button" className="secondary-button compact" onClick={handleComplete} title="把还没上墙的镜头补成卡片（Ctrl+Z 可撤销）">
              <CheckSquare size={13} weight="regular" />
              补全卡片
            </button>
            <button type="button" className="secondary-button compact" onClick={handleArrange} title="按镜头顺序把卡片重新排成网格">
              <GridFour size={13} weight="regular" />
              整理卡片
            </button>
            <button type="button" className="secondary-button compact" onClick={handleAddGroup} title="新建场景组：拖住组头可以连同组内卡片一起移动">
              <SquaresFour size={13} weight="regular" />
              场景组
            </button>
            <button
              type="button"
              className={`secondary-button compact${linkMode ? ' is-active' : ''}`}
              onClick={() => {
                setLinkMode((value) => !value)
                setLinkSourceId(null)
              }}
              title="连线模式：先点起点卡片，再点终点卡片，Esc 退出"
            >
              <LinkSimple size={13} weight="regular" />
              连线
            </button>
            <button type="button" className="secondary-button compact" onClick={handleAddAnnotation} title="在画布中间添加一条文字批注">
              <NotePencil size={13} weight="regular" />
              批注
            </button>
          </div>
          <span className="board-zoom">
            <button
              type="button"
              onClick={() => zoomAt(0.8)}
              disabled={board.zoom <= MIN_BOARD_ZOOM}
              aria-label="缩小"
            >
              <Minus size={12} weight="bold" />
            </button>
            <span>{Math.round(board.zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => zoomAt(1.25)}
              disabled={board.zoom >= MAX_BOARD_ZOOM}
              aria-label="放大"
            >
              <Plus size={12} weight="bold" />
            </button>
            <button type="button" onClick={handleFit}>
              适应
            </button>
          </span>
        </div>
      </header>

      <div
        ref={viewportRef}
        className={`board-viewport${
          dragging ? ` drag-${dragging}` : ''
        }${linkMode ? ' link-mode' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={handleContextMenu}
        onDragStart={(event) => event.preventDefault()}
      >
        <div
          className="board-world"
          style={{
            transform: `translate(${board.panX}px, ${board.panY}px) scale(${board.zoom})`,
          }}
        >
          {board.groups.map((group) => (
            <div
              key={group.id}
              data-group-id={group.id}
              className={`board-group${
                selected?.type === 'group' &&
                selected.id === group.id
                  ? ' selected'
                  : ''
              }`}
              style={{
                left: group.x,
                top: group.y,
                width: group.width,
                height: group.height,
                borderColor: group.color,
                background: `${group.color}12`,
              }}
            >
              <div
                className="board-group-head"
                onDoubleClick={(event) => {
                  event.stopPropagation()
                  handleRenameGroup(group)
                }}
              >
                <span style={{ color: group.color }}>
                  {group.title}
                </span>
                <button
                  type="button"
                  title="删除场景组"
                  onPointerDown={(event) =>
                    event.stopPropagation()
                  }
                  onClick={(event) => {
                    event.stopPropagation()
                    handleDeleteGroup(group.id)
                  }}
                >
                  ×
                </button>
              </div>
              <div
                className="board-group-resize"
                data-resize-id={group.id}
              />
            </div>
          ))}

          <svg className="board-connections" width="1" height="1">
            <defs>
              <marker
                id="board-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="8"
                markerHeight="8"
                orient="auto-start-reverse"
                markerUnits="userSpaceOnUse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#a78bfa" />
              </marker>
            </defs>
            {board.connections.map((connection) => {
              const from = cardById.get(connection.fromCardId)
              const to = cardById.get(connection.toCardId)
              if (!from || !to) return null
              const x1 = from.x + CARD_WIDTH
              const y1 = from.y + CARD_HEIGHT / 2
              const x2 = to.x
              const y2 = to.y + CARD_HEIGHT / 2
              const bend = Math.max(40, Math.abs(x2 - x1) * 0.45)
              const path = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
              const isSelected =
                selected?.type === 'connection' &&
                selected.id === connection.id
              return (
                <g key={connection.id} data-connection-id={connection.id}>
                  <path
                    className="board-connection-hit"
                    d={path}
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      setSelected({
                        type: 'connection',
                        id: connection.id,
                      })
                    }}
                  />
                  <path
                    className={`board-connection${
                      isSelected ? ' selected' : ''
                    }`}
                    d={path}
                    markerEnd="url(#board-arrow)"
                  />
                  {connection.label ? (
                    <text
                      x={(x1 + x2) / 2}
                      y={(y1 + y2) / 2 - 10}
                      textAnchor="middle"
                      className={`board-connection-label${
                        isSelected ? ' selected' : ''
                      }`}
                    >
                      {connection.label}
                    </text>
                  ) : null}
                </g>
              )
            })}
          </svg>

          {board.cards.map((card) => {
            const shot = shotById.get(card.shotId)
            if (!shot) return null
            const index = shotIndexById.get(shot.id) ?? 0
            const isSelected =
              selected?.type === 'card' && selected.id === card.id
            const isLinkSource = linkSourceId === card.id
            return (
              <div
                key={card.id}
                data-card-id={card.id}
                className={`board-card${
                  isSelected ? ' selected' : ''
                }${isLinkSource ? ' link-source' : ''}${
                  draggingId === card.id ? ' is-dragging' : ''
                }`}
                style={{
                  left: card.x,
                  top: card.y,
                  width: CARD_WIDTH,
                  height: CARD_HEIGHT,
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation()
                  onOpenShot(shot.id)
                }}
              >
                <div className="board-card-frame">
                  {shot.representativeFramePath ? (
                    <img
                      src={mediaUrl(shot.representativeFramePath)}
                      alt=""
                      draggable={false}
                    />
                  ) : (
                    <div className="board-card-empty">无代表帧</div>
                  )}
                </div>
                <div className="board-card-meta">
                  <div className="board-card-row">
                    <span className="board-card-index">
                      镜 {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="board-card-tc">
                      {formatTimecode(shot.startFrame, rate)}
                    </span>
                  </div>
                  <div className="board-card-row">
                    <span>
                      {[shot.shotSize, shot.movement]
                        .filter(Boolean)
                        .join(' · ') || '未标'}
                    </span>
                    <span>
                      {shot.endFrame - shot.startFrame} 帧
                    </span>
                  </div>
                  {shot.note ? (
                    <div className="board-card-note">
                      {shot.note}
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })}

          {board.annotations.map((annotation) => {
            const isSelected =
              selected?.type === 'annotation' &&
              selected.id === annotation.id
            return (
              <div
                key={annotation.id}
                data-annotation-id={annotation.id}
                className={`board-annotation${
                  isSelected ? ' selected' : ''
                }`}
                style={{
                  left: annotation.x,
                  top: annotation.y,
                  borderColor: annotation.color,
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation()
                  handleEditAnnotation(annotation)
                }}
              >
                {annotation.text}
              </div>
            )
          })}
        </div>

        {board.cards.length === 0 ? (
          <div className="board-empty">
            <strong>还没有镜头卡片</strong>
            <span>
              回到拉片台自动切镜，或点击「补全卡片」。
            </span>
          </div>
        ) : null}

        {linkMode ? (
          <div className="board-link-hint">
            连线模式：
            {linkSourceId ? '选择终点' : '选择起点'}
            · Esc 退出
          </div>
        ) : null}

        <div className="board-hint">
          右键卡片 / 空白有更多操作 · 拖动卡片 · 滚轮缩放 · 拖动空白平移 · 双击卡片回拉片台
        </div>
      </div>

      {contextMenu
        ? createPortal(
            <div
              className="board-context-menu"
              data-context-menu
              style={{
                left: Math.min(contextMenu.x, window.innerWidth - 200),
                top: Math.min(contextMenu.y, window.innerHeight - 280),
              }}
            >
          {contextMenu.target?.type === 'card' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  const card = boardRef.current.cards.find(
                    (item) => item.id === contextMenu.target?.id,
                  )
                  closeContextMenu()
                  if (card) onOpenShot(card.shotId)
                }}
              >
                打开镜头
              </button>
              <button
                type="button"
                onClick={() => {
                  if (contextMenu.target?.type === 'card') {
                    setLinkMode(true)
                    setLinkSourceId(contextMenu.target.id)
                  }
                  closeContextMenu()
                }}
              >
                从这张卡连线
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (contextMenu.target?.type === 'card') {
                    removeItem(contextMenu.target)
                    onNotice('已从画布移除；重新进入分镜墙会按镜头自动补回。')
                  }
                  closeContextMenu()
                }}
              >
                从画布移除
              </button>
            </>
          ) : null}

          {contextMenu.target?.type === 'group' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (contextMenu.target?.type === 'group') {
                    renameGroup(contextMenu.target.id)
                  }
                  closeContextMenu()
                }}
              >
                重命名场景组
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (contextMenu.target?.type === 'group') {
                    removeItem(contextMenu.target)
                  }
                  closeContextMenu()
                }}
              >
                删除场景组
              </button>
            </>
          ) : null}

          {contextMenu.target?.type === 'connection' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (contextMenu.target?.type === 'connection') {
                    editConnectionLabel(contextMenu.target.id)
                  }
                  closeContextMenu()
                }}
              >
                编辑连线备注
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (contextMenu.target?.type === 'connection') {
                    removeItem(contextMenu.target)
                  }
                  closeContextMenu()
                }}
              >
                删除连线
              </button>
            </>
          ) : null}

          {contextMenu.target?.type === 'annotation' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (contextMenu.target?.type === 'annotation') {
                    editAnnotation(contextMenu.target.id)
                  }
                  closeContextMenu()
                }}
              >
                编辑批注
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (contextMenu.target?.type === 'annotation') {
                    removeItem(contextMenu.target)
                  }
                  closeContextMenu()
                }}
              >
                删除批注
              </button>
            </>
          ) : null}

          {!contextMenu.target ? (
            <>
              <button
                type="button"
                onClick={() => {
                  handleComplete()
                  closeContextMenu()
                }}
              >
                补全卡片
              </button>
              <button
                type="button"
                onClick={() => {
                  handleArrange()
                  closeContextMenu()
                }}
              >
                整理卡片
              </button>
              <button
                type="button"
                onClick={() => {
                  handleAddGroup()
                  closeContextMenu()
                }}
              >
                新建场景组
              </button>
              <button
                type="button"
                onClick={() => {
                  handleAddAnnotation()
                  closeContextMenu()
                }}
              >
                添加批注
              </button>
              <button
                type="button"
                onClick={() => {
                  handleFit()
                  closeContextMenu()
                }}
              >
                适应画布
              </button>
            </>
          ) : null}
            </div>,
            document.body,
          ) : null}
    </div>
  )
}
