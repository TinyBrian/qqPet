import { speak } from '../pet/pet'
import { busy, earnYb, info, petSize, playingDesk, refreshTray, save, setDeskGame, setInfo, setTray, stage } from '../pet/store'
import { addCount } from '../pet/tasks'
import { setHostPaused, SwfPlayer } from '../swf/player'
import './css/smallgame.css'
import { button, div } from './dom'

/**
 * The original client's desktop games (pet/smallGame). Each SWF is its own
 * borderless window, driven through ExternalInterface: "API.*" manages the
 * windows and calls between them, "TICKLE_*" reads and rewards the pet.
 * Every window is an iframe with its own Ruffle, so "API" knows its caller.
 */
export const SMALL_GAMES = [
  // Icons: the original TickleSystem quick bar (pet/quickBar/TickleSystem/*00.png).
  { dir: 'guess', name: '猜动作', icon: 'guess' },
  { dir: 'paopao2', name: '吹泡泡', icon: 'paopao' },
  { dir: 'rope', name: '跳绳', icon: 'tiaosheng' },
  { dir: 'mouse', name: '捉老鼠', icon: 'duolaoshu' },
  { dir: 'ball', name: '颠球', icon: 'tanliqiu' },
  // Only the kid builds exist: main_102 (GG) and main_103 (MM).
  { dir: '100ceng', name: '下一百层', kidOnly: true, icon: undefined },
]

/** Every main_*.swf stage is 140x140. */
const MAIN = 140
/**
 * The pet on the desktop is drawn at `petSize()` (146..230 px + page zoom), while game windows used to open at a fixed
 * 140 px, so the pet visibly shrank as soon as a game started. Scale game windows by the same factor.
 */
const gameScale = (): number => petSize() / MAIN

/**
 * Where a 140 px main window would sit. The games position their child windows in page coordinates that assume that
 * rect, so once the main window is drawn at `petSize()` the same coordinates have to be mapped through it: scale the
 * offset from this corner, keep the corner. Without it the mood bar drifted away from the enlarged pet.
 */
let gameBase = { left: 0, top: 0 }
/**
 * Gap between the pet and the row of windows the games hang under it, in 140 px stage units, so the screen distance is
 * `gap * gameScale()`: the layout keeps its proportions when the pet is resized or the page is zoomed.
 *
 * Tunable at runtime: `window.qqpetSmallGame.gap = 10` in devtools re-lays the open game windows and remembers the value
 * in localStorage (`qqpet-smallgame-gap`), so it can be dialled in without a rebuild.
 */
const GAP_KEY = 'qqpet-smallgame-gap'
const gap = { value: 10 }
try {
  const saved = Number(localStorage.getItem(GAP_KEY))
  if (Number.isFinite(saved) && saved >= 0) gap.value = saved
} catch { /* no storage */ }
/** Every small game names its HUD windows this way (see the `status_mood`/`status_count` strings in each main_*.swf). */
const STATUS = /^status_/
/**
 * Final rectangle for a child window the game asked for at (x, y, w, h) in its own 140 px space.
 *
 * `name` matters for the HUD: the counter and the mood bar must sit on one line under the pet.
 */
function layoutChild(name: string, x: number, y: number, w: number, h: number): { x: number; y: number; width: number; height: number } {
  const k = gameScale()
  const at = mapChild(x, y)
  const width = Math.round(w * k)
  const height = Math.round(h * k)
  const petTop = gameBase.top
  const petBottom = petTop + Math.round(MAIN * k)
  const spacing = Math.round(gap.value * k)
  // The games compute HUD coordinates for the original 140 px stage, so once the pet is scaled they drift apart and one
  // of them ends up near the bottom of the window. Pin them all to the same line, just under the pet, keep their x.
  if (STATUS.test(name)) return { x: at.x, y: petBottom + spacing, width, height }
  // Above the pet: sit as close as the gap allows instead of being lifted by the scale factor.
  let top = at.y + height <= petTop ? Math.min(at.y, petTop - spacing - height) : at.y
  // Overlapping the pet: push it under the pet so the penguin stays fully visible.
  if (top < petBottom && top + height > petTop) top = petBottom + spacing
  return { x: at.x, y: top, width, height }
}

