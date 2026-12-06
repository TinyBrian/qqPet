import {
  BOARD_BORDER,
  CHESS_POS,
  CHESS_SIZE,
  DIFFICULTIES,
  LEVEL_NAMES,
  LEVEL_STARS,
  MAX_NO_EAT,
  MAX_TIME,
  PIECE_COUNTS_PER_SIDE,
  ROW,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  applyMove,
  cellPolygon,
  chooseAiMove,
  countPieces,
  createBoard,
  evaluateOutcome,
  findCellAt,
  getTitle,
  legalMoves,
  opposite,
  parseStats,
  settleStats,
  type BattleChessStats,
  type Board,
  type Difficulty,
  type GameOutcome,
  type Piece,
  type Side,
} from '../../shared/battlechess'
import { info, save, update } from '../pet/store'
import { openBox } from './box'
import './css/battlechess.css'
import { button, div } from './dom'

const ASSET_BASE = 'pet/battlechess/'

const COLORS = {
  border: '#FFD04B',
  board1: '#AA8FC3',
  board2: '#FFFFFF',
  hover: '#22EE22',
  select: '#FF9900',
  next: '#B0E2FF',
  capture: '#FFBEAD',
  lastStep: '#9AFF9A',
  lastFrom: '#D6F5D6',
  timeText: '#CD4F39',
  redText: '#D93829',
  blueText: '#1D6FD1',
}

interface Images {
  bg: HTMLImageElement
  chess: HTMLImageElement
  unopen: HTMLImageElement
  headRed: HTMLImageElement
  headBlue: HTMLImageElement
  time: HTMLImageElement
}

interface MoveAnim {
  piece: Piece
  fromX: number
  fromY: number
  fromSize: number
  toX: number
  toY: number
  toSize: number
  targetR: number
  targetC: number
  start: number
  duration: number
}

let open = false
let cachedImages: Promise<Images> | null = null

