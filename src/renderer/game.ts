import { SwfPlayer } from './swf/player'
import { touch } from './ui/dom'
import { gamepad } from './ui/gamepad'

const swf = new URLSearchParams(location.search).get('swf')!
document.title = swf.replace(/^.*\//, '').replace(/\.swf$/, '')
const player = new SwfPlayer(document.body)
// The stage keeps its aspect and fills the window; whatever lies off stage is hidden behind the bars.
async function start(): Promise<void> {
  await window.__qqpetReady
  // Same reason as the in-page small games: one load per window, so prefer the renderer that draws the original art
  // correctly on every WebView.
  await player.load(`pet/game/${swf}`, undefined, { letterbox: 'on', preferredRenderer: 'canvas' })
  player.el.focus()
  if (touch) gamepad(player.el, swf)
}
void start().catch((error: unknown) => console.error('Game startup failed:', error))
