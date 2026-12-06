// 皇家战棋核心规则、2.5D 棋盘几何、积分称号与三档人机 AI（纯逻辑，零 DOM 依赖）。

export type Side = 'red' | 'blue'
export type Difficulty = 'easy' | 'normal' | 'hard'
/** 0: 国王, 1: 将军, 2: 骑士, 3: 弓箭手, 4: 禁卫军, 5: 刺客 */
export type Level = 0 | 1 | 2 | 3 | 4 | 5
export type GameOutcome = 'win' | 'lose' | 'draw'

export interface Piece {
  color: Side
  level: Level
  open: boolean
  /** 0 朝左，1 朝右 */
  dir: 0 | 1
}

export type Cell = Piece | null
export type Board = Cell[][]

export interface BattleChessStats {
  credit: number
  wins: number
  losses: number
  draws: number
}

export type AiAction =
  | { kind: 'open'; r: number; c: number }
  | { kind: 'move'; fromR: number; fromC: number; toR: number; toC: number }

export interface OutcomeResult {
  over: boolean
  winner: Side | 'draw' | null
  reason: string
}

export const ROW = 6
export const MAX_TIME = 20
export const MAX_TIMEOUT = 3
export const MAX_NO_EAT = 30
export const STAGE_WIDTH = 1000
export const STAGE_HEIGHT = 650

export const LEVEL_NAMES: readonly string[] = ['国王', '将军', '骑士', '弓箭手', '禁卫军', '刺客']
export const LEVEL_STARS: readonly string[] = ['★★★★★★', '★★★★★', '★★★★', '★★★', '★★', '★']
/** 每方 18 枚棋子按等级 0..5 的数量 */
export const PIECE_COUNTS_PER_SIDE: readonly number[] = [1, 1, 2, 2, 4, 8]

export interface DifficultyConfig {
  id: Difficulty
  label: string
  subtitle: string
  aiName: string
  aiCredit: number
  winDelta: number
  loseDelta: number
}

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  easy: {
    id: 'easy',
    label: '简单',
    subtitle: '轻松上手 · 胜+10 / 负-10',
    aiName: '企鹅学徒',
    aiCredit: 60,
    winDelta: 10,
    loseDelta: -10,
  },
  normal: {
    id: 'normal',
    label: '普通',
    subtitle: '步步为营 · 胜+20 / 负-20',
    aiName: '皇家卫队长',
    aiCredit: 1800,
    winDelta: 20,
    loseDelta: -20,
  },
  hard: {
    id: 'hard',
    label: '困难',
    subtitle: '深算博弈 · 胜+30 / 负-20',
    aiName: '战棋大元帅',
    aiCredit: 38000,
    winDelta: 30,
    loseDelta: -20,
  },
}

export const TITLES: readonly { name: string; min: number; max: number }[] = [
  { name: '平民', min: 0, max: 40 },
  { name: '小农场主', min: 40, max: 100 },
  { name: '大农场主', min: 100, max: 200 },
  { name: '贵族', min: 200, max: 360 },
  { name: '小城主', min: 360, max: 760 },
  { name: '大城主', min: 760, max: 1400 },
  { name: '男爵', min: 1400, max: 2600 },
  { name: '子爵', min: 2600, max: 4400 },
  { name: '伯爵', min: 4400, max: 7600 },
  { name: '侯爵', min: 7600, max: 15000 },
  { name: '公爵', min: 15000, max: 33000 },
  { name: '国王', min: 33000, max: 65000 },
  { name: '教皇', min: 65000, max: Number.POSITIVE_INFINITY },
]

export function getTitle(credit: number): string {
  const safe = Math.max(0, Math.floor(credit))
  for (const t of TITLES) {
    if (safe >= t.min && safe < t.max) return t.name
  }
  return '教皇'
}

export function defaultStats(): BattleChessStats {
  return { credit: 0, wins: 0, losses: 0, draws: 0 }
}