function loadImage(name: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load ${ASSET_BASE}${name}`))
    img.src = `${ASSET_BASE}${name}`
  })
}

function loadImages(): Promise<Images> {
  cachedImages ??= Promise.all([
    loadImage('bg.jpg'),
    loadImage('chess.png'),
    loadImage('unopen.png'),
    loadImage('head_red.png'),
    loadImage('head_blue.png'),
    loadImage('time.png'),
  ]).then(([bg, chess, unopen, headRed, headBlue, time]) => ({
    bg,
    chess,
    unopen,
    headRed,
    headBlue,
    time,
  }))
  return cachedImages
}

function loadStats(): BattleChessStats {
  return parseStats(save.saveJsonData.battlechess)
}

function persistStats(stats: BattleChessStats): void {
  update('saveJsonData', { battlechess: JSON.stringify(stats) })
}

function buildHelpPopover(): HTMLElement {
  const grid = div(
    'bc-help-grid',
    ...LEVEL_NAMES.map((name, lvl) => {
      const sprite = div('bc-help-sprite')
      sprite.style.backgroundPosition = `${-lvl * 34}px 0`
      return div(
        'bc-help-piece',
        sprite,
        div('', `${name} ×${PIECE_COUNTS_PER_SIDE[lvl]}`),
        div('bc-help-stars', LEVEL_STARS[lvl]),
      )
    }),
  )
  const list = document.createElement('ul')
  list.className = 'bc-help-list'
  for (const text of [
    '点击暗棋翻牌，或点击己方明棋移动一格 / 吃子。',
    '高星可吃低星及同星；刺客(1★)可吃国王(6★)，国王不可吃刺客。',
    '吃掉对方国王直接获胜（或吃光对方全部棋子）；残局各剩 1 子比大小。',
    `每步限时 ${MAX_TIME} 秒，累计超时 3 次判负；连续 ${MAX_NO_EAT} 步无吃子或翻牌判和。`,
  ]) {
    const li = document.createElement('li')
    li.textContent = text
    list.appendChild(li)
  }
  return div('bc-help-pop', div('bc-help-title', '皇家战棋 · 规则与等级克制'), grid, list)
}

/** 皇家战棋（人机对战）：原生 Canvas 实现，战绩持久化于 saveJsonData.battlechess。 */
export function openBattleChess(): void {
  if (open) return
  open = true

  let stats = loadStats()
  let imgs: Images | null = null
  let phase: 'start' | 'playing' | 'result' = 'start'
  let difficulty: Difficulty = 'normal'
  let board: Board = createBoard()
  let myColor: Side = 'red'
  let aiColor: Side = 'blue'
  let turn: Side = 'red'
  let selected: [number, number] | null = null
  let nextMoves: [number, number][] = []
  let hoverCell: [number, number] | null = null
  let lastStep: [number, number] | null = null
  let lastFrom: [number, number] | null = null
  let timeoutCount: Record<Side, number> = { red: 0, blue: 0 }
  let noEat = 0
  let turnStartedAt = 0
  let anim: MoveAnim | null = null
  let aiTimer: ReturnType<typeof setTimeout> | undefined
  let rafId = 0
  let destroyed = false

  const canvas = document.createElement('canvas')
  canvas.className = 'bc-canvas'
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = STAGE_WIDTH * dpr
  canvas.height = STAGE_HEIGHT * dpr
  const ctx = canvas.getContext('2d')!

  const turnPill = div('bc-turn-pill')
  const topBar = div('bc-topbar', turnPill)

  const helpPop = buildHelpPopover()
  let helpPinned = false
  const helpBtn = button('bc-tool-btn', () => {
    helpPinned = !helpPinned
    helpPop.classList.toggle('show', helpPinned)
  }, '规则说明')
  helpBtn.addEventListener('mouseenter', () => helpPop.classList.add('show'))
  helpBtn.addEventListener('mouseleave', () => {
    if (!helpPinned) helpPop.classList.remove('show')
  })

  const backBtn = button('bc-tool-btn', () => {
    if (phase === 'playing') {
      showConfirm('返回主菜单', '当前对局尚未结束，返回主菜单将直接放弃本局（不计积分），确定继续吗？', () => {
        showStartScreen()
      })
    } else {
      showStartScreen()
    }
  }, '主菜单')
  const tools = div('bc-tools', helpBtn, backBtn)

  const giveupBtn = button('bc-giveup-btn', () => {
    if (phase !== 'playing') return
    const cfg = DIFFICULTIES[difficulty]
    showConfirm('确认认输', `认输将按本局失败结算（${cfg.loseDelta} 积分，最低 0 分），确定认输吗？`, () => {
      finishGame(aiColor, '你选择了认输')
    })
  })
  giveupBtn.title = '认输'
  const bottomBar = div('bc-bottom-bar', giveupBtn)

  // 开始界面
  const playerBadge = div('bc-player-badge')
  const shieldBody = div(
    'bc-shield-body',
    playerBadge,
    div('bc-rule-chain', '国王(6★) > 将军(5★) > 骑士(4★)'),
    div('bc-rule-chain', '弓箭手(3★) > 禁卫军(2★) > 刺客(1★)'),
    div('bc-rule-note', '吃掉对方国王直接获胜 · 刺客可克制国王 · 限时20秒/步'),
  )
  const diffRow = div(
    'bc-diff-row',
    ...(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => {
      const cfg = DIFFICULTIES[d]
      return button(
        `bc-diff-btn ${d}`,
        () => startMatch(d),
        div('bc-diff-title', `${cfg.label}模式`),
        div('bc-diff-sub', cfg.subtitle),
      )
    }),
  )
  const startScreen = div('bc-start', div('bc-start-art'), shieldBody, diffRow)

  // 结算浮层
  const resultReason = div('bc-result-reason')
  const resultDelta = div('bc-result-delta')
  const resultRank = div('bc-result-rank')
  const resultCard = div('bc-result-card', div('bc-result-text', resultReason, resultDelta, resultRank))
  const resultActions = div(
    'bc-result-actions',
    button('bc-action-btn', () => startMatch(difficulty), '再来一局'),
    button('bc-action-btn secondary', () => showStartScreen(), '返回菜单'),
  )
  const resultOverlay = div('bc-overlay', resultCard, resultActions)

  // 二次确认浮层
  const confirmTitle = div('bc-confirm-title')
  const confirmDesc = div('bc-confirm-desc')
  let confirmAction: (() => void) | null = null
  const confirmOverlay = div(
    'bc-overlay',
    div(
      'bc-confirm-box',
      confirmTitle,
      confirmDesc,
      div(
        'bc-confirm-actions',
        button('bc-action-btn', () => {
          const fn = confirmAction
          hideConfirm()
          fn?.()
        }, '确定'),
        button('bc-action-btn secondary', hideConfirm, '取消'),
      ),
    ),
  )

  const root = div('ui-battlechess', canvas, topBar, tools, bottomBar, startScreen, helpPop, resultOverlay, confirmOverlay)

  function showConfirm(title: string, desc: string, onOk: () => void): void {
    confirmTitle.textContent = title
    confirmDesc.textContent = desc
    confirmAction = onOk
    confirmOverlay.classList.add('show')
  }

  function hideConfirm(): void {
    confirmAction = null
    confirmOverlay.classList.remove('show')
  }

  function clearAiTimer(): void {
    if (aiTimer !== undefined) {
      clearTimeout(aiTimer)
      aiTimer = undefined
    }
  }

  function refreshStartBadge(): void {
    stats = loadStats()
    const title = getTitle(stats.credit)
    playerBadge.textContent = `${info.name} · ${title}（积分 ${stats.credit}）｜ ${stats.wins}胜 ${stats.losses}负 ${stats.draws}和`
  }

  function syncHud(): void {
    const inGame = phase === 'playing' || phase === 'result'
    startScreen.style.display = phase === 'start' ? '' : 'none'
    topBar.style.display = inGame ? '' : 'none'
    bottomBar.style.display = phase === 'playing' ? '' : 'none'
    backBtn.style.display = inGame ? '' : 'none'
    if (inGame) {
      const isMine = turn === myColor
      const sideText = turn === 'red' ? '红方' : '蓝方'
      const warn = noEat >= 15 ? ` · 距和棋还剩 ${Math.max(0, MAX_NO_EAT - noEat)} 步` : ''
      turnPill.textContent =
        phase === 'result'
          ? '本局已结束'
          : isMine
            ? `轮到你行动（${sideText}）${warn}`
            : `${DIFFICULTIES[difficulty].aiName}（${sideText}）思考中…${warn}`
      turnPill.className = `bc-turn-pill${isMine && phase === 'playing' ? ` mine ${myColor}` : ''}`
    }
  }

  function showStartScreen(): void {
    clearAiTimer()
    hideConfirm()
    resultOverlay.classList.remove('show')
    phase = 'start'
    selected = null
    nextMoves = []
    hoverCell = null
    anim = null
    refreshStartBadge()
    syncHud()
  }

  function startMatch(diff: Difficulty): void {
    clearAiTimer()
    hideConfirm()
    resultOverlay.classList.remove('show')
    helpPinned = false
    helpPop.classList.remove('show')
    difficulty = diff
    stats = loadStats()
    board = createBoard()
    myColor = Math.random() < 0.5 ? 'red' : 'blue'
    aiColor = opposite(myColor)
    turn = Math.random() < 0.5 ? 'red' : 'blue'
    selected = null
    nextMoves = []
    hoverCell = null
    lastStep = null
    lastFrom = null
    timeoutCount = { red: 0, blue: 0 }
    noEat = 0
    anim = null
    turnStartedAt = performance.now()
    phase = 'playing'
    syncHud()
    if (turn === aiColor) scheduleAiTurn()
  }

  function finishGame(winner: Side | 'draw', reason: string): void {
    if (phase !== 'playing') return
    clearAiTimer()
    hideConfirm()
    phase = 'result'
    selected = null
    nextMoves = []

    const outcome: GameOutcome = winner === 'draw' ? 'draw' : winner === myColor ? 'win' : 'lose'
    const oldTitle = getTitle(stats.credit)
    const settled = settleStats(stats, difficulty, outcome)
    stats = settled.next
    persistStats(stats)
    const newTitle = getTitle(stats.credit)

    resultCard.className = `bc-result-card ${outcome}`
    resultReason.textContent = reason
    if (settled.delta > 0) {
      resultDelta.textContent = `积分 +${settled.delta}`
      resultDelta.className = 'bc-result-delta plus'
    } else if (settled.delta < 0) {
      resultDelta.textContent = `积分 ${settled.delta}`
      resultDelta.className = 'bc-result-delta'
    } else {
      resultDelta.textContent = outcome === 'lose' && stats.credit === 0 ? '积分 0（已保底）' : '积分 +0'
      resultDelta.className = 'bc-result-delta zero'
    }
    const rankNote = newTitle !== oldTitle ? `称号变更：${oldTitle} → ${newTitle}` : `当前称号：${newTitle}（积分 ${stats.credit}）`
    resultRank.textContent = rankNote
    resultOverlay.classList.add('show')
    syncHud()
  }

  function afterTurn(): void {
    turn = opposite(turn)
    turnStartedAt = performance.now()
    const outcome = evaluateOutcome({ board, turn, timeout: timeoutCount, noEat })
    if (outcome.over && outcome.winner) {
      finishGame(outcome.winner, outcome.reason)
      return
    }
    syncHud()
    if (turn === aiColor) scheduleAiTurn()
  }

  function doOpen(r: number, c: number): void {
    const piece = board[r][c]
    if (!piece || piece.open) return
    piece.open = true
    noEat = 0
    lastFrom = null
    lastStep = [r, c]
    selected = null
    nextMoves = []
    afterTurn()
  }

  function doMove(fromR: number, fromC: number, toR: number, toC: number): void {
    const piece = board[fromR][fromC]
    if (!piece || !piece.open) return
    const [fromX, fromY] = CHESS_POS[fromR][fromC]
    const [toX, toY] = CHESS_POS[toR][toC]
    const captured = applyMove(board, fromR, fromC, toR, toC)
    anim = {
      piece,
      fromX,
      fromY,
      fromSize: CHESS_SIZE[fromR],
      toX,
      toY,
      toSize: CHESS_SIZE[toR],
      targetR: toR,
      targetC: toC,
      start: performance.now(),
      duration: 165,
    }
    noEat = captured ? 0 : noEat + 1
    lastFrom = [fromR, fromC]
    lastStep = [toR, toC]
    selected = null
    nextMoves = []
    afterTurn()
  }

  function scheduleAiTurn(): void {
    clearAiTimer()
    const delay = difficulty === 'easy' ? 480 : difficulty === 'normal' ? 560 : 620
    aiTimer = setTimeout(() => {
      aiTimer = undefined
      if (destroyed || phase !== 'playing' || turn !== aiColor) return
      const act = chooseAiMove(board, aiColor, difficulty, noEat)
      if (!act) {
        finishGame(myColor, '对手已无子可动')
        return
      }
      if (act.kind === 'open') doOpen(act.r, act.c)
      else doMove(act.fromR, act.fromC, act.toR, act.toC)
    }, delay)
  }

  function handleCellClick(r: number, c: number): void {
    if (phase !== 'playing' || turn !== myColor) return
    const clicked = board[r][c]

    if (selected) {
      const [sr, sc] = selected
      if (sr === r && sc === c) {
        selected = null
        nextMoves = []
        return
      }
      if (nextMoves.some(([nr, nc]) => nr === r && nc === c)) {
        doMove(sr, sc, r, c)
        return
      }
      selected = null
      nextMoves = []
    }

    if (!clicked) return
    if (!clicked.open) {
      doOpen(r, c)
    } else if (clicked.color === myColor) {
      selected = [r, c]
      nextMoves = legalMoves(board, r, c)
    }
  }

  function toStageCoords(e: PointerEvent | MouseEvent): [number, number] | null {
    if (e.target !== canvas) return null
    const cw = canvas.clientWidth || 800
    const ch = canvas.clientHeight || 520
    return [(e.offsetX / cw) * STAGE_WIDTH, (e.offsetY / ch) * STAGE_HEIGHT]
  }

  canvas.addEventListener('pointermove', (e) => {
    if (phase !== 'playing' || turn !== myColor) {
      hoverCell = null
      return
    }
    const pt = toStageCoords(e)
    hoverCell = pt ? findCellAt(pt[0], pt[1]) : null
  })

  canvas.addEventListener('pointerleave', () => {
    hoverCell = null
  })

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (helpPinned) {
      helpPinned = false
      helpPop.classList.remove('show')
    }
    const pt = toStageCoords(e)
    if (!pt) return
    const cell = findCellAt(pt[0], pt[1])
    if (cell) handleCellClick(cell[0], cell[1])
  })

  function drawPolygon(pts: readonly [number, number][], fill: string, stroke?: string, lineWidth = 1): void {
    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = lineWidth
      ctx.stroke()
    }
  }

  function fillRoundedRect(x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
    ctx.fill()
  }

  function drawHeadCard(
    img: HTMLImageElement,
    x: number,
    y: number,
    title: string,
    name: string,
    credit: number,
    caption: string,
    active: boolean,
  ): void {
    ctx.save()
    if (active) {
      ctx.shadowColor = 'rgba(255, 224, 102, 0.9)'
      ctx.shadowBlur = 14
    }
    ctx.drawImage(img, x, y, 200, 220)
    ctx.restore()

    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 18px "Microsoft YaHei", sans-serif'
    ctx.fillStyle = COLORS.timeText
    ctx.fillText(title, x + 100, y + 108, 126)

    ctx.textAlign = 'left'
    ctx.font = 'bold 14px "Microsoft YaHei", sans-serif'
    ctx.fillStyle = '#FFE44D'
    ctx.fillText('昵称:', x + 46, y + 143)
    ctx.fillText('积分:', x + 46, y + 168)
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(name, x + 86, y + 143, 86)
    ctx.fillText(String(credit), x + 86, y + 168, 86)

    // 底部阵营与剩余棋子提示胶囊
    ctx.fillStyle = 'rgba(20, 32, 54, 0.72)'
    fillRoundedRect(x + 18, y + 224, 164, 24, 12)
    ctx.textAlign = 'center'
    ctx.font = 'bold 12px "Microsoft YaHei", sans-serif'
    ctx.fillStyle = '#FFF7DE'
    ctx.fillText(caption, x + 100, y + 236)
    ctx.restore()
  }

  function drawPiece(piece: Piece, x: number, y: number, size: number, lift = 0): void {
    if (!imgs) return
    if (!piece.open) {
      ctx.drawImage(imgs.unopen, x, y, size, size)
      return
    }
    const spriteSize = imgs.chess.naturalWidth / 6
    const sx = piece.level * spriteSize
    const sy = piece.color === 'red' ? 0 : spriteSize
    if (lift > 0) {
      ctx.save()
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
      ctx.beginPath()
      ctx.ellipse(x + size / 2, y + size * 0.83, size * 0.28, size * 0.1, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    if (piece.dir === 1) {
      ctx.save()
      ctx.translate(x + size, y - lift)
      ctx.scale(-1, 1)
      ctx.drawImage(imgs.chess, sx, sy, spriteSize, spriteSize, 0, 0, size, size)
      ctx.restore()
    } else {
      ctx.drawImage(imgs.chess, sx, sy, spriteSize, spriteSize, x, y - lift, size, size)
    }
  }

  function drawTimer(now: number): void {
    if (!imgs || phase !== 'playing') return
    const elapsed = (now - turnStartedAt) / 1000
    if (turn === myColor && elapsed >= MAX_TIME) {
      timeoutCount[myColor] += 1
      turnStartedAt = now
      const outcome = evaluateOutcome({ board, turn, timeout: timeoutCount, noEat })
      if (outcome.over && outcome.winner) {
        finishGame(outcome.winner, outcome.reason)
        return
      }
    }
    const left = Math.max(0, Math.ceil(MAX_TIME - (now - turnStartedAt) / 1000))
    const tx = turn === myColor ? 45 : 805
    const ty = 315
    ctx.drawImage(imgs.time, tx, ty, 150, 100)

    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 13px "Microsoft YaHei", sans-serif'
    ctx.fillStyle = COLORS.timeText
    ctx.fillText(turn === myColor ? `你已超时 ${timeoutCount[myColor]} 次` : '对手思考中…', tx + 75, ty + 28)

    ctx.font = 'bold 38px Calibri, Arial, sans-serif'
    ctx.fillStyle = turn === 'red' ? COLORS.redText : COLORS.blueText
    if (turn === myColor && left <= 5 && Math.floor(now / 250) % 2 === 0) {
      ctx.fillStyle = '#FF2200'
    }
    ctx.fillText(String(left), tx + 75, ty + 67)
    ctx.restore()
  }

  function render(now: number): void {
    if (destroyed) return
    rafId = requestAnimationFrame(render)
    if (!imgs || phase === 'start') return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT)
    const bgW = imgs.bg.naturalWidth
    const bgH = Math.min(imgs.bg.naturalHeight, Math.round((bgW * STAGE_HEIGHT) / STAGE_WIDTH))
    ctx.drawImage(imgs.bg, 0, 0, bgW, bgH, 0, 0, STAGE_WIDTH, STAGE_HEIGHT)

    // 棋盘金色边框
    drawPolygon(BOARD_BORDER, COLORS.border)

    // 双方头像框
    const counts = countPieces(board)
    const aiCfg = DIFFICULTIES[difficulty]
    drawHeadCard(
      myColor === 'red' ? imgs.headRed : imgs.headBlue,
      20,
      50,
      getTitle(stats.credit),
      info.name,
      stats.credit,
      `我方(${myColor === 'red' ? '红' : '蓝'}) · 剩 ${counts[myColor]} 子`,
      phase === 'playing' && turn === myColor,
    )
    drawHeadCard(
      aiColor === 'red' ? imgs.headRed : imgs.headBlue,
      780,
      50,
      getTitle(aiCfg.aiCredit),
      aiCfg.aiName,
      aiCfg.aiCredit,
      `对手(${aiColor === 'red' ? '红' : '蓝'}) · 剩 ${counts[aiColor]} 子`,
      phase === 'playing' && turn === aiColor,
    )

    // 倒计时
    drawTimer(now)

    // 6x6 透视格子
    for (let r = 0; r < ROW; r++) {
      for (let c = 0; c < ROW; c++) {
        let fill = (r + c) % 2 === 0 ? COLORS.board1 : COLORS.board2
        if (lastFrom && lastFrom[0] === r && lastFrom[1] === c) fill = COLORS.lastFrom
        if (lastStep && lastStep[0] === r && lastStep[1] === c) fill = COLORS.lastStep
        const isNext = nextMoves.some(([nr, nc]) => nr === r && nc === c)
        if (isNext) fill = board[r][c] ? COLORS.capture : COLORS.next
        if (selected && selected[0] === r && selected[1] === c) fill = COLORS.select
        else if (hoverCell && hoverCell[0] === r && hoverCell[1] === c && phase === 'playing' && turn === myColor) {
          fill = COLORS.hover
        }
        drawPolygon(cellPolygon(r, c), fill, isNext && board[r][c] ? '#E04832' : undefined, 2)
      }
    }

    // 检查滑行动画进度
    let activeAnim: MoveAnim | null = anim
    let animT = 1
    if (activeAnim) {
      animT = Math.min(1, (now - activeAnim.start) / activeAnim.duration)
      if (animT >= 1) {
        anim = null
        activeAnim = null
      }
    }

    // 由上至下绘制棋子保持 2.5D 遮挡关系
    for (let r = 0; r < ROW; r++) {
      for (let c = 0; c < ROW; c++) {
        const piece = board[r][c]
        if (!piece) continue
        if (activeAnim && activeAnim.targetR === r && activeAnim.targetC === c) continue
        const [px, py] = CHESS_POS[r][c]
        const lift = selected && selected[0] === r && selected[1] === c ? 7 : 0
        drawPiece(piece, px, py, CHESS_SIZE[r], lift)
      }
    }

    if (activeAnim) {
      const ease = 1 - (1 - animT) * (1 - animT)
      const x = activeAnim.fromX + (activeAnim.toX - activeAnim.fromX) * ease
      const y = activeAnim.fromY + (activeAnim.toY - activeAnim.fromY) * ease
      const size = activeAnim.fromSize + (activeAnim.toSize - activeAnim.fromSize) * ease
      drawPiece(activeAnim.piece, x, y, size, Math.sin(ease * Math.PI) * 10)
    }
  }

  refreshStartBadge()
  syncHud()
  window.qqpet.setFocusable(true)
  openBox(root, {
    onClose: () => {
      destroyed = true
      clearAiTimer()
      if (rafId) cancelAnimationFrame(rafId)
      window.qqpet.setFocusable(false)
      open = false
    },
  })

  void loadImages()
    .then((loaded) => {
      if (destroyed) return
      imgs = loaded
      rafId = requestAnimationFrame(render)
    })
    .catch((err) => console.error('BattleChess image load failed:', err))
}
