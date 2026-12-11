import type { Board, BoardCard, Shot } from './types'

export const CARD_WIDTH = 220
export const CARD_HEIGHT = 184
export const MIN_BOARD_ZOOM = 0.3
export const MAX_BOARD_ZOOM = 2.5

const COLUMNS = 4
const GAP_X = 40
const GAP_Y = 44
const ORIGIN_X = 80
const ORIGIN_Y = 80

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function gridPosition(
  index: number,
  originX = ORIGIN_X,
  originY = ORIGIN_Y,
): { x: number; y: number } {
  return {
    x: originX + (index % COLUMNS) * (CARD_WIDTH + GAP_X),
    y: originY + Math.floor(index / COLUMNS) * (CARD_HEIGHT + GAP_Y),
  }
}

function createCard(shotId: string, x: number, y: number): BoardCard {
  return {
    id: crypto.randomUUID(),
    shotId,
    x,
    y,
  }
}

export function sanitizeBoard(
  board: Board,
  shots: Shot[],
): { board: Board; changed: boolean } {
  const shotIds = new Set(shots.map((shot) => shot.id))
  const cards = board.cards.filter((card) =>
    shotIds.has(card.shotId),
  )
  const cardIds = new Set(cards.map((card) => card.id))
  const connections = board.connections.filter(
    (connection) =>
      cardIds.has(connection.fromCardId) &&
      cardIds.has(connection.toCardId),
  )
  const changed =
    cards.length !== board.cards.length ||
    connections.length !== board.connections.length
  return {
    board: changed ? { ...board, cards, connections } : board,
    changed,
  }
}

export function ensureBoard(
  board: Board,
  shots: Shot[],
): { board: Board; changed: boolean } {
  const shotIds = new Set(shots.map((shot) => shot.id))
  const existingCards = board.cards.filter((card) =>
    shotIds.has(card.shotId),
  )
  const existingShotIds = new Set(
    existingCards.map((card) => card.shotId),
  )
  const missingShots = shots.filter(
    (shot) => !existingShotIds.has(shot.id),
  )

  if (
    existingCards.length === board.cards.length &&
    missingShots.length === 0
  ) {
    return { board, changed: false }
  }

  const baseY =
    existingCards.length > 0
      ? Math.max(
          ...existingCards.map((card) => card.y + CARD_HEIGHT),
        ) + GAP_Y
      : ORIGIN_Y

  const cards = [...existingCards]
  missingShots.forEach((shot, index) => {
    const position = gridPosition(index, ORIGIN_X, baseY)
    cards.push(createCard(shot.id, position.x, position.y))
  })

  const cardIds = new Set(cards.map((card) => card.id))
  const connections = board.connections.filter(
    (connection) =>
      cardIds.has(connection.fromCardId) &&
      cardIds.has(connection.toCardId),
  )

  return {
    board: { ...board, cards, connections },
    changed: true,
  }
}

export function arrangeCards(board: Board, shots: Shot[]): Board {
  const existingByShot = new Map(
    board.cards.map((card) => [card.shotId, card]),
  )

  const cards = shots.map((shot, index) => {
    const position = gridPosition(index)
    const existing = existingByShot.get(shot.id)
    if (existing) {
      return { ...existing, ...position }
    }
    return createCard(shot.id, position.x, position.y)
  })

  const cardIds = new Set(cards.map((card) => card.id))
  const connections = board.connections.filter(
    (connection) =>
      cardIds.has(connection.fromCardId) &&
      cardIds.has(connection.toCardId),
  )

  return { ...board, cards, connections }
}

export function boardBounds(board: Board) {
  const items = [
    ...board.cards.map((card) => ({
      x: card.x,
      y: card.y,
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
    })),
    ...board.groups.map((group) => ({
      x: group.x,
      y: group.y,
      width: group.width,
      height: group.height,
    })),
    ...board.annotations.map((annotation) => ({
      x: annotation.x,
      y: annotation.y,
      width: 220,
      height: 96,
    })),
  ]

  if (items.length === 0) return null

  const minX = Math.min(...items.map((item) => item.x))
  const minY = Math.min(...items.map((item) => item.y))
  const maxX = Math.max(
    ...items.map((item) => item.x + item.width),
  )
  const maxY = Math.max(
    ...items.map((item) => item.y + item.height),
  )

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  }
}

export function fitBoard(
  board: Board,
  viewportWidth: number,
  viewportHeight: number,
): { zoom: number; panX: number; panY: number } {
  const bounds = boardBounds(board)
  if (!bounds || viewportWidth <= 0 || viewportHeight <= 0) {
    return { zoom: 1, panX: 40, panY: 40 }
  }

  const padding = 64
  const zoom = clamp(
    Math.min(
      (viewportWidth - padding * 2) / bounds.width,
      (viewportHeight - padding * 2) / bounds.height,
    ),
    MIN_BOARD_ZOOM,
    1.2,
  )

  return {
    zoom,
    panX:
      (viewportWidth - bounds.width * zoom) / 2 -
      bounds.x * zoom,
    panY:
      (viewportHeight - bounds.height * zoom) / 2 -
      bounds.y * zoom,
  }
}

export function viewportCenter(
  board: Board,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  return {
    x: (viewportWidth / 2 - board.panX) / board.zoom,
    y: (viewportHeight / 2 - board.panY) / board.zoom,
  }
}