export function parseStats(raw?: string): BattleChessStats {
  if (!raw) return defaultStats()
  try {
    const parsed = JSON.parse(raw) as Partial<BattleChessStats>
    return {
      credit: typeof parsed.credit === 'number' && Number.isFinite(parsed.credit) ? Math.max(0, Math.floor(parsed.credit)) : 0,
      wins: typeof parsed.wins === 'number' && Number.isFinite(parsed.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      losses: typeof parsed.losses === 'number' && Number.isFinite(parsed.losses) ? Math.max(0, Math.floor(parsed.losses)) : 0,
      draws: typeof parsed.draws === 'number' && Number.isFinite(parsed.draws) ? Math.max(0, Math.floor(parsed.draws)) : 0,
    }
  } catch {
    return defaultStats()
  }
}

export function settleStats(
  prev: BattleChessStats,
  difficulty: Difficulty,
  outcome: GameOutcome,
): { next: BattleChessStats; delta: number } {
  const cfg = DIFFICULTIES[difficulty]
  const rawDelta = outcome === 'win' ? cfg.winDelta : outcome === 'lose' ? cfg.loseDelta : 0
  const nextCredit = Math.max(0, prev.credit + rawDelta)
  const actualDelta = nextCredit - prev.credit
  return {
    next: {
      credit: nextCredit,
      wins: prev.wins + (outcome === 'win' ? 1 : 0),
      losses: prev.losses + (outcome === 'lose' ? 1 : 0),
      draws: prev.draws + (outcome === 'draw' ? 1 : 0),
    },
    delta: actualDelta,
  }
}

export function opposite(side: Side): Side {
  return side === 'red' ? 'blue' : 'red'
}

/**
 * 吃子规则：高吃低及同级互吃，但刺客(5)能吃国王(0)，国王(0)不能吃刺客(5)。
 */
export function canEat(attacker: Level, defender: Level): boolean {
  if (attacker === 0 && defender === 5) return false
  if (attacker === 5 && defender === 0) return true
  return attacker <= defender
}

/** 2.5D 透视棋盘坐标（沿用原版 BattleChess 投影参数 + (200, -50) 偏移） */
const OX = 200
const OY = -50

const RAW_CHESSBOARD: readonly (readonly [number, number][])[] = [
  [[79, 209], [153, 209], [226, 209], [300, 209], [373, 210], [446, 210], [520, 210]],
  [[71, 260], [147, 260], [223, 260], [300, 260], [376, 260], [452, 260], [528, 260]],
  [[61, 314], [141, 314], [220, 314], [300, 314], [379, 314], [458, 314], [538, 314]],
  [[51, 373], [134, 373], [217, 373], [300, 373], [382, 373], [465, 373], [548, 373]],
  [[40, 437], [127, 437], [213, 437], [300, 437], [386, 437], [472, 437], [559, 437]],
  [[28, 507], [118, 507], [209, 507], [300, 507], [390, 507], [481, 507], [571, 507]],
  [[15, 585], [110, 585], [205, 585], [300, 585], [395, 585], [490, 585], [585, 585]],
]

const RAW_CHESS_POS: readonly (readonly [number, number][])[] = [
  [[52, 124], [127, 124], [200, 124], [275, 124], [348, 124], [424, 124]],
  [[41, 169], [118, 169], [195, 169], [273, 169], [349, 169], [426, 169]],
  [[28, 218], [109, 218], [189, 218], [270, 218], [350, 218], [430, 218]],
  [[15, 275], [100, 275], [184, 275], [267, 275], [351, 275], [436, 275]],
  [[0, 336], [90, 336], [177, 336], [265, 336], [353, 336], [441, 336]],
  [[-15, 404], [77, 404], [170, 404], [262, 404], [355, 404], [448, 404]],
]

export const CHESSBOARD: readonly (readonly [number, number][])[] = RAW_CHESSBOARD.map((row) =>
  row.map(([x, y]) => [x + OX, y + OY] as [number, number]),
)

export const CHESS_POS: readonly (readonly [number, number][])[] = RAW_CHESS_POS.map((row) =>
  row.map(([x, y]) => [x + OX, y + OY] as [number, number]),
)

export const CHESS_SIZE: readonly number[] = [124, 132, 140, 148, 156, 164]

export const BOARD_BORDER: readonly [number, number][] = [
  [69 + OX, 199 + OY],
  [0 + OX, 600 + OY],
  [600 + OX, 600 + OY],
  [530 + OX, 200 + OY],
]

export function cellPolygon(r: number, c: number): readonly [number, number][] {
  return [CHESSBOARD[r][c], CHESSBOARD[r + 1][c], CHESSBOARD[r + 1][c + 1], CHESSBOARD[r][c + 1]]
}

export function pointInPolygon(x: number, y: number, poly: readonly [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

export function findCellAt(x: number, y: number): [number, number] | null {
  for (let r = 0; r < ROW; r++) {
    for (let c = 0; c < ROW; c++) {
      if (pointInPolygon(x, y, cellPolygon(r, c))) return [r, c]
    }
  }
  return null
}

export function createBoard(rng: () => number = Math.random): Board {
  const pool: Piece[] = []
  for (let level = 0; level < PIECE_COUNTS_PER_SIDE.length; level++) {
    const count = PIECE_COUNTS_PER_SIDE[level]
    for (let i = 0; i < count; i++) {
      pool.push({ color: 'red', level: level as Level, open: false, dir: 0 })
      pool.push({ color: 'blue', level: level as Level, open: false, dir: 0 })
    }
  }
  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const board: Board = []
  for (let r = 0; r < ROW; r++) {
    board.push(pool.slice(r * ROW, (r + 1) * ROW))
  }
  return board
}

export function cloneBoard(board: Board): Board {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)))
}

