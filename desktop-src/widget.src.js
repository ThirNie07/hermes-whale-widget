// DeepSeek 余额小鲸鱼挂件 —— Hermes 桌面版（移植自 MeteorNOX/DeepSeek-Balance-Whale-Widget）
// 功能：余额 / 今日已用 / 峰谷时段 / 每轮对话消耗 / 随机台词 / 余额预警 / 今日预算 /
//       拖拽吸附 + 左吸附镜像 + Q 弹 / 音效 / 设置菜单 / 今日已用校正。
// 素材由 build.py 内联成 data URL（占位符 __WHALE_SRC__ 等）。

import { host } from '@hermes/plugin-sdk'

const ID = 'hw'
const ASSETS = {
  whale: '__WHALE_SRC__',
  pressDuck: '__YA1__',
  releaseDuck: '__YA2__',
  pressFx: '__D1__',
  releaseFx: '__D2__',
  taskOrb: '__ORB__',
  taskA: '__TASK_A__',
  rua: '__RUA__',
}

const AUTO_REFRESH_MS = 60000
const NORMAL_HIDE_MS = 5000
const ALERT_HIDE_MS = 9000
const SNAP_FRACTION = 0.25
const DRAG_SLOP_SQ = 9
const USAGE_POLL_MS = 500
const LONG_PRESS_MS = 550

// DeepSeek CNY / 百万 token，[空闲, 高峰]
const BASE_PRICE = { hit: [0.02, 0.04], miss: [1, 2], out: [4, 8] }
const PRO_PRICE = { hit: [0.15, 0.3], miss: [4.5, 9.0], out: [13.5, 27.0] }
const PRICING = {
  'deepseek-flash': BASE_PRICE,
  'deepseek-v4-flash': BASE_PRICE,
  'deepseek-v4-flash-vision-exp': BASE_PRICE,
  'deepseek-v4-pro': PRO_PRICE,
  _default: BASE_PRICE,
}

const RANDOM_SEGMENTS = [
  { w: 20, kind: 'meta' },
  { w: 7, kind: 'b', items: ['好模型... ↓', '好女孩...↓'] },
  { w: 7, kind: 'a', items: ['不知道用户有什么用…', '我也要挣钱吗', '我去吃饭啦', '压力一只蓝色大肥鱼', 'DeepSleep', '用户彻底怒了'] },
  { w: 3, kind: 'a', items: ['大烧货', 'token 自由', '便宜货'] },
  { w: 1, kind: 'seq', items: [['这个', '凶', '是什么意思呀...']] },
  { w: 1, kind: 'b', items: ['哦鲸鲸... '] },
  { w: 3, kind: 'gif' },
]

const DEFAULTS = {
  scale: 1.5,
  volume: 0.7,
  soundOn: true,
  soundSet: 'duck',
  taskEnd: 'orb',
  bubbleOn: true,
  turnCostOn: true,
  turnCostCloseSec: 8,
  alertOn: true,
  alertBelow: 5,
  budgetOn: false,
  budgetToday: 10,
  snapOn: true,
  menuButton: true,
}

