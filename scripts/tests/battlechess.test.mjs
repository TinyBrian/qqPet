import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CHESSBOARD,
  MAX_NO_EAT,
  MAX_TIMEOUT,
  PIECE_COUNTS_PER_SIDE,
  ROW,
  applyMove,
  canEat,
  chooseAiMove,
  countPieces,
  createBoard,
  defaultStats,
  evaluateOutcome,
  findCellAt,
  getTitle,
  legalMoves,
  parseStats,
  settleStats,
} from '../../src/shared/battlechess.ts'
import { imageSize } from '../../src/main/hidpi.ts'

const root = join(import.meta.dirname, '../..')

function emptyBoard() {
  return Array.from({ length: ROW }, () => Array(ROW).fill(null))
}

describe('BattleChess core rules', () => {
  it('enforces capture hierarchy including assassin vs king', () => {
    // 国王(0)能吃将军..禁卫军(1..4)与同级(0)，不能吃刺客(5)
    for (let lvl = 0; lvl <= 4; lvl++) assert.equal(canEat(0, lvl), true)
    assert.equal(canEat(0, 5), false)
    // 刺客(5)能吃国王(0)和同级刺客(5)，不能吃将军..禁卫军(1..4)
    assert.equal(canEat(5, 0), true)
    assert.equal(canEat(5, 5), true)
    for (let lvl = 1; lvl <= 4; lvl++) assert.equal(canEat(5, lvl), false)
    // 将军(1)能吃 1..5，不能吃国王(0)
    assert.equal(canEat(1, 0), false)
    for (let lvl = 1; lvl <= 5; lvl++) assert.equal(canEat(1, lvl), true)
  })

  it('creates a valid 6x6 hidden board with exact piece distribution', () => {
    const board = createBoard()
    assert.equal(board.length, ROW)
    const counts = { red: [0, 0, 0, 0, 0, 0], blue: [0, 0, 0, 0, 0, 0] }
    for (let r = 0; r < ROW; r++) {
      assert.equal(board[r].length, ROW)
      for (let c = 0; c < ROW; c++) {
        const p = board[r][c]
        assert.ok(p)
        assert.equal(p.open, false)
        counts[p.color][p.level]++
      }
    }
    assert.deepEqual(counts.red, [...PIECE_COUNTS_PER_SIDE])
    assert.deepEqual(counts.blue, [...PIECE_COUNTS_PER_SIDE])
    assert.deepEqual(countPieces(board), { red: 18, blue: 18, hidden: 36, redKing: true, blueKing: true })
  })

  it('wins immediately when the enemy king (level 0) is captured', () => {
    // 蓝方刺客吃掉红方国王，即使红方还有其他棋子也立刻判蓝方获胜
    const board = emptyBoard()
    board[2][2] = { color: 'blue', level: 5, open: true, dir: 0 }
    board[2][3] = { color: 'red', level: 0, open: true, dir: 0 }
    board[0][0] = { color: 'blue', level: 0, open: true, dir: 0 }
    board[5][5] = { color: 'red', level: 1, open: true, dir: 0 }
    board[5][4] = { color: 'red', level: 2, open: true, dir: 0 }
    applyMove(board, 2, 2, 2, 3)
    const res = evaluateOutcome({ board, turn: 'red', timeout: { red: 0, blue: 0 }, noEat: 0 })
    assert.equal(res.over, true)
    assert.equal(res.winner, 'blue')
    assert.match(res.reason, /国王被吃掉/)

    // 红方国王同级吃掉蓝方国王 -> 红方立刻获胜
    const board2 = emptyBoard()
    board2[1][1] = { color: 'red', level: 0, open: true, dir: 0 }
    board2[1][2] = { color: 'blue', level: 0, open: true, dir: 0 }
    board2[5][5] = { color: 'blue', level: 1, open: true, dir: 0 }
    applyMove(board2, 1, 1, 1, 2)
    const res2 = evaluateOutcome({ board: board2, turn: 'blue', timeout: { red: 0, blue: 0 }, noEat: 0 })
    assert.equal(res2.over, true)
    assert.equal(res2.winner, 'red')
  })

  it('resolves endgame, timeout, and 30-step draw accurately', () => {
    // 双方各剩 1 枚同级棋子 -> 平局
    const bDraw = emptyBoard()
    bDraw[0][0] = { color: 'red', level: 0, open: true, dir: 0 }
    bDraw[5][5] = { color: 'blue', level: 0, open: true, dir: 0 }
    assert.equal(evaluateOutcome({ board: bDraw, turn: 'red', timeout: { red: 0, blue: 0 }, noEat: 0 }).winner, 'draw')

    // 超时 3 次判负
    const bFull = createBoard()
    assert.equal(evaluateOutcome({ board: bFull, turn: 'red', timeout: { red: MAX_TIMEOUT, blue: 0 }, noEat: 0 }).winner, 'blue')

    // 连续 30 步无吃子/翻子判和
    assert.equal(evaluateOutcome({ board: bFull, turn: 'red', timeout: { red: 0, blue: 0 }, noEat: MAX_NO_EAT }).winner, 'draw')
  })

  it('maps perspective board cell centers accurately via findCellAt', () => {
    for (let r = 0; r < ROW; r++) {
      for (let c = 0; c < ROW; c++) {
        const cx = (CHESSBOARD[r][c][0] + CHESSBOARD[r + 1][c][0] + CHESSBOARD[r + 1][c + 1][0] + CHESSBOARD[r][c + 1][0]) / 4
        const cy = (CHESSBOARD[r][c][1] + CHESSBOARD[r + 1][c][1] + CHESSBOARD[r + 1][c + 1][1] + CHESSBOARD[r][c + 1][1]) / 4
        assert.deepEqual(findCellAt(cx, cy), [r, c])
      }
    }
    assert.equal(findCellAt(10, 10), null)
  })
})