const DIRS: readonly [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]

export function legalMoves(board: Board, r: number, c: number): [number, number][] {
  const piece = board[r]?.[c]
  if (!piece || !piece.open) return []
  const res: [number, number][] = []
  for (const [dr, dc] of DIRS) {
    const nr = r + dr
    const nc = c + dc
    if (nr < 0 || nr >= ROW || nc < 0 || nc >= ROW) continue
    const target = board[nr][nc]
    if (!target) {
      res.push([nr, nc])
    } else if (target.open && target.color !== piece.color && canEat(piece.level, target.level)) {
      res.push([nr, nc])
    }
  }
  return res
}

export function countPieces(board: Board): {
  red: number
  blue: number
  hidden: number
  redKing: boolean
  blueKing: boolean
} {
  let red = 0
  let blue = 0
  let hidden = 0
  let redKing = false
  let blueKing = false
  for (let r = 0; r < ROW; r++) {
    for (let c = 0; c < ROW; c++) {
      const p = board[r][c]
      if (!p) continue
      if (p.color === 'red') {
        red++
        if (p.level === 0) redKing = true
      } else {
        blue++
        if (p.level === 0) blueKing = true
      }
      if (!p.open) hidden++
    }
  }
  return { red, blue, hidden, redKing, blueKing }
}

export function hasAnyAction(board: Board, side: Side): boolean {
  for (let r = 0; r < ROW; r++) {
    for (let c = 0; c < ROW; c++) {
      const p = board[r][c]
      if (!p) continue
      if (!p.open) return true
      if (p.color === side && legalMoves(board, r, c).length > 0) return true
    }
  }
  return false
}