/** Debug knobs: `window.qqpetSmallGame.gap = 16` re-lays the open game windows and is remembered. */
const knobs = {
  get gap(): number {
    return gap.value
  },
  set gap(units: number) {
    const next = Number(units)
    if (!Number.isFinite(next) || next < 0) return
    gap.value = next
    try {
      localStorage.setItem(GAP_KEY, String(next))
    } catch { /* no storage */ }
    for (const win of wins.values()) {
      if (!win.src) continue
      const placed = layoutChild(win.name, win.src.x, win.src.y, win.src.w, win.src.h)
      Object.assign(win, { x: placed.x, y: placed.y, w: placed.width, h: placed.height })
      place(win)
    }
  },
  /** Pixels per 140 px of stage, i.e. how much the game windows were scaled up. */
  get scale(): number {
    return gameScale()
  },
  /**
   * Freezes every Ruffle instance on the page (the pet is hidden while a game runs), so the layout can be adjusted while
   * the animation stands still. Same switch the tray's pause uses; timers keep running.
   */
  pause(): void {
    setHostPaused(true)
  },
  resume(): void {
    setHostPaused(false)
  },
  toggle(): void {
    setHostPaused(!window.__qqpetHostPaused)
  },
  get paused(): boolean {
    return Boolean(window.__qqpetHostPaused)
  },
  /** Every game window as the SWF asked for it and where it ended up — handy while tuning the gap. */
  dump(): { name: string; src?: { x: number; y: number; w: number; h: number }; rect: { x: number; y: number; w: number; h: number }; hidden: boolean }[] {
    return [...wins.values()].map((win) => ({
      name: win.name,
      ...(win.src ? { src: win.src } : {}),
      rect: { x: Math.round(win.x), y: Math.round(win.y), w: Math.round(win.w), h: Math.round(win.h) },
      hidden: win.box.hidden === true,
    }))
  },
}
;(window as unknown as Record<string, unknown>).qqpetSmallGame = knobs

const mapChild = (x: number, y: number): { x: number; y: number } => {
  const k = gameScale()
  return { x: Math.round(gameBase.left + (x - gameBase.left) * k), y: Math.round(gameBase.top + (y - gameBase.top) * k) }
}
/** Per Tickle.sendAction (the games send one every 5 hits); guess's offline defaults. */
const REWARD = { mood: 55, yb: 1 }
/**
 * SWFs that never listen to the mouse. Native layered windows let clicks through
 * their transparent pixels; an iframe swallows its whole rect, so these must not.
 */
const PASSIVE = /^(prompt_(money|mood|timer)|status_count|shadow|player_|rat\.)/

interface Win {
  name: string
  parent: Win | null
  box: HTMLDivElement
  player?: SwfPlayer
  x: number
  y: number
  w: number
  h: number
  drag: boolean
  /** Coordinates the SWF asked for, in its own 140 px space; used to re-lay out after a gap change. */
  src?: { x: number; y: number; w: number; h: number }
}

type Fn = (...a: never[]) => unknown

const wins = new Map<string, Win>()
/** Windows inside an ExternalInterface call; Ruffle cannot be re-entered, so calls to them wait. */
const inCall = new Set<Win>()
let root: Win | null = null
let dir = ''
/** Above .smallGameWin's own z-index, or "topmost" would sink below every other window. */
let top = 50

const place = (w: Win): void => {
  Object.assign(w.box.style, { left: `${w.x}px`, top: `${w.y}px`, width: `${w.w}px`, height: `${w.h}px` })
}