const CSS = `
.hw-root{position:fixed;z-index:40;pointer-events:none;user-select:none;-webkit-user-select:none;
  font-family:ui-sans-serif,system-ui,"Segoe UI","Microsoft YaHei",sans-serif;
  transition:left .26s cubic-bezier(.22,.61,.36,1),top .26s cubic-bezier(.22,.61,.36,1),transform .3s ease}
.hw-root.hw-drag{transition:none!important}
.hw-body{position:absolute;inset:0;transform-origin:50% 100%;transition:transform .22s cubic-bezier(.34,1.56,.64,1)}
.hw-body.hw-press{transform:scaleY(.88) scaleX(1.05)}
.hw-img{position:absolute;right:0;bottom:0;width:59.45%;height:auto;display:block;z-index:0;
  pointer-events:auto;cursor:grab;-webkit-user-drag:none;-webkit-user-select:none;user-select:none}
.hw-root.hw-drag .hw-img{cursor:grabbing}
.hw-bubble{position:absolute;inset:0;z-index:1;opacity:0;transition:opacity .16s ease;pointer-events:none}
.hw-root.hw-open .hw-bubble{opacity:1}
.hw-bubble svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.hw-bubble svg ellipse{fill:#fff;stroke:#203170;stroke-width:18;stroke-linejoin:round}
.hw-gif{position:absolute;left:5%;top:8%;width:56%;height:auto;opacity:0;border-radius:calc(var(--u)*36);
  transition:opacity .16s ease;pointer-events:none}
.hw-root.hw-open .hw-gif.hw-gif-on{opacity:1}
.hw-text{position:absolute;left:44.25%;top:32.5%;width:calc(var(--u)*760);z-index:2;
  transform:translate(-50%,-50%) scaleX(1);text-align:center;color:#536ba9;line-height:1.2;white-space:nowrap;
  transition:opacity .16s ease .06s,transform .3s ease}
.hw-root.hw-left{transform:scaleX(-1)}
.hw-root.hw-left .hw-text{transform:translate(-50%,-50%) scaleX(-1)}
.hw-a{font-size:calc(var(--u)*58);font-weight:600;color:#536ba9}
.hw-b{font-size:calc(var(--u)*126);font-weight:800;line-height:1.05;margin:calc(var(--u)*2) 0;
  font-variant-numeric:tabular-nums;letter-spacing:calc(var(--u)*-2)}
.hw-c{font-size:calc(var(--u)*50);font-weight:600;color:#9fb0d9;line-height:1.26}
.hw-peak{font-size:calc(var(--u)*44);line-height:1.28;margin-top:calc(var(--u)*2)}
.hw-p{font-size:calc(var(--u)*96);font-weight:800;line-height:1.08}
.hw-cost{color:#d64545}
.hw-phase-peak{color:#d64545;font-weight:800}
.hw-phase-off{color:#2e9e5b;font-weight:800}
.hw-menubtn{position:absolute;top:-4px;right:-4px;width:26px;height:26px;padding:0;border:none;border-radius:50%;
  background:rgba(32,49,112,.86);color:#fff;font-size:16px;line-height:26px;text-align:center;cursor:pointer;
  opacity:.55;transition:opacity .15s ease;pointer-events:auto}
.hw-root:hover .hw-menubtn,.hw-menubtn:hover,.hw-menubtn:focus,.hw-root.hw-menu-open .hw-menubtn{opacity:1}
.hw-root.hw-nomenu .hw-menubtn{display:none}
.hw-menu{position:fixed;z-index:41;display:none;width:270px;box-sizing:border-box;pointer-events:auto;
  max-height:min(560px,calc(100vh - 24px));overflow:auto;padding:10px 12px 12px;
  background:#fbfcff;color:#22315c;border:2px solid #203170;border-radius:14px;
  box-shadow:0 12px 32px rgba(20,30,70,.3);color-scheme:light;
  font:12px/1.45 ui-sans-serif,system-ui,"Segoe UI","Microsoft YaHei",sans-serif}
.hw-mtitle{display:flex;align-items:center;justify-content:space-between;font-weight:700;font-size:13px;color:#203170;margin-bottom:6px}
.hw-mclose{border:none;background:transparent;color:#7c8bb8;font-size:16px;cursor:pointer;line-height:1;padding:0 2px}
.hw-mrow{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0}
.hw-mlab{color:#41528a;white-space:nowrap}
.hw-mgroup{margin-top:6px;padding-top:6px;border-top:1px dashed #cbd5ee}
.hw-mslider{flex:1;accent-color:#203170;min-width:90px}
.hw-mval{width:44px;text-align:right;color:#7c8bb8;font-variant-numeric:tabular-nums}
.hw-mselect,.hw-mnum{border:1px solid #b9c4e4;border-radius:6px;background:#fff;color:#22315c;font-size:12px;padding:2px 4px}
.hw-mnum{width:64px;text-align:right}
.hw-mbtn{border:1px solid #203170;background:#203170;color:#fff;border-radius:6px;font-size:11px;padding:3px 8px;cursor:pointer}
.hw-mbtn.ghost{background:#fff;color:#203170}
.hw-mcheck{accent-color:#203170;width:14px;height:14px;margin:0}
.hw-mhist{max-height:110px;overflow:auto;margin-top:4px;font-variant-numeric:tabular-nums;color:#41528a}
.hw-mhist div{display:flex;justify-content:space-between;padding:1px 0}
.hw-mnote{color:#8c9ac2;font-size:11px;margin-top:2px}
.hw-mfoot{text-align:center;color:#a6b2d3;font-size:10px;margin-top:8px}
`

// ---------- helpers ---------------------------------------------------------
function fmtMoney(currency, value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const cur = String(currency || 'CNY').toUpperCase()
  if (cur === 'CNY') return '¥ ' + n.toFixed(2)
  return n.toFixed(2) + ' ' + cur
}

function fmtAmount(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '¥ —'
  if (n > 0 && n < 0.005) return '< ¥ 0.01'
  if (n < 0.1) return '¥ ' + n.toFixed(4)
  return '¥ ' + n.toFixed(2)
}

function fmtRemain(ms) {
  const mins = Math.max(0, Math.round(ms / 60000))
  if (mins < 1) return '不到 1 分钟'
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h >= 24) return Math.floor(h / 24) + ' 天 ' + (h % 24) + ' 小时'
  if (h > 0) return h + ' 小时 ' + m + ' 分'
  return m + ' 分钟'
}

function fmtTokens(n) {
  const v = Number(n) || 0
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M'
  if (v >= 1000) return (v / 1000).toFixed(1) + 'k'
  return String(v)
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3)
}

function pickWeighted(items) {
  const total = items.reduce((s, it) => s + it.w, 0)
  let r = Math.random() * total
  for (const it of items) {
    r -= it.w
    if (r <= 0) return it
  }
  return items[items.length - 1]
}

function priceTableFor(model) {
  const m = String(model || '').toLowerCase()
  if (PRICING[m]) return PRICING[m]
  for (const key of Object.keys(PRICING)) {
    if (key !== '_default' && m.indexOf(key) !== -1) return PRICING[key]
  }
  return PRICING._default
}

function costOf(model, usage, isPeak) {
  const table = priceTableFor(model)
  const idx = isPeak ? 1 : 0
  const input = Math.max(0, Number(usage.input_tokens) || 0)
  const output = Math.max(0, Number(usage.output_tokens) || 0)
  const cacheRead = Math.max(0, Number(usage.cache_read_tokens) || 0)
  return (cacheRead / 1e6) * table.hit[idx] + (input / 1e6) * table.miss[idx] + (output / 1e6) * table.out[idx]
}