export function evaluateOutcome(state: {
  board: Board
  turn: Side
  timeout: Record<Side, number>
  noEat: number
}): OutcomeResult {
  const { red, blue, redKing, blueKing } = countPieces(state.board)
  if (red === 0) return { over: true, winner: 'blue', reason: '红方棋子已全部阵亡' }
  if (blue === 0) return { over: true, winner: 'red', reason: '蓝方棋子已全部阵亡' }

  // 最高等级棋子（国王）被吃掉，直接获胜
  if (!redKing && blueKing) return { over: true, winner: 'blue', reason: '红方国王被吃掉，蓝方直接获胜' }
  if (!blueKing && redKing) return { over: true, winner: 'red', reason: '蓝方国王被吃掉，红方直接获胜' }

  // 双方各剩 1 枚棋子时直接比较大小（同级判和，刺客胜国王）
  if (red === 1 && blue === 1) {
    let redPiece: Piece | null = null
    let bluePiece: Piece | null = null
    for (let r = 0; r < ROW; r++) {
      for (let c = 0; c < ROW; c++) {
        const p = state.board[r][c]
        if (!p) continue
        if (p.color === 'red') redPiece = p
        else bluePiece = p
      }
    }
    if (redPiece && bluePiece) {
      if (redPiece.level === bluePiece.level) {
        return { over: true, winner: 'draw', reason: `双方各剩一枚${LEVEL_NAMES[redPiece.level]}，势均力敌判和` }
      }
      if (canEat(redPiece.level, bluePiece.level)) {
        return { over: true, winner: 'red', reason: `残局决胜：${LEVEL_NAMES[redPiece.level]}压制${LEVEL_NAMES[bluePiece.level]}` }
      }
      return { over: true, winner: 'blue', reason: `残局决胜：${LEVEL_NAMES[bluePiece.level]}压制${LEVEL_NAMES[redPiece.level]}` }
    }
  }

  if (state.timeout.red >= MAX_TIMEOUT) return { over: true, winner: 'blue', reason: `红方累计超时 ${MAX_TIMEOUT} 次` }
  if (state.timeout.blue >= MAX_TIMEOUT) return { over: true, winner: 'red', reason: `蓝方累计超时 ${MAX_TIMEOUT} 次` }
  if (state.noEat >= MAX_NO_EAT) return { over: true, winner: 'draw', reason: `连续 ${MAX_NO_EAT} 步无吃子或翻牌，自动和棋` }

  if (!hasAnyAction(state.board, state.turn)) {
    const winner = opposite(state.turn)
    return { over: true, winner, reason: `${state.turn === 'red' ? '红方' : '蓝方'}无子可动` }
  }

  return { over: false, winner: null, reason: '' }
}

/** 在给定棋盘上原地应用移动，返回被吃掉的棋子（如有）。 */
export function applyMove(board: Board, fromR: number, fromC: number, toR: number, toC: number): Piece | null {
  const piece = board[fromR][fromC]!
  const captured = board[toR][toC]
  if (toC !== fromC) piece.dir = toC < fromC ? 0 : 1
  board[fromR][fromC] = null
  board[toR][toC] = piece
  return captured
}

// ======================= 三档人机 AI =======================

const BASE_VALUES: readonly number[] = [240, 78, 52, 36, 22, 18]

function pieceValue(level: Level, enemyKingAlive: boolean, enemyAssassinCount: number): number {
  let v = BASE_VALUES[level]
  if (level === 5 && enemyKingAlive) v = 64 // 吃国王即直接获胜，对方国王尚在时刺客价值极高
  if (level === 0 && enemyAssassinCount === 0) v = 280 // 对方刺客全灭，己方国王更安全
  return v
}

interface BoardContext {
  enemyKingAlive: boolean
  myKingAlive: boolean
  enemyAssassins: number
  myAssassins: number
  myTotal: number
  enemyTotal: number
  hiddenBySide: { red: number[]; blue: number[]; total: number }
}