const guard =
  (w: Win, f: Fn): Fn =>
  (...a) => {
    inCall.add(w)
    try {
      return f(...a)
    } finally {
      inCall.delete(w)
    }
  }

function call(w: Win | undefined, fn: string, args: unknown[]): unknown {
  if (!w?.player || wins.get(w.name) !== w) return undefined
  if (inCall.has(w)) return void setTimeout(() => call(w, fn, args))
  return w.player.el.ruffle().callExternalInterface(fn, ...args)
}

/** A window may destroy itself from its own call, so its iframe goes after the call returns. */
function destroy(w: Win): void {
  if (wins.get(w.name) !== w) return
  for (const c of [...wins.values()]) if (c.parent === w) destroy(c)
  wins.delete(w.name)
  setTimeout(() => w.box.remove())
  if (w === root) finish()
}

function finish(): void {
  root = null
  dir = ''
  setDeskGame('')
  document.getElementById('pet')!.hidden = false
  window.qqpet.setFocusable(false)
  addCount('GameRound')
  refreshTray()
}

function reward(w: Win): void {
  const mood = Math.min(REWARD.mood, save.petComputedlInfo.moodMax - info.mood)
  setInfo('mood', info.mood + mood)
  const yb = earnYb(REWARD.yb)
  call(w, 'TICKLE_OnResult', [mood, yb])
}

/** The "API" object one window's SWF sees; a missing window name means the caller. */
function api(self: Win): Record<string, Fn> {
  const of = (name?: string): Win => (name ? wins.get(name)! : self)
  const move = (w: Win, x: number, y: number): number => {
    w.x = x
    w.y = y
    place(w)
    return 1
  }
  const methods: Record<string, Fn> = {
    IsVisible: (n?: string) => +!of(n).box.hidden,
    IsEnableDrag: (n?: string) => +of(n).drag,
    EnableDrag: (on: number, n?: string) => {
      of(n).drag = on === 1
      return 1
    },
    DestroyWindow: (n?: string) => {
      destroy(of(n))
      return 1
    },
    ResizeWindow: (w: number, h: number, n?: string) => {
      Object.assign(of(n), { w: Math.round(w * gameScale()), h: Math.round(h * gameScale()) })
      place(of(n))
      return 1
    },
    MoveTo: (x: number, y: number, n?: string) => move(of(n), x, y),
    MoveBy: (dx: number, dy: number, n?: string) => move(of(n), of(n).x + dx, of(n).y + dy),
    GetWindowRect: (n?: string) => `${of(n).x},${of(n).y},${of(n).w},${of(n).h}`,
    GetWindowPosition: () => `${self.x},${self.y}`,
    GetScalable: () => 1,
    SetScalable: () => 1,
    CreateWindow: (name: string, x: number, y: number, w: number, h: number, hidden: number, swf: string) => {
      const old = wins.get(name)
      if (old) destroy(old)
      const placed = layoutChild(name, x, y, w, h)
      const win = open(name, self, swf, placed.x, placed.y, placed.width, placed.height)
      // Remember the coordinates the SWF asked for so a gap change can be re-applied to the open windows.
      win.src = { x, y, w, h }
      win.box.hidden = hidden === 1
      return 1
    },
    // 0 self, -1 parent, 1 children.
    GetWindowName: (opt: number) =>
      opt === 0 ? self.name : opt === -1 ? (self.parent?.name ?? '') : [...wins.values()].filter((c) => c.parent === self).map((c) => c.name),
    SetWindow: (op: string, n?: string) => {
      if (op === 'topmost') of(n).box.style.zIndex = String(++top)
    },
    Show: (cmd: number, n?: string) => {
      of(n).box.hidden = cmd === 0
      return 1
    },
    GetCursorPosition: () => window.API.GetCursorPosition(),
    // Ruffle's Capabilities.screenResolution is the player's own size; the patched SWFs ask these instead.
    GetScreenWidth: () => innerWidth,
    GetScreenHeight: () => innerHeight,
    RemoteCall: (n: string, fn: string, ...args: never[]) => call(wins.get(n), fn, args),
  }
  for (const [k, f] of Object.entries(methods)) methods[k] = guard(self, f)
  return methods
}

