import FRIES from '../pet/data/fries.json'
import { clampShopIndex, sortFriesForShop, type FryView } from '../../shared/pond-shop'
import { pondCap, pondCommand, pondRoom, pondState } from '../pet/fishing'
import { info, save } from '../pet/store'
import { patchSwfFetch } from '../swf/patch'
import { SwfPlayer } from '../swf/player'
import { openFrame } from './box'
import './css/fishing.css'
import { button, div, img } from './dom'
import { rubberBand, snapStep } from './swipe'
import { windowView } from './window-view'

const HEAD = { game: 6, key: '', svr: 0, ver: 1 }
/** The SWF's "harvest all" button only alerts this; the original answered it with a harvest-all request. */
const HARVEST_ALL = '暂不支持一键收获！'
/** 鱼苗卡片步进宽度：86px 宽 + 6px 间距，视口一次展示 3 张卡片。 */
const CARD_PITCH = 92
const VISIBLE_CARDS = 3

const LEFT_ARROW_SVG =
  '<svg viewBox="0 0 14 22" xmlns="http://www.w3.org/2000/svg"><path d="M12 2L2 11l10 9z" fill="#fff" stroke="#3687c7" stroke-width="2" stroke-linejoin="round"/></svg>'
const RIGHT_ARROW_SVG =
  '<svg viewBox="0 0 14 22" xmlns="http://www.w3.org/2000/svg"><path d="M2 2l10 9-10 9z" fill="#fff" stroke="#3687c7" stroke-width="2" stroke-linejoin="round"/></svg>'
const VIP_DIAMOND_SVG =
  '<svg viewBox="0 0 24 20" xmlns="http://www.w3.org/2000/svg"><polygon points="5,1 19,1 23,7 12,19 1,7" fill="#ff5ca8" stroke="#c72874" stroke-width="1.5" stroke-linejoin="round"/><polygon points="5,1 19,1 16,7 8,7" fill="#ffc4e1" opacity="0.85"/><polygon points="8,7 16,7 12,19" fill="#ff8bc2" opacity="0.7"/></svg>'

let open = false

/** "1", a growth band and the sex: the original's grade code for the pet avatar in the pond. */
function grade(): string {
  const l = save.petComputedlInfo.level
  return `1${l < 5 ? 1 : l < 8 ? 2 : 0}${info.sex === 'GG' ? 2 : 3}`
}

// 鱼苗商店的等级标签框只有 29.5px 宽且自动换行，用我们的字体画 “lv42” 会把末位挤到看不见的第二行 (#58)。
patchSwfFetch('pet/fishing/main.swf', [{ text: '>lv99<', grow: 240 }])