function analyzeContext(board: Board, side: Side): BoardContext {
  let enemyKingAlive = false
  let myKingAlive = false
  let enemyAssassins = 0
  let myAssassins = 0
  let myTotal = 0
  let enemyTotal = 0
  const hiddenRed = [0, 0, 0, 0, 0, 0]
  const hiddenBlue = [0, 0, 0, 0, 0, 0]
  let hiddenTotal = 0

  for (let r = 0; r < ROW; r++) {
    for (let c = 0; c < ROW; c++) {
      const p = board[r][c]
      if (!p) continue
      if (p.color === side) {
        myTotal++
        if (p.level === 0) myKingAlive = true
        if (p.level === 5) myAssassins++
      } else {
        enemyTotal++
        if (p.level === 0) enemyKingAlive = true
        if (p.level === 5) enemyAssassins++
      }
      if (!p.open) {
        hiddenTotal++
        if (p.color === 'red') hiddenRed[p.level]++
        else hiddenBlue[p.level]++
      }
    }
  }
  return {
    enemyKingAlive,
    myKingAlive,
    enemyAssassins,
    myAssassins,
    myTotal,
    enemyTotal,
    hiddenBySide: { red: hiddenRed, blue: hiddenBlue, total: hiddenTotal },
  }
}

function isThreatenedAt(board: Board, r: number, c: number, myColor: Side, myLevel: Level): boolean {
  for (const [dr, dc] of DIRS) {
    const nr = r + dr
    const nc = c + dc
    if (nr < 0 || nr >= ROW || nc < 0 || nc >= ROW) continue
    const adj = board[nr][nc]
    if (adj && adj.open && adj.color !== myColor && canEat(adj.level, myLevel)) return true
  }
  return false
}

function allActions(board: Board, side: Side): AiAction[] {
  const actions: AiAction[] = []
  for (let r = 0; r < ROW; r++) {
    for (let c = 0; c < ROW; c++) {
      const p = board[r][c]
      if (!p) continue
      if (!p.open) {
        actions.push({ kind: 'open', r, c })
      } else if (p.color === side) {
        for (const [nr, nc] of legalMoves(board, r, c)) {
          actions.push({ kind: 'move', fromR: r, fromC: c, toR: nr, toC: nc })
        }
      }
    }
  }
  return actions
}

/** 评估棋盘对 `side` 的静态优势分（仅使用合法可见信息：明棋位置 + 双方剩余总棋子数） */
function evaluateBoard(board: Board, side: Side): number {
  const enemy = opposite(side)
  const ctx = analyzeContext(board, side)
  if (ctx.enemyTotal === 0 || (!ctx.enemyKingAlive && ctx.myKingAlive)) return 10000
  if (ctx.myTotal === 0 || (!ctx.myKingAlive && ctx.enemyKingAlive)) return -10000

  let score = (ctx.myTotal - ctx.enemyTotal) * 28

  const myOpen: { r: number; c: number; level: Level; val: number }[] = []
  const enemyOpen: { r: number; c: number; level: Level; val: number }[] = []

  for (let r = 0; r < ROW; r++) {
    for (let c = 0; c < ROW; c++) {
      const p = board[r][c]
      if (!p || !p.open) continue
      if (p.color === side) {
        const val = pieceValue(p.level, ctx.enemyKingAlive, ctx.enemyAssassins)
        myOpen.push({ r, c, level: p.level, val })
        score += val
        if (isThreatenedAt(board, r, c, side, p.level)) {
          // 己方国王被威胁等于一步判负风险，必须最高优先级脱险或反杀威胁者
          score -= p.level === 0 ? 1800 : val * 0.48
        }
      } else {
        const val = pieceValue(p.level, ctx.myKingAlive, ctx.myAssassins)
        enemyOpen.push({ r, c, level: p.level, val })
        score -= val
        if (isThreatenedAt(board, r, c, enemy, p.level)) {
          score += p.level === 0 ? 900 : val * 0.35
        }
      }
    }
  }

  // 追击/躲避距离启发：能吃的子越近越好，被克制的大子离天敌越远越好
  for (const m of myOpen) {
    let bestPrey = 99
    let nearestThreat = 99
    for (const e of enemyOpen) {
      const dist = Math.abs(m.r - e.r) + Math.abs(m.c - e.c)
      if (canEat(m.level, e.level) && !canEat(e.level, m.level)) {
        if (dist < bestPrey) bestPrey = dist
      } else if (canEat(e.level, m.level) && !canEat(m.level, e.level)) {
        if (dist < nearestThreat) nearestThreat = dist
      }
    }
    if (bestPrey < 99) score += (10 - bestPrey) * (m.level === 5 ? 2.4 : 1.3)
    if (nearestThreat <= 2) score -= (3 - nearestThreat) * (m.val * 0.14)
  }

  return score
}