function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}

export default {
  id: 'whale-widget',
  name: '小鲸鱼余额挂件',
  register(ctx) {
    if (document.getElementById(ID + '-root')) return

    const style = el('style')
    style.id = ID + '-style'
    style.textContent = CSS
    document.head.appendChild(style)

    const root = el('div', 'hw-root')
    root.id = ID + '-root'
    root.innerHTML =
      '<div class="hw-body">' +
        '<img class="hw-img" src="' + ASSETS.whale + '" alt="" draggable="false" title="DeepSeek 余额 · 点击刷新">' +
        '<div class="hw-bubble">' +
          '<svg viewBox="0 0 1026 700" preserveAspectRatio="none" aria-hidden="true">' +
            '<ellipse cx="454" cy="247" rx="373" ry="232"></ellipse>' +
            '<ellipse cx="356" cy="472" rx="56" ry="18" transform="rotate(10 356 472)"></ellipse>' +
            '<ellipse cx="352" cy="561" rx="37.5" ry="26"></ellipse>' +
            '<ellipse cx="442" cy="646" rx="24.5" ry="18"></ellipse>' +
          '</svg>' +
          '<img class="hw-gif" src="' + ASSETS.rua + '" alt="">' +
          '<div class="hw-text"></div>' +
        '</div>' +
      '</div>' +
      '<button class="hw-menubtn" type="button" title="小鲸鱼设置（右键 / 长按鲸鱼也可以）" aria-label="小鲸鱼设置">⋯</button>'
    document.body.appendChild(root)

    const menu = el('div', 'hw-menu')
    menu.id = ID + '-menu'
    document.body.appendChild(menu)

    const body = root.querySelector('.hw-body')
    const img = root.querySelector('.hw-img')
    const elText = root.querySelector('.hw-text')
    const elGif = root.querySelector('.hw-gif')
    const btnMenu = root.querySelector('.hw-menubtn')

    const storedCfg = ctx.storage.get('cfg', {}) || {}
    const cfg = Object.assign({}, DEFAULTS, storedCfg)
    const storedLayout = ctx.storage.get('layout', {}) || {}

    const state = {
      left: Number.isFinite(storedLayout.left) ? storedLayout.left : null,
      top: Number.isFinite(storedLayout.top) ? storedLayout.top : null,
      snapH: storedLayout.snapH === 'l' || storedLayout.snapH === 'r' ? storedLayout.snapH : 'r',
      snapV: storedLayout.snapV === 't' || storedLayout.snapV === 'b' ? storedLayout.snapV : 'b',
      size: { w: 183, h: 125 },
      data: null,
      shown: null,
      rollRaf: 0,
      hideTimer: 0,
      drag: null,
      longTimer: 0,
      longFired: false,
      menuOpen: false,
      mode: 'none',          // none | normal | random | cost | alert
      lastRandom: -1,
      lastError: '',
      alerted: { day: '', alert: '', budget: '' },
      prevUsage: null,
      prevSession: null,
      busyPrev: false,
    }

    // ---- 音效 -------------------------------------------------------------
    const audioCache = new Map()
    function audioFor(src) {
      let a = audioCache.get(src)
      if (!a) {
        a = new Audio(src)
        a.preload = 'auto'
        audioCache.set(src, a)
      }
      return a
    }
    function playSound(src) {
      const vol = Math.max(0, Math.min(1, Number(cfg.volume) || 0))
      if (vol <= 0 || !src) return
      try {
        const a = audioFor(src)
        a.pause()
        a.currentTime = 0
        a.volume = vol
        const p = a.play()
        if (p && p.catch) p.catch(() => {})
      } catch (e) {}
    }
    function playPress() {
      if (!cfg.soundOn) return
      playSound(cfg.soundSet === 'fx1' ? ASSETS.pressFx : ASSETS.pressDuck)
    }
    function playRelease() {
      if (!cfg.soundOn) return
      playSound(cfg.soundSet === 'fx1' ? ASSETS.releaseFx : ASSETS.releaseDuck)
    }
    function playTaskEnd() {
      if (cfg.taskEnd === 'off') return
      playSound(cfg.taskEnd === 'a' ? ASSETS.taskA : ASSETS.taskOrb)
    }

    // ---- 布局 -------------------------------------------------------------
    function saveCfg() {
      ctx.storage.set('cfg', cfg)
    }
    function saveLayout() {
      ctx.storage.set('layout', {
        left: state.left, top: state.top,
        snapH: state.snapH, snapV: state.snapV,
      })
    }
    function baseSize() {
      const small = Math.min(window.innerWidth, window.innerHeight)
      const auto = Math.min(250, small * 0.28) * Number(cfg.scale || 1.5)
      return Math.min(625, Math.max(122, auto))
    }
    function layout() {
      const vw = window.innerWidth
      const vh = window.innerHeight
      const base = baseSize()
      const w = base
      const h = base * 700 / 1026
      state.size = { w, h }
      root.style.setProperty('--u', (base / 1026) + 'px')
      root.style.width = w + 'px'
      root.style.height = h + 'px'
      let left = state.left
      let top = state.top
      if (cfg.snapOn !== false) {
        if (state.snapH === 'l') left = 0
        else if (state.snapH === 'r') left = vw - w
        if (state.snapV === 't') top = 0
        else if (state.snapV === 'b') top = vh - h
      }
      if (!Number.isFinite(left)) left = vw - w
      if (!Number.isFinite(top)) top = vh - h
      left = Math.max(0, Math.min(vw - w, left))
      top = Math.max(0, Math.min(vh - h, top))
      state.left = left
      state.top = top
      root.style.left = left + 'px'
      root.style.top = top + 'px'
      root.classList.toggle('hw-left', cfg.snapOn !== false && state.snapH === 'l')
      root.classList.toggle('hw-nomenu', cfg.menuButton === false)
      root.classList.toggle('hw-menu-open', state.menuOpen)
      if (state.menuOpen) positionMenu()
    }

    // ---- 气泡内容 -----------------------------------------------------------
    function peakHtml(peak) {
      if (!peak) return ''
      const phase = peak.is_peak
        ? '<span class="hw-phase-peak">高峰时段</span>'
        : '<span class="hw-phase-off">空闲时段</span>'
      let tail = ''
      if (Number.isFinite(peak.next_change_at)) {
        const remain = peak.next_change_at - Date.now()
        tail = '<br>' + fmtRemain(remain) + '后' + (peak.next_is_peak ? '转高峰' : '转空闲')
      }
      return phase + tail
    }

    function renderNormal() {
      const d = state.data
      elGif.classList.remove('hw-gif-on')
      if (!d) {
        elText.innerHTML =
          '<div class="hw-a">总余额</div>' +
          '<div class="hw-b">…</div>' +
          '<div class="hw-c hw-today">' + (state.lastError || '加载中…') + '</div>' +
          '<div class="hw-c hw-peak">峰谷 —</div>'
        return
      }
      const today = d.today || {}
      elText.innerHTML =
        '<div class="hw-a">总余额</div>' +
        '<div class="hw-b">' + fmtMoney(d.currency, state.shown === null ? d.total : state.shown) + '</div>' +
        '<div class="hw-c hw-today">今日已用 ' + fmtMoney(d.currency, today.spent || 0) + (today.partial ? '*' : '') + '</div>' +
        '<div class="hw-c hw-peak">' + peakHtml(d.peak) + '</div>'
    }

    function tickPeak() {
      if (state.mode !== 'normal' || !state.data) return
      const node = elText.querySelector('.hw-peak')
      if (node) node.innerHTML = peakHtml(state.data.peak)
    }

    function renderRandom() {
      const segs = RANDOM_SEGMENTS
      let idx = 0
      for (let i = 0; i < 8; i++) {
        idx = segs.indexOf(pickWeighted(segs))
        if (idx !== state.lastRandom) break
      }
      state.lastRandom = idx
      const seg = segs[idx]
      elGif.classList.remove('hw-gif-on')
      if (seg.kind === 'meta') {
        renderNormal()
        return
      }
      if (seg.kind === 'gif') {
        elGif.classList.add('hw-gif-on')
        elText.innerHTML = '<div class="hw-c">rua～ 给主人揉揉</div>'
        return
      }
      const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
      if (seg.kind === 'seq') {
        const lines = pick(seg.items)
        elText.innerHTML = lines.map((t, i) =>
          '<div class="' + (i === 1 ? 'hw-p hw-cost' : 'hw-a') + '">' + escapeHtml(t) + '</div>'
        ).join('')
        return
      }
      const text = pick(seg.items)
      elText.innerHTML = '<div class="' + (seg.kind === 'b' ? 'hw-p' : 'hw-a') + '">' + escapeHtml(text) + '</div>'
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    }

    function renderCost(c) {
      elGif.classList.remove('hw-gif-on')
      elText.innerHTML =
        '<div class="hw-a">上一轮对话消耗</div>' +
        '<div class="hw-b hw-cost">' + fmtAmount(c.cost) + '</div>' +
        '<div class="hw-c">入 ' + fmtTokens(c.input + c.cacheRead) + ' · 出 ' + fmtTokens(c.output) + '</div>'
    }

    function renderAlert(kind, title, big, sub) {
      elGif.classList.remove('hw-gif-on')
      elText.innerHTML =
        '<div class="hw-a">' + escapeHtml(title) + '</div>' +
        '<div class="hw-b hw-cost">' + escapeHtml(big) + '</div>' +
        '<div class="hw-c">' + escapeHtml(sub) + '</div>'
    }

    // ---- 数字滚动 -----------------------------------------------------------
    function rollTo(target) {
      if (!Number.isFinite(target)) return
      const cur = (state.data && state.data.currency) || 'CNY'
      const node = elText.querySelector('.hw-b')
      if (state.shown === null || !Number.isFinite(state.shown) || Math.abs(target - state.shown) < 1e-9) {
        state.shown = target
        if (node && state.mode === 'normal') node.textContent = fmtMoney(cur, target)
        return
      }
      if (state.rollRaf) cancelAnimationFrame(state.rollRaf)
      const from = state.shown
      const start = performance.now()
      const dur = 700
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur)
        const v = from + (target - from) * easeOutCubic(t)
        state.shown = v
        const n = elText.querySelector('.hw-b')
        if (n && state.mode === 'normal') n.textContent = fmtMoney(cur, v)
        if (t < 1) state.rollRaf = requestAnimationFrame(step)
        else {
          state.shown = target
          const n2 = elText.querySelector('.hw-b')
          if (n2 && state.mode === 'normal') n2.textContent = fmtMoney(cur, target)
          state.rollRaf = 0
        }
      }
      state.rollRaf = requestAnimationFrame(step)
    }

    // ---- 气泡开关 -----------------------------------------------------------
    function scheduleHide(ms) {
      if (state.hideTimer) state.hideTimer()
      state.hideTimer = ms > 0
        ? ctx.setTimeout(() => { state.hideTimer = 0; closeBubble() }, ms)
        : 0
    }
    function openBubble(mode, hideMs) {
      state.mode = mode
      root.classList.add('hw-open')
      scheduleHide(hideMs)
    }
    function closeBubble() {
      state.mode = 'none'
      root.classList.remove('hw-open')
      elGif.classList.remove('hw-gif-on')
      if (state.hideTimer) { state.hideTimer(); state.hideTimer = 0 }
    }
    function showNormal() {
      if (cfg.bubbleOn === false) return
      state.mode = 'normal'
      renderNormal()
      rollTo(state.data ? Number(state.data.total) : null)
      openBubble('normal', NORMAL_HIDE_MS)
    }
    function showRandom() {
      state.mode = 'random'
      renderRandom()
      openBubble('random', NORMAL_HIDE_MS)
    }
    function showCost(c) {
      state.mode = 'cost'
      renderCost(c)
      const sec = Number(cfg.turnCostCloseSec)
      openBubble('cost', Number.isFinite(sec) && sec > 0 ? sec * 1000 : 0)
    }
    function showAlert(title, big, sub) {
      state.mode = 'alert'
      renderAlert('alert', title, big, sub)
      openBubble('alert', ALERT_HIDE_MS)
    }

    // ---- 数据 -------------------------------------------------------------
    async function refresh(manual) {
      try {
        const res = await ctx.rest('/balance')
        if (res && res.ok) {
          const prev = state.data ? Number(state.data.total) : null
          state.lastError = ''
          state.data = res
          const cur = Number(res.total)
          if (state.mode === 'normal') renderNormal()
          else if (state.mode === 'none') {
            // keep the (hidden) bubble text in sync so the next open shows fresh numbers
            state.shown = cur
            renderNormal()
          }
          rollTo(cur)
          if (res.stale && state.mode === 'normal') {
            const t = elText.querySelector('.hw-today')
            if (t) t.textContent = '今日已用 ' + fmtMoney(res.currency, (res.today || {}).spent || 0) + ' · 缓存'
          }
          const changed = prev !== null && Math.abs(prev - cur) > 1e-9
          if (manual && state.mode === 'none') showNormal()
          else if (changed && state.mode === 'none' && cfg.bubbleOn !== false) showNormal()
          checkAlerts()
        } else {
          state.lastError = (res && res.error) || '余额读取失败'
          if (!state.data) {
            if (state.mode === 'none') renderNormal()
            else elText.innerHTML = '<div class="hw-a">总余额</div><div class="hw-b">—</div><div class="hw-c">' +
              escapeHtml(state.lastError) + '</div>'
          } else {
            const t = elText.querySelector('.hw-today')
            if (t && state.mode === 'normal') t.textContent = state.lastError
          }
          if (manual && state.mode === 'none') showNormal()
        }
      } catch (err) {
        state.lastError = '后端不可用：' + (err && err.message ? err.message : err)
        if (!state.data) {
          renderNormal()
          if (state.mode === 'none') openBubble('normal', NORMAL_HIDE_MS)
        }
      }
    }

    function checkAlerts() {
      const d = state.data
      if (!d) return
      const day = (d.today && d.today.day) || ''
      const total = Number(d.total)
      if (cfg.alertOn && Number.isFinite(total) && total < Number(cfg.alertBelow) && state.alerted.alert !== day) {
        state.alerted.alert = day
        showAlert('余额预警', fmtMoney(d.currency, total), '低于 ' + fmtMoney(d.currency, cfg.alertBelow) + '，快去充值啦')
        return
      }
      const spent = Number((d.today || {}).spent || 0)
      if (cfg.budgetOn && spent >= Number(cfg.budgetToday) && state.alerted.budget !== day) {
        state.alerted.budget = day
        showAlert('今日预算', fmtMoney(d.currency, spent), '已达预算 ' + fmtMoney(d.currency, cfg.budgetToday))
      }
    }

    // ---- 每轮消耗（poll focusedUsage） ---------------------------------------
    function num(v) {
      const n = Number(v)
      return Number.isFinite(n) ? n : 0
    }
    function countersOf(u) {
      return {
        input_tokens: num(u && u.input_tokens),
        output_tokens: num(u && u.output_tokens),
        cache_read_tokens: num(u && u.cache_read_tokens),
      }
    }
    function pollUsage() {
      let busy = false
      let usage = null
      let sid = null
      try {
        busy = !!(host.state.busy && host.state.busy.get())
        usage = (host.state.focusedUsage && host.state.focusedUsage.get()) || null
        sid = host.state.focusedSessionId ? host.state.focusedSessionId.get() : null
      } catch (e) {
        return
      }
      const cur = countersOf(usage)
      if (sid !== state.prevSession || !state.prevUsage) {
        state.prevSession = sid
        state.prevUsage = cur
        state.busyPrev = busy
        return
      }
      if (state.busyPrev && !busy) {
        const delta = {
          input_tokens: Math.max(0, cur.input_tokens - state.prevUsage.input_tokens),
          output_tokens: Math.max(0, cur.output_tokens - state.prevUsage.output_tokens),
          cache_read_tokens: Math.max(0, cur.cache_read_tokens - state.prevUsage.cache_read_tokens),
        }
        state.prevUsage = cur
        if (delta.input_tokens + delta.output_tokens + delta.cache_read_tokens > 0) {
          const model = (usage && usage.model) || ''
          const isPeak = !!(state.data && state.data.peak && state.data.peak.is_peak)
          const cost = costOf(model, delta, isPeak)
          playTaskEnd()
          if (cfg.turnCostOn) {
            showCost({
              cost,
              input: delta.input_tokens,
              output: delta.output_tokens,
              cacheRead: delta.cache_read_tokens,
            })
          }
        } else if (cfg.turnCostOn) {
          playTaskEnd()
        }
      } else if (!busy) {
        state.prevUsage = cur
      }
      state.busyPrev = busy
    }

    // ---- 拖拽 / 吸附 ---------------------------------------------------------
    function onPointerDown(ev) {
      if (ev.button !== undefined && ev.button !== 0) return
      if (ev.target !== img) return
      ev.preventDefault()
      state.drag = {
        id: ev.pointerId,
        startX: ev.clientX, startY: ev.clientY,
        originX: state.left, originY: state.top,
        moved: false,
      }
      root.classList.add('hw-drag')
      body.classList.add('hw-press')
      state.longFired = false
      playPress()
      if (state.longTimer) state.longTimer()
      state.longTimer = ctx.setTimeout(() => {
        state.longTimer = 0
        const d = state.drag
        if (!d || d.moved) return
        state.longFired = true
        body.classList.remove('hw-press')
        root.classList.remove('hw-drag')
        openMenu({ x: d.startX - 130, y: d.startY - 30 })
      }, LONG_PRESS_MS)
      try { root.setPointerCapture(ev.pointerId) } catch (e) {}
    }
    function onPointerMove(ev) {
      const d = state.drag
      if (!d || ev.pointerId !== d.id) return
      const dx = ev.clientX - d.startX
      const dy = ev.clientY - d.startY
      if (!d.moved && dx * dx + dy * dy >= DRAG_SLOP_SQ) {
        d.moved = true
        if (state.longTimer) { state.longTimer(); state.longTimer = 0 }
      }
      if (!d.moved) return
      const vw = window.innerWidth
      const vh = window.innerHeight
      state.left = Math.max(-state.size.w * 0.4, Math.min(vw - state.size.w * 0.6, d.originX + dx))
      state.top = Math.max(0, Math.min(vh - state.size.h * 0.6, d.originY + dy))
      root.style.left = state.left + 'px'
      root.style.top = state.top + 'px'
    }
    function onPointerUp(ev) {
      const d = state.drag
      if (!d || (ev.pointerId !== undefined && ev.pointerId !== d.id)) return
      state.drag = null
      root.classList.remove('hw-drag')
      body.classList.remove('hw-press')
      if (state.longTimer) { state.longTimer(); state.longTimer = 0 }
      if (state.longFired) { state.longFired = false; return }
      playRelease()
      try { root.releasePointerCapture(d.id) } catch (e) {}
      if (!d.moved) {
        if (state.mode === 'none') {
          showNormal()
          refresh(true)
        } else if (state.mode === 'normal' || state.mode === 'cost' || state.mode === 'alert') {
          showRandom()
        } else {
          closeBubble()
        }
        return
      }
      if (cfg.snapOn !== false) {
        const vw = window.innerWidth
        const vh = window.innerHeight
        const cx = state.left + state.size.w / 2
        const cy = state.top + state.size.h / 2
        state.snapH = cx < vw * SNAP_FRACTION ? 'l' : cx > vw * (1 - SNAP_FRACTION) ? 'r' : null
        state.snapV = cy < vh * SNAP_FRACTION ? 't' : cy > vh * (1 - SNAP_FRACTION) ? 'b' : null
      } else {
        state.snapH = null
        state.snapV = null
      }
      layout()
      saveLayout()
    }

    // ---- 设置菜单 -----------------------------------------------------------
    function positionMenu() {
      const rect = root.getBoundingClientRect()
      const mw = menu.offsetWidth || 270
      const mh = menu.offsetHeight || 320
      let left = state.snapH === 'l' ? rect.left : rect.right - mw
      left = Math.max(8, Math.min(window.innerWidth - mw - 8, left))
      let top = rect.top - mh - 6
      if (top < 8) top = Math.min(window.innerHeight - mh - 8, rect.bottom + 6)
      menu.style.left = Math.max(8, left) + 'px'
      menu.style.top = Math.max(8, top) + 'px'
    }

    function onCfgChanged() {
      saveCfg()
      layout()
      if (state.mode === 'normal') renderNormal()
    }

    function row(label, node) {
      const r = el('div', 'hw-mrow')
      r.appendChild(el('span', 'hw-mlab', label))
      r.appendChild(node)
      return r
    }
    function slider(min, max, step, value, fmt, onInput) {
      const wrap = el('div', 'hw-mrow')
      const input = el('input', 'hw-mslider')
      input.type = 'range'
      input.min = String(min)
      input.max = String(max)
      input.step = String(step)
      input.value = String(value)
      const out = el('span', 'hw-mval', fmt(value))
      input.addEventListener('input', () => {
        const v = Number(input.value)
        out.textContent = fmt(v)
        onInput(v)
      })
      wrap.style.flex = '1'
      wrap.style.justifyContent = 'flex-end'
      wrap.appendChild(input)
      wrap.appendChild(out)
      return wrap
    }
    function checkbox(value, onChange) {
      const input = el('input', 'hw-mcheck')
      input.type = 'checkbox'
      input.checked = !!value
      input.addEventListener('change', () => onChange(input.checked))
      return input
    }
    function select(options, value, onChange) {
      const sel = el('select', 'hw-mselect')
      for (const [val, label] of options) {
        const o = document.createElement('option')
        o.value = val
        o.textContent = label
        if (val === value) o.selected = true
        sel.appendChild(o)
      }
      sel.addEventListener('change', () => onChange(sel.value))
      return sel
    }
    function numInput(min, max, step, value, onChange) {
      const input = el('input', 'hw-mnum')
      input.type = 'number'
      input.min = String(min)
      input.max = String(max)
      input.step = String(step)
      input.value = String(value)
      input.addEventListener('change', () => {
        const v = Number(input.value)
        if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)))
      })
      return input
    }

    function buildMenu() {
      menu.innerHTML = ''
      const title = el('div', 'hw-mtitle')
      title.appendChild(el('span', '', '小鲸鱼设置'))
      const xClose = el('button', 'hw-mclose', '×')
      xClose.type = 'button'
      xClose.addEventListener('click', closeMenu)
      title.appendChild(xClose)
      menu.appendChild(title)

      menu.appendChild(row('大小', slider(0.6, 2.5, 0.1, cfg.scale, (v) => v.toFixed(1), (v) => {
        cfg.scale = v
        onCfgChanged()
      })))
      menu.appendChild(row('音量', slider(0, 1, 0.05, cfg.volume, (v) => Math.round(v * 100) + '%', (v) => {
        cfg.volume = v
        saveCfg()
      })))
      menu.appendChild(row('音效', select([
        ['duck', '小黄鸭'], ['fx1', '音效1'], ['off', '关闭'],
      ], cfg.soundOn ? cfg.soundSet : 'off', (v) => {
        cfg.soundOn = v !== 'off'
        if (v !== 'off') cfg.soundSet = v
        saveCfg()
      })))
      menu.appendChild(row('结束音', select([
        ['orb', 'Minecraft 经验球'], ['a', '提示音 A'], ['off', '关闭'],
      ], cfg.taskEnd, (v) => {
        cfg.taskEnd = v
        saveCfg()
        playTaskEnd()
      })))

      const g1 = el('div', 'hw-mgroup')
      const r1 = el('div', 'hw-mrow')
      const lab1 = el('label', 'hw-mlab')
      const cb1 = checkbox(cfg.bubbleOn !== false, (v) => { cfg.bubbleOn = v; saveCfg() })
      lab1.appendChild(cb1)
      lab1.appendChild(document.createTextNode(' 气泡'))
      r1.appendChild(lab1)
      const lab2 = el('label', 'hw-mlab')
      const cb2 = checkbox(cfg.snapOn !== false, (v) => { cfg.snapOn = v; onCfgChanged() })
      lab2.appendChild(cb2)
      lab2.appendChild(document.createTextNode(' 吸附'))
      r1.appendChild(lab2)
      g1.appendChild(r1)

      const r2 = el('div', 'hw-mrow')
      const lab3 = el('label', 'hw-mlab')
      const cb3 = checkbox(cfg.turnCostOn !== false, (v) => { cfg.turnCostOn = v; saveCfg() })
      lab3.appendChild(cb3)
      lab3.appendChild(document.createTextNode(' 每轮消耗提示'))
      r2.appendChild(lab3)
      const autoWrap = el('span', 'hw-mlab', '自动关')
      r2.appendChild(autoWrap)
      r2.appendChild(numInput(0, 600, 1, cfg.turnCostCloseSec, (v) => { cfg.turnCostCloseSec = v; saveCfg() }))
      r2.appendChild(el('span', 'hw-mlab', '秒'))
      g1.appendChild(r2)

      const r3 = el('div', 'hw-mrow')
      const lab4 = el('label', 'hw-mlab')
      const cb4 = checkbox(cfg.alertOn, (v) => { cfg.alertOn = v; saveCfg(); checkAlerts() })
      lab4.appendChild(cb4)
      lab4.appendChild(document.createTextNode(' 余额预警低于'))
      r3.appendChild(lab4)
      r3.appendChild(numInput(0, 100000, 0.5, cfg.alertBelow, (v) => { cfg.alertBelow = v; saveCfg() }))
      r3.appendChild(el('span', 'hw-mlab', '元'))
      g1.appendChild(r3)

      const r4 = el('div', 'hw-mrow')
      const lab5 = el('label', 'hw-mlab')
      const cb5 = checkbox(cfg.budgetOn, (v) => { cfg.budgetOn = v; saveCfg(); checkAlerts() })
      lab5.appendChild(cb5)
      lab5.appendChild(document.createTextNode(' 今日预算达到'))
      r4.appendChild(lab5)
      r4.appendChild(numInput(0, 100000, 1, cfg.budgetToday, (v) => { cfg.budgetToday = v; saveCfg(); checkAlerts() }))
      r4.appendChild(el('span', 'hw-mlab', '元'))
      g1.appendChild(r4)

      const r5 = el('div', 'hw-mrow')
      const lab6 = el('label', 'hw-mlab')
      const cb6 = checkbox(cfg.menuButton !== false, (v) => { cfg.menuButton = v; onCfgChanged() })
      lab6.appendChild(cb6)
      lab6.appendChild(document.createTextNode(' 显示 ⋯ 按钮'))
      r5.appendChild(lab6)
      r5.appendChild(el('span', 'hw-mnote', '隐藏后右键鲸鱼开菜单'))
      g1.appendChild(r5)
      menu.appendChild(g1)

      const g2 = el('div', 'hw-mgroup')
      const spent = state.data && state.data.today ? Number(state.data.today.spent || 0) : 0
      const recRow = el('div', 'hw-mrow')
      recRow.appendChild(el('span', 'hw-mlab', '今日已用校正'))
      const recInput = numInput(0, 100000, 0.01, Number(spent.toFixed(2)), () => {})
      const recBtn = el('button', 'hw-mbtn', '校正')
      recBtn.type = 'button'
      recBtn.addEventListener('click', async () => {
        recBtn.disabled = true
        try {
          const res = await ctx.rest('/reconcile', { method: 'POST', body: { spent: Number(recInput.value) } })
          if (res && res.ok && state.data) {
            state.data.today = res.today
            if (state.mode === 'normal') renderNormal()
            buildMenu()
          }
        } catch (e) {}
        recBtn.disabled = false
      })
      recRow.appendChild(recInput)
      recRow.appendChild(recBtn)
      g2.appendChild(recRow)
      g2.appendChild(el('div', 'hw-mnote', '* 今日已用按余额下降观测累计，可在此校正为实际值'))
      const hist = el('div', 'hw-mhist')
      const days = (state.data && state.data.history) || []
      for (const row of days.slice().reverse()) {
        const line = document.createElement('div')
        line.appendChild(el('span', '', row.day))
        line.appendChild(el('span', '', fmtMoney((state.data && state.data.currency) || 'CNY', row.spent)))
        hist.appendChild(line)
      }
      if (!days.length) hist.appendChild(el('div', 'hw-mnote', '暂无记录'))
      g2.appendChild(el('div', 'hw-mlab', '近 7 天'))
      g2.appendChild(hist)
      menu.appendChild(g2)

      menu.appendChild(el('div', 'hw-mfoot', 'whale-widget · Hermes 桌面版'))
    }

    function openMenu(at) {
      buildMenu()
      state.menuOpen = true
      root.classList.add('hw-menu-open')
      menu.style.display = 'block'
      positionMenu()
      if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) {
        const mw = menu.offsetWidth
        const mh = menu.offsetHeight
        menu.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, at.x)) + 'px'
        menu.style.top = Math.max(8, Math.min(window.innerHeight - mh - 8, at.y)) + 'px'
      }
    }
    function closeMenu() {
      state.menuOpen = false
      root.classList.remove('hw-menu-open')
      menu.style.display = 'none'
    }

    // ---- 事件 -------------------------------------------------------------
    ctx.addEventListener(root, 'pointerdown', onPointerDown)
    ctx.addEventListener(root, 'pointermove', onPointerMove)
    ctx.addEventListener(root, 'pointerup', onPointerUp)
    ctx.addEventListener(root, 'pointercancel', onPointerUp)
    ctx.addEventListener(window, 'contextmenu', (ev) => {
      const t = ev.target
      if (!t || !root.contains(t)) return
      ev.preventDefault()
      ev.stopPropagation()
      if (state.menuOpen) closeMenu()
      else openMenu({ x: ev.clientX - 130, y: ev.clientY - 30 })
    }, true)
    ctx.addEventListener(btnMenu, 'click', (ev) => {
      ev.stopPropagation()
      if (state.menuOpen) closeMenu()
      else openMenu()
    })
    ctx.addEventListener(document, 'pointerdown', (ev) => {
      if (!state.menuOpen) return
      if (menu.contains(ev.target) || root.contains(ev.target)) return
      closeMenu()
    })
    ctx.addEventListener(document, 'keydown', (ev) => {
      if (ev.key === 'Escape' && state.menuOpen) closeMenu()
    })
    ctx.addEventListener(window, 'resize', () => layout())

    layout()
    renderNormal()
    ctx.setInterval(tickPeak, 1000)
    ctx.setInterval(() => refresh(false), AUTO_REFRESH_MS)
    ctx.setInterval(pollUsage, USAGE_POLL_MS)
    refresh(false)

    ctx.onDispose(() => {
      if (state.rollRaf) cancelAnimationFrame(state.rollRaf)
      closeMenu()
      menu.remove()
      root.remove()
      style.remove()
    })
  },
}