/** Drags a window whose SWF enabled it, reporting each step like a moved native window. */
function draggable(w: Win, doc: Document): void {
  doc.addEventListener(
    'pointerdown',
    (e) => {
      if (!w.drag || e.button !== 0) return
      let sx = e.screenX
      let sy = e.screenY
      const move = (m: PointerEvent): void => {
        w.x += m.screenX - sx
        w.y += m.screenY - sy
        sx = m.screenX
        sy = m.screenY
        place(w)
        call(w, 'APIEvent.OnWindowMove', [w.x, w.y, w.w, w.h])
      }
      doc.addEventListener('pointermove', move, true)
      doc.addEventListener('pointerup', () => doc.removeEventListener('pointermove', move, true), { once: true, capture: true })
    },
    true,
  )
}

function open(name: string, parent: Win | null, swf: string, x: number, y: number, w: number, h: number): Win {
  const frame = document.createElement('iframe')
  frame.src = 'swf.html'
  const box = div('smallGameWin', frame)
  box.dataset.hit = ''
  box.classList.toggle('passive', PASSIVE.test(swf))
  const win: Win = { name, parent, box, x, y, w, h, drag: false }
  wins.set(name, win)
  place(win)
  document.body.append(box)
  frame.addEventListener(
    'load',
    () => {
      Object.assign(frame.contentWindow!, {
        API: api(win),
        TICKLE_GetFeeling: guard(win, () => ({ feelNow: info.mood, feelTotal: save.petComputedlInfo.moodMax })),
        TICKLE_SendAction: guard(win, () => reward(win)),
      })
      draggable(win, frame.contentDocument!)
      win.player = new SwfPlayer(frame.contentDocument!.body)
      win.player.el.ruffle().addFSCommandHandler((cmd) => {
        if (cmd === 'quit' && root) destroy(root)
      })
      // Small games are one-shot windows: a GPU renderer buys nothing here and mis-draws some of the original SWFs on the
  // Android WebView (猜动作 showed the wrong body), so keep them on the canvas renderer everywhere.
  void win.player.load(`pet/smallGame/${dir}/${swf}`, `pet/smallGame/${dir}/`, { preferredRenderer: 'canvas' })
    },
    { once: true },
  )
  return win
}

export function playSmallGame(g: (typeof SMALL_GAMES)[number]): void {
  if (root || playingDesk()) return
  const st = stage()
  if (st === 'Egg') return speak({ s: '[host]，我还是个蛋呢，等破壳了再陪你玩~', now: true }, 'speak')
  if (busy()) return speak({ s: '[host]，我正忙着呢，忙完再陪你玩~', now: true }, 'speak')
  dir = g.dir
  setDeskGame(g.dir)
  const pet = document.getElementById('pet')!
  const r = pet.getBoundingClientRect()
  pet.hidden = true
  setTray('game')
  // 100ceng moves with the arrow keys.
  window.qqpet.setFocusable(true)
  // The 10x builds hold the kid body and 12x the adult one — the asset names were swapped so that this, the original
  // numbering, picks the matching penguin. Keep the digits as they are here; see scripts/tests/smoke for the guard.
  const variant = `1${g.kidOnly || st !== 'Adult' ? 0 : 2}${info.sex === 'GG' ? 2 : 3}`
  // The rect a 140 px window would occupy: the games' child-window coordinates are written for it.
  gameBase = { left: Math.round(r.left + (r.width - MAIN) / 2), top: Math.round(r.bottom - MAIN) }
  const size = Math.round(petSize())
  root = open('main', null, `main_${variant}.swf`, Math.round(r.left + (r.width - size) / 2), Math.round(r.bottom - size), size, size)
  root.box.append(button('quit', () => destroy(root!)))
}