/** 评估翻开 (r, c) 的期望收益（不偷看底牌，仅基于场上合法可见的相邻明棋与暗子总数估算） */
function scoreFlip(board: Board, r: number, c: number, side: Side, ctx: BoardContext, noEat: number): number {
  let score = 14
  // 周围敌方高阶明棋多 -> 翻出己方子容易白给；周围有己方大子 -> 翻出敌子能立刻吃掉
  for (const [dr, dc] of DIRS) {
    const nr = r + dr
    const nc = c + dc
    if (nr < 0 || nr >= ROW || nc < 0 || nc >= ROW) continue
    const adj = board[nr][nc]
    if (!adj || !adj.open) continue
    if (adj.color !== side) {
      // 敌方大子在旁边，翻开风险高（除非是敌方国王被刺客威胁，但概率低）
      const threat = adj.level <= 2 ? 12 - adj.level * 3 : 4
      score -= threat
    } else {
      // 己方强子守在旁边，翻出敌方子正好可以压制
      const guard = adj.level <= 2 ? 7 - adj.level * 1.5 : 2
      score += guard
    }
  }
  // 中心格更有主动权
  const centerDist = Math.abs(r - 2.5) + Math.abs(c - 2.5)
  score += (5 - centerDist) * 0.8
  // 快要 30 步和棋时鼓励翻牌破局
  if (noEat >= 18 && ctx.myTotal >= ctx.enemyTotal) score += 16
  // 开局阶段鼓励多翻牌展开局面
  if (ctx.hiddenBySide.total > 26) score += 8
  return score
}

function minimaxMove(
  board: Board,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  aiSide: Side,
): number {
  const turn = maximizing ? aiSide : opposite(aiSide)
  const counts = countPieces(board)
  const aiKing = aiSide === 'red' ? counts.redKing : counts.blueKing
  const enemyKing = aiSide === 'red' ? counts.blueKing : counts.redKing
  if (!enemyKing && aiKing) return 10000 + depth * 10
  if (!aiKing && enemyKing) return -10000 - depth * 10
  if (depth === 0 || counts.red === 0 || counts.blue === 0) {
    return evaluateBoard(board, aiSide)
  }

  // 搜索层只展开明棋移动（不偷看未翻开暗子），若无明棋可走则返回静态评估
  const moves: { fromR: number; fromC: number; toR: number; toC: number; cap: boolean }[] = []
  for (let r = 0; r < ROW; r++) {
    for (let c = 0; c < ROW; c++) {
      const p = board[r][c]
      if (!p || !p.open || p.color !== turn) continue
      for (const [nr, nc] of legalMoves(board, r, c)) {
        moves.push({ fromR: r, fromC: c, toR: nr, toC: nc, cap: board[nr][nc] !== null })
      }
    }
  }
  if (moves.length === 0) return evaluateBoard(board, aiSide)
  // 吃子优先排序以提升剪枝效率
  moves.sort((a, b) => Number(b.cap) - Number(a.cap))

  if (maximizing) {
    let best = -Infinity
    for (const m of moves) {
      const next = cloneBoard(board)
      applyMove(next, m.fromR, m.fromC, m.toR, m.toC)
      const val = minimaxMove(next, depth - 1, alpha, beta, false, aiSide)
      if (val > best) best = val
      if (best > alpha) alpha = best
      if (beta <= alpha) break
    }
    return best
  } else {
    let best = Infinity
    for (const m of moves) {
      const next = cloneBoard(board)
      applyMove(next, m.fromR, m.fromC, m.toR, m.toC)
      const val = minimaxMove(next, depth - 1, alpha, beta, true, aiSide)
      if (val < best) best = val
      if (best < beta) beta = best
      if (beta <= alpha) break
    }
    return best
  }
}