describe('BattleChess AI & stats persistence', () => {
  it('picks capturing enemy king with assassin on normal and hard difficulty', () => {
    for (const diff of ['normal', 'hard']) {
      const board = emptyBoard()
      board[2][2] = { color: 'blue', level: 5, open: true, dir: 0 } // AI 刺客
      board[2][3] = { color: 'red', level: 0, open: true, dir: 0 } // 玩家国王
      board[0][0] = { color: 'blue', level: 0, open: true, dir: 0 } // AI 国王
      board[5][5] = { color: 'red', level: 4, open: true, dir: 0 }
      const act = chooseAiMove(board, 'blue', diff, 0, () => 0.5)
      assert.deepEqual(act, { kind: 'move', fromR: 2, fromC: 2, toR: 2, toC: 3 })
    }
  })

  it('hard AI avoids moving its king next to an enemy assassin', () => {
    const board = emptyBoard()
    board[2][2] = { color: 'blue', level: 0, open: true, dir: 0 } // AI 国王
    board[2][4] = { color: 'red', level: 5, open: true, dir: 0 } // 玩家刺客在 (2,4)，相邻格是 (2,3)
    board[0][5] = { color: 'blue', level: 4, open: true, dir: 0 }
    board[5][5] = { color: 'red', level: 0, open: true, dir: 0 } // 玩家国王
    const act = chooseAiMove(board, 'blue', 'hard', 0, () => 0.5)
    assert.ok(act && act.kind === 'move')
    assert.notDeepEqual([act.fromR, act.fromC, act.toR, act.toC], [2, 2, 2, 3])
  })

  it('keeps legalMoves and applyMove consistent', () => {
    const board = emptyBoard()
    board[2][2] = { color: 'red', level: 1, open: true, dir: 0 }
    board[2][3] = { color: 'blue', level: 3, open: true, dir: 0 }
    board[2][1] = { color: 'blue', level: 0, open: true, dir: 0 } // 国王不能被将军吃
    const moves = legalMoves(board, 2, 2)
    assert.ok(moves.some(([r, c]) => r === 2 && c === 3))
    assert.ok(!moves.some(([r, c]) => r === 2 && c === 1))
    const captured = applyMove(board, 2, 2, 2, 3)
    assert.equal(captured?.level, 3)
    assert.equal(board[2][2], null)
    assert.equal(board[2][3]?.dir, 1)
  })

  it('settles credits per difficulty with 0 floor and computes titles', () => {
    let s = defaultStats()
    assert.equal(getTitle(s.credit), '平民')
    // 0 分输球不扣成负数
    const lose0 = settleStats(s, 'hard', 'lose')
    assert.equal(lose0.next.credit, 0)
    assert.equal(lose0.delta, 0)
    assert.equal(lose0.next.losses, 1)

    // 困难胜 +30，普通胜 +20 -> 50 分晋升小农场主
    const winHard = settleStats(lose0.next, 'hard', 'win')
    assert.equal(winHard.next.credit, 30)
    assert.equal(winHard.delta, 30)
    const winNormal = settleStats(winHard.next, 'normal', 'win')
    assert.equal(winNormal.next.credit, 50)
    assert.equal(getTitle(winNormal.next.credit), '小农场主')

    // 简单输 -10 -> 40 分
    const loseEasy = settleStats(winNormal.next, 'easy', 'lose')
    assert.equal(loseEasy.next.credit, 40)
    assert.equal(loseEasy.delta, -10)

    // 持久化序列化/反序列化容错
    assert.deepEqual(parseStats(JSON.stringify(loseEasy.next)), loseEasy.next)
    assert.deepEqual(parseStats('{broken json'), defaultStats())
    assert.equal(getTitle(65000), '教皇')
  })
})

describe('BattleChess bundled assets & menu icon', () => {
  it('ships all required art files and valid 1x/@2x menu icon', () => {
    const required = ['bg.jpg', 'begin.png', 'chess.png', 'unopen.png', 'head_red.png', 'head_blue.png', 'time.png', 'button_giveup.png', 'result_cards.png']
    for (const f of required) {
      assert.ok(existsSync(join(root, 'resources/pet/battlechess', f)), `missing resources/pet/battlechess/${f}`)
    }
    const one = join(root, 'resources/pet/control/icons/battlechess.png')
    const two = join(root, 'resources/pet/control/icons/battlechess@2x.png')
    assert.ok(existsSync(one) && existsSync(two))
    const s1 = imageSize(readFileSync(one))
    const s2 = imageSize(readFileSync(two))
    assert.ok(s1 && s2)
    assert.equal(s2.w, s1.w * 2)
    assert.equal(s2.h, s1.h * 2)
  })
})