export function openFishing(): void {
  if (open) return
  open = true
  const host = div('fishing')
  // Blocks the buy button for a second after a purchase: fish ids are purchase seconds.
  const cooldown = Object.assign(div('controlTF'), { title: '投放冷却中' })
  const container = div('fishing', host, cooldown)
  const player = new SwfPlayer(host)
  const remove = openFrame(div('ui-fishing', container))
  const receive = player.callback('PETEventOnReceived')
  const send = async (cmd: number, data: unknown): Promise<void> => void (await receive)(JSON.stringify({ data, head: { ...HEAD, cmd } }))
  const alert = window.alert
  const confirm = window.confirm
  const beforePay = window.before_pay
  const prevOpenShop = window.openFishShop
  // Official client hooked this to skip the Flash "确认支付吗".
  window.before_pay = () => true
  window.confirm = () => true

  let shopEl: HTMLElement | null = null
  let shopKeyHandler: ((e: KeyboardEvent) => void) | null = null

  function closeShop(): void {
    shopEl?.remove()
    shopEl = null
    if (shopKeyHandler) {
      window.removeEventListener('keydown', shopKeyHandler)
      shopKeyHandler = null
    }
  }

  function triggerBuy(fry: FryView): void {
    const room = pondRoom()
    const cap = pondCap()
    if (room <= 0) {
      windowView({
        title: '池塘已满',
        msg: info.pinkDiamond
          ? `您的池塘已经放满 ${cap} 条鱼苗啦，收获后再投放吧~`
          : `您的池塘已经放满 ${cap} 条鱼苗啦（开通粉钻可养 5 条）~`,
      })
      return
    }
    if (info.yb < fry.price_yb) {
      windowView({ title: '元宝不足', msg: `投放${fry.name}需要 ${fry.price_yb} 元宝，当前仅有 ${info.yb} 元宝~` })
      return
    }
    windowView({
      title: '投放鱼苗',
      msg: `投放${fry.name}，空位 ${room}，每条 ${fry.price_yb} 元宝`,
      max: room,
      init: 1,
      ok: (closeConfirm, num) => {
        const reply = pondCommand(4, { id: 0, paytype: 1, fryid: fry.fryid, num })
        void send(4, reply)
        if (reply.result === 0) {
          cooldown.classList.add('controlTFActive')
          setTimeout(() => cooldown.classList.remove('controlTFActive'), 1000)
          setTimeout(() => void send(1, pondState()), 100)
          closeShop()
        } else if (typeof reply.msg === 'string') {
          windowView({ title: '投放失败', msg: reply.msg })
        }
        closeConfirm()
      },
    })
  }

  /** 原生 HTML 横向滑动鱼苗投放列表（兼容保留左右翻页箭头）。 */
  function openSwipeShop(): void {
    if (shopEl) {
      closeShop()
      return
    }
    const fries = sortFriesForShop(FRIES, save.petComputedlInfo.level, info.pinkDiamond)
    let index = 0
    let selectedId = fries.find((f) => f.unlocked)?.fryid ?? fries[0]?.fryid ?? -1
    const maxIndex = Math.max(0, fries.length - VISIBLE_CARDS)

    let prevDisabled = true
    let nextDisabled = false
    const prevBtn = button('fishShopArrow prev', () => {
      if (!prevDisabled) moveTo(index - VISIBLE_CARDS)
    })
    prevBtn.innerHTML = LEFT_ARROW_SVG
    prevBtn.title = '上一页'

    const nextBtn = button('fishShopArrow next', () => {
      if (!nextDisabled) moveTo(index + VISIBLE_CARDS)
    })
    nextBtn.innerHTML = RIGHT_ARROW_SVG
    nextBtn.title = '下一页'

    const infoLine = div('fishShopInfo')
    const roomLine = div('fishShopRoom')
    let payDisabled = false
    const payBtn = button('fishShopPay', () => {
      if (payDisabled) return
      const fry = fries.find((f) => f.fryid === selectedId)
      if (!fry || !fry.unlocked) return
      triggerBuy(fry)
    }, '确认投放')

    const cards: HTMLElement[] = fries.map((fry) => {
      const vipBadge = fry.flag === 1 ? Object.assign(div('fryVip'), { innerHTML: VIP_DIAMOND_SVG, title: '粉钻专属' }) : null
      const card = div(
        `fryCard${fry.unlocked ? '' : ' locked'}${fry.fryid === selectedId ? ' selected' : ''}`,
        ...(vipBadge ? [vipBadge] : []),
        div('fryLv', `lv${fry.level}`),
        div('fryName', fry.name),
        img('fryImg', `pet/fishing/res/fish/${fry.fryid}.png`),
        div('fryPrice', `${fry.price_yb}元宝`),
      )
      card.dataset.fryid = String(fry.fryid)
      card.title = `${fry.name}｜成熟 ${fry.growHours} 小时｜收获 ${fry.totalSellYb} 元宝${fry.reasons.length ? `｜${fry.reasons.join('、')}` : ''}`
      card.addEventListener('click', () => {
        selectedId = fry.fryid
        syncSelection()
      })
      card.addEventListener('dblclick', () => {
        if (fry.unlocked) triggerBuy(fry)
      })
      return card
    })

    const track = div('fishShopTrack', ...cards)
    const viewport = div('fishShopViewport', track)

    function syncPosition(animate: boolean, dragDx = 0): void {
      track.style.transition = animate ? 'transform 0.22s ease-out' : 'none'
      track.style.transform = `translateX(${-index * CARD_PITCH + dragDx}px)`
      prevDisabled = index <= 0
      nextDisabled = index >= maxIndex
      prevBtn.classList.toggle('disabled', prevDisabled)
      nextBtn.classList.toggle('disabled', nextDisabled)
      viewport.classList.toggle('moreLeft', index > 0)
      viewport.classList.toggle('moreRight', index < maxIndex)
    }

    function moveTo(next: number): void {
      index = clampShopIndex(next, fries.length, VISIBLE_CARDS)
      syncPosition(true)
    }

    function syncSelection(): void {
      for (const c of cards) {
        c.classList.toggle('selected', Number(c.dataset.fryid) === selectedId)
      }
      const fry = fries.find((f) => f.fryid === selectedId)
      const room = pondRoom()
      const cap = pondCap()
      roomLine.textContent = `池塘空位 ${room}/${cap} · 元宝 ${info.yb}`
      if (!fry) {
        infoLine.textContent = '请选择要投放的鱼苗'
        infoLine.className = 'fishShopInfo'
        payDisabled = true
        payBtn.classList.add('disabled')
        return
      }
      if (!fry.unlocked) {
        infoLine.textContent = `${fry.name}：${fry.reasons.join('、')}`
        infoLine.className = 'fishShopInfo bad'
        payDisabled = true
        payBtn.classList.add('disabled')
      } else {
        infoLine.textContent = `${fry.name} · 成熟${fry.growHours}h · 收获${fry.totalSellYb}元宝`
        infoLine.className = 'fishShopInfo'
        payDisabled = false
        payBtn.classList.remove('disabled')
      }
    }

    // 鼠标/触屏横向拖拽滑动，复用 swipe.ts 的阻尼与吸附手感
    let dragStart: { x: number; y: number } | null = null
    let lastPt = { x: 0, t: 0 }
    let dragDx = 0
    let dragVx = 0
    let swiped = false
    const viewScale = (): number => {
      const rect = viewport.getBoundingClientRect()
      return rect.width > 0 && viewport.offsetWidth > 0 ? rect.width / viewport.offsetWidth : 1
    }

    viewport.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      dragStart = { x: e.clientX, y: e.clientY }
      lastPt = { x: e.clientX, t: performance.now() }
      dragDx = 0
      dragVx = 0
      swiped = false
    })

    viewport.addEventListener('pointermove', (e) => {
      if (!dragStart) return
      const movedX = e.clientX - dragStart.x
      const movedY = e.clientY - dragStart.y
      if (!swiped) {
        if (Math.abs(movedX) <= 6 || Math.abs(movedX) <= Math.abs(movedY)) return
        swiped = true
        viewport.setPointerCapture(e.pointerId)
        viewport.classList.add('dragging')
      }
      const now = performance.now()
      const dt = Math.max(1, now - lastPt.t)
      dragVx = (e.clientX - lastPt.x) / dt
      lastPt = { x: e.clientX, t: now }
      dragDx = movedX
      const damped = rubberBand(dragDx, index <= 0, index >= maxIndex) / viewScale()
      syncPosition(false, damped)
    })

    const endDrag = (e: PointerEvent): void => {
      if (!dragStart) return
      dragStart = null
      if (viewport.hasPointerCapture(e.pointerId)) viewport.releasePointerCapture(e.pointerId)
      viewport.classList.remove('dragging')
      if (!swiped) return
      const step = snapStep(dragDx, CARD_PITCH * viewScale(), dragVx, 5)
      moveTo(index + step)
      setTimeout(() => {
        swiped = false
      }, 0)
    }
    viewport.addEventListener('pointerup', endDrag)
    viewport.addEventListener('pointercancel', endDrag)
    viewport.addEventListener(
      'click',
      (e) => {
        if (!swiped) return
        swiped = false
        e.stopPropagation()
        e.preventDefault()
      },
      true,
    )

    // 鼠标滚轮 / 触控板横向滚动支持
    let wheelAcc = 0
    viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
        wheelAcc += delta
        if (Math.abs(wheelAcc) >= 30) {
          const step = wheelAcc > 0 ? 1 : -1
          wheelAcc = 0
          moveTo(index + step)
        }
      },
      { passive: false },
    )

    const closeBtn = button('fishShopClose', closeShop, '×')
    closeBtn.title = '关闭'

    const panel = div(
      'fishShop',
      closeBtn,
      div('fishShopStage', prevBtn, viewport, nextBtn),
      div('fishShopFooter', div('fishShopMeta', infoLine, roomLine), payBtn),
    )
    // 阻止面板内按压冒泡到 openFrame 导致拖动整个池塘窗口
    panel.addEventListener('pointerdown', (e) => e.stopPropagation())

    shopEl = div('fishShopBackdrop', panel)
    container.appendChild(shopEl)
    syncPosition(false)
    syncSelection()

    shopKeyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeShop()
    }
    window.addEventListener('keydown', shopKeyHandler)
  }

  window.openFishShop = () => {
    openSwipeShop()
    return true
  }

  window.PETSendData = (json) => {
    const { head, data } = JSON.parse(json)
    if (head.cmd === 4) {
      const room = pondRoom()
      const fry = FRIES.find((f) => f.fryid === data.fryid)
      if (!fry || room <= 0) {
        void send(4, pondCommand(4, data))
        return
      }
      windowView({
        title: '投放鱼苗',
        msg: `投放${fry.name}，空位 ${room}，每条 ${fry.price_yb} 元宝`,
        max: room,
        init: 1,
        ok: (close, num) => {
          const reply = pondCommand(4, { ...data, num })
          void send(4, reply)
          if (reply.result === 0) {
            cooldown.classList.add('controlTFActive')
            setTimeout(() => cooldown.classList.remove('controlTFActive'), 1000)
            setTimeout(() => void send(1, pondState()), 100)
          }
          close()
        },
        cancel: () => void send(4, { result: 5, msg: '取消了' }),
      })
      return
    }
    const reply = pondCommand(head.cmd, data)
    void send(head.cmd, reply)
    if (head.cmd === 8 && reply.result === 6) setTimeout(() => void send(1, pondState()), 100)
  }
  window.SNS_GetSelfPetInfo = () => ({
    petid: '1',
    qqnumber: '66666666',
    petName: info.name,
    masterName: info.host,
    level: save.petComputedlInfo.level,
    isvip: info.pinkDiamond ? 1 : 0,
    grade: grade(),
    gender: grade(),
    staus: 1,
    starve: info.hunger,
    starveMax: save.petComputedlInfo.hungerMax,
    clean: info.clean,
    cleanMax: save.petComputedlInfo.cleanMax,
    qqsign: '',
    viplevel: info.PDiamondLevel,
    isvipyear: info.PDiamondYear ? 1 : 0,
  })
  window.alert = (msg) => {
    if (msg === HARVEST_ALL) window.PETSendData(JSON.stringify({ data: {}, head: { ...HEAD, cmd: 8 } }))
  }
  window.close_game = (n) => {
    if (n !== 1) return
    // The SWF owns the current call. Removing its player now leaves the Ruffle instance alive and still
    // focused, swallowing every key typed elsewhere; dispose it after ExternalInterface returns.
    setTimeout(() => {
      if (!host.isConnected) return
      closeShop()
      remove()
      window.alert = alert
      window.confirm = confirm
      window.before_pay = beforePay
      window.openFishShop = prevOpenShop
      open = false
    })
  }

  void player.load('pet/fishing/main.swf')
  void send(1, pondState())
}