export function chooseAiMove(
  board: Board,
  aiSide: Side,
  difficulty: Difficulty,
  noEat: number,
  rng: () => number = Math.random,
): AiAction | null {
  const actions = allActions(board, aiSide)
  if (actions.length === 0) return null

  const ctx = analyzeContext(board, aiSide)

  if (difficulty === 'easy') {
    const captures = actions.filter((a) => a.kind === 'move' && board[a.toR][a.toC] !== null)
    if (captures.length > 0 && rng() < 0.55) {
      return captures[Math.floor(rng() * captures.length)]
    }
    // 避开极端自杀（国王撞到刺客旁边）
    const safe = actions.filter((a) => {
      if (a.kind !== 'move') return true
      const p = board[a.fromR][a.fromC]!
      if (p.level !== 0) return true
      const next = cloneBoard(board)
      applyMove(next, a.fromR, a.fromC, a.toR, a.toC)
      return !isThreatenedAt(next, a.toR, a.toC, aiSide, p.level)
    })
    const pool = safe.length > 0 ? safe : actions
    return pool[Math.floor(rng() * pool.length)]
  }

  const baseEval = evaluateBoard(board, aiSide)
  let bestScore = -Infinity
  let bestActions: AiAction[] = []

  for (const act of actions) {
    let score: number
    if (act.kind === 'open') {
      score = baseEval + scoreFlip(board, act.r, act.c, aiSide, ctx, noEat)
    } else {
      const piece = board[act.fromR][act.fromC]!
      const target = board[act.toR][act.toC]
      const next = cloneBoard(board)
      applyMove(next, act.fromR, act.fromC, act.toR, act.toC)

      if (difficulty === 'normal') {
        score = evaluateBoard(next, aiSide)
        if (target) {
          score += pieceValue(target.level, ctx.enemyKingAlive, ctx.enemyAssassins) * 0.45
          // 吃后若立刻被反吃，扣去己方棋子损失
          if (isThreatenedAt(next, act.toR, act.toC, aiSide, piece.level)) {
            score -= pieceValue(piece.level, ctx.enemyKingAlive, ctx.enemyAssassins) * 0.72
          }
        } else if (isThreatenedAt(next, act.toR, act.toC, aiSide, piece.level)) {
          score -= pieceValue(piece.level, ctx.enemyKingAlive, ctx.enemyAssassins) * 0.85
        }
        // 微微加一点扰动，让普通难度下法多样不死板
        score += (rng() - 0.5) * 6
      } else {
        // 困难难度：深度 2~3 层 Alpha-Beta 搜索（残局步数少时自动加深到 3 层）
        const searchDepth = ctx.hiddenBySide.total <= 6 && actions.length <= 16 ? 3 : 2
        score = minimaxMove(next, searchDepth - 1, -Infinity, Infinity, false, aiSide)
        if (target) {
          score += 10 // 同等局面偏好主动吃子推进节奏
        } else if (noEat >= 22 && ctx.myTotal > ctx.enemyTotal) {
          score -= 12 // 优势局逼近 30 步和棋时抑制无效走子
        }
        score += (rng() - 0.5) * 1.5
      }
    }

    if (score > bestScore + 1e-6) {
      bestScore = score
      bestActions = [act]
    } else if (Math.abs(score - bestScore) <= 1e-6) {
      bestActions.push(act)
    }
  }

  return bestActions[Math.floor(rng() * bestActions.length)] ?? actions[0]
}
