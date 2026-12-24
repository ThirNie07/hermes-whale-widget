// Functional test for desktop-src/widget.src.js without Hermes.
// Run:  cd tests && npm install && npm test
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..', 'desktop-src', 'widget.src.js')

// ---- fake DOM --------------------------------------------------------------
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  pretendToBeVisual: true,
  url: 'http://localhost/',
})
Object.defineProperty(dom.window, 'innerWidth', { value: 1200, configurable: true })
Object.defineProperty(dom.window, 'innerHeight', { value: 800, configurable: true })

globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Element = dom.window.Element
globalThis.Node = dom.window.Node
globalThis.performance = dom.window.performance
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window)
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window)
globalThis.window.getComputedStyle = dom.window.getComputedStyle.bind(dom.window)

class FakeAudio {
  constructor(src) { this.src = src; this.volume = 1; this.currentTime = 0; this.played = 0 }
  play() { this.played++; return Promise.resolve() }
  pause() {}
}
globalThis.Audio = FakeAudio

// ---- fake host atoms -------------------------------------------------------
function atom(v) { return { get: () => v } }
const hostState = {
  busy: false,
  usage: null,
  sessionId: 's1',
}
globalThis.__hwHost = {
  state: {
    busy: atom(false),
    focusedUsage: atom(null),
    focusedSessionId: atom('s1'),
  },
}
function setHost({ busy, usage, sessionId }) {
  if (busy !== undefined) globalThis.__hwHost.state.busy = atom(busy)
  if (usage !== undefined) globalThis.__hwHost.state.focusedUsage = atom(usage)
  if (sessionId !== undefined) globalThis.__hwHost.state.focusedSessionId = atom(sessionId)
}

// ---- fake plugin context ---------------------------------------------------
const storage = new Map()
const timers = new Map()
let timerSeq = 0
let now = 0
const restCalls = []

function makeCtx(balancePayload) {
  return {
    storage: {
      get: (k, d) => (storage.has(k) ? JSON.parse(JSON.stringify(storage.get(k))) : d),
      set: (k, v) => storage.set(k, JSON.parse(JSON.stringify(v))),
      remove: (k) => storage.delete(k),
    },
    rest: async (p, opts) => {
      restCalls.push({ path: p, opts })
      if (p === '/balance') return JSON.parse(JSON.stringify(balancePayload()))
      if (p === '/reconcile') {
        const spent = opts && opts.body ? opts.body.spent : 0
        balancePayload().today.spent = spent
        return { ok: true, today: balancePayload().today }
      }
      throw new Error('unexpected rest path ' + p)
    },
    setTimeout: (fn, ms) => {
      const id = ++timerSeq
      timers.set(id, { fn, due: now + ms, every: 0 })
      return () => timers.delete(id)
    },
    setInterval: (fn, ms) => {
      const id = ++timerSeq
      timers.set(id, { fn, due: now + ms, every: ms })
      return () => timers.delete(id)
    },
    addEventListener: (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts)
      return () => target.removeEventListener(type, fn, opts)
    },
    onDispose: (fn) => { ctxDisposers.push(fn) },
    register: () => () => {},
    os: {},
    pet: {},
  }
}
const ctxDisposers = []

async function flush() {
  await new Promise((r) => setImmediate(r))
  await new Promise((r) => setImmediate(r))
}

async function advance(ms) {
  await flush()
  const target = now + ms
  for (;;) {
    let next = null
    for (const [id, t] of timers) {
      if (t.due <= target && (next === null || t.due < next.t.due)) next = { id, t }
    }
    if (!next) break
    now = next.t.due
    if (next.t.every > 0) next.t.due = now + next.t.every
    else timers.delete(next.id)
    next.t.fn()
    // let async work settle
    await new Promise((r) => setImmediate(r))
  }
  now = target
}

// ---- load plugin module ----------------------------------------------------
let code = fs.readFileSync(SRC, 'utf8')
code = code.replace("import { host } from '@hermes/plugin-sdk'", 'const host = globalThis.__hwHost')
code = code.replaceAll("'__WHALE_SRC__'", "'data:image/png;base64,AA=='")
code = code.replaceAll("'__RUA__'", "'data:image/gif;base64,AA=='")
for (const ph of ['__YA1__', '__YA2__', '__D1__', '__D2__', '__ORB__', '__TASK_A__']) {
  code = code.replaceAll(`'${ph}'`, "'data:audio/mpeg;base64,AA=='")
}
const tmp = path.join(os.tmpdir(), `hw-widget-test-${process.pid}.mjs`)
fs.writeFileSync(tmp, code, 'utf8')
const plugin = (await import(pathToFileURL(tmp).href)).default

// ---- fixtures --------------------------------------------------------------
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
function makePayload(overrides = {}) {
  const payload = {
    ok: true,
    currency: 'CNY',
    total: 20.38,
    granted: 0,
    topped_up: 20.38,
    updated_at: Date.now(),
    today: { day: today, spent: 0.35, credits: 0, first_at: Date.now(), last_at: Date.now(), partial: true },
    history: [{ day: today, spent: 0.35 }],
    peak: { is_peak: false, label: '空闲时段', next_change_at: Date.now() + 3600e3, next_is_peak: true },
  }
  return Object.assign(payload, overrides)
}
let payload = makePayload()

// ---- register --------------------------------------------------------------
const ctx = makeCtx(() => payload)
plugin.register(ctx)
await flush() // initial /balance refresh resolves

const root = document.getElementById('hw-root')
const menu = document.getElementById('hw-menu')
assert.ok(root, 'widget root mounted')
assert.ok(menu, 'settings menu mounted')
function clickWhale() {
  const img = root.querySelector('.hw-img')
  img.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, button: 0 }))
  root.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, button: 0 }))
}

const text = () => root.querySelector('.hw-text').textContent
const html = () => root.querySelector('.hw-text').innerHTML

async function test(name, fn) {
  try {
    await fn()
    console.log('ok   -', name)
  } catch (err) {
    console.error('FAIL -', name)
    console.error(err)
    process.exitCode = 1
  }
}

await test('balance + today rendered from /balance', () => {
  assert.equal(restCalls.filter((c) => c.path === '/balance').length, 1)
  assert.match(text(), /总余额/)
  assert.match(text(), /20\.38/)
  assert.match(text(), /今日已用.*0\.35\*/)
})

await test('peak line shows phase + countdown', () => {
  assert.match(text(), /空闲时段/)
  assert.match(text(), /1 小时 0 分后转高峰/)
})

await test('click whale opens normal bubble, second click switches to random, third closes', async () => {
  clickWhale()
  await flush()
  assert.ok(root.classList.contains('hw-open'), 'bubble open after click')
  assert.ok(restCalls.filter((c) => c.path === '/balance').length >= 2, 'click triggers refresh')

  // second click → random segment (not the normal bubble)
  clickWhale()
  assert.ok(root.classList.contains('hw-open'), 'still open on second click')

  // third click → closed
  clickWhale()
  assert.equal(root.classList.contains('hw-open'), false, 'third click closes bubble')
})

await test('bubble auto-closes after 5s', async () => {
  clickWhale()
  await flush()
  assert.ok(root.classList.contains('hw-open'))
  await advance(5100)
  assert.equal(root.classList.contains('hw-open'), false, 'auto closed after 5s')
})

// ---- per-turn cost ---------------------------------------------------------
let pollCount = 0
function turnPollUses(fakeTimer) { pollCount++ }

await test('per-turn cost bubble after busy true → false', async () => {
  // idle baseline: the session's usage counters before the turn starts
  setHost({
    busy: false,
    usage: { input_tokens: 1000, output_tokens: 500, cache_read_tokens: 20000, model: 'deepseek-flash' },
    sessionId: 's1',
  })
  await advance(500) // poll records the baseline
  // turn running: counters grow while busy — no bubble yet
  setHost({
    busy: true,
    usage: { input_tokens: 1500, output_tokens: 900, cache_read_tokens: 30000, model: 'deepseek-flash' },
  })
  await advance(500)
  assert.equal(root.classList.contains('hw-open'), false, 'no cost bubble while busy')

  // turn ends: full-turn delta = in 1000 (2000-1000), cache 20000, out 1000
  setHost({
    busy: false,
    usage: { input_tokens: 2000, output_tokens: 1500, cache_read_tokens: 40000, model: 'deepseek-flash' },
  })
  await advance(500)
  assert.ok(root.classList.contains('hw-open'), 'cost bubble opened on turn end')
  // delta: in 1000, cache 20000, out 1000 @ off-peak flash (1 / 0.02 / 4 per 1M)
  // = 0.001 + 0.0004 + 0.004 = 0.0054
  assert.match(text(), /上一轮对话消耗/)
  assert.match(text(), /¥ 0\.0054/)
  assert.match(text(), /入 21\.0k/)
  assert.match(text(), /出 1\.0k/)
})

await test('cost bubble auto-closes per turnCostCloseSec (default 8s)', async () => {
  assert.ok(root.classList.contains('hw-open'))
  await advance(5100)
  assert.ok(root.classList.contains('hw-open'), 'still open at 5.1s')
  await advance(3100)
  assert.equal(root.classList.contains('hw-open'), false, 'closed after 8s')
})

await test('peak flag from /balance switches cost to peak price', async () => {
  payload = makePayload({ peak: { is_peak: true, label: '高峰时段', next_change_at: Date.now() + 600e3, next_is_peak: false } })
  await advance(60000) // next auto refresh
  setHost({
    busy: true,
    usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, model: 'deepseek-flash' },
  })
  await advance(500)
  setHost({
    busy: false,
    usage: { input_tokens: 1000000, output_tokens: 0, cache_read_tokens: 0, model: 'deepseek-flash' },
  })
  await advance(500)
  // 1M miss input at peak flash = ¥2
  assert.match(text(), /¥ 2\.00/)
  // dismiss (cost → random → closed)
  clickWhale()
  assert.ok(root.classList.contains('hw-open'), 'second bubble open')
  clickWhale()
  assert.equal(root.classList.contains('hw-open'), false, 'dismissed')
})

await test('balance alert below threshold shows once', async () => {
  payload = makePayload({ total: 3.5, today: { day: today, spent: 0.4, credits: 0, first_at: Date.now(), last_at: Date.now(), partial: false } })
  await advance(60000)
  assert.match(text(), /余额预警/)
  assert.match(text(), /3\.50/)
})

await test('settings menu builds controls and reconcile posts', async () => {
  root.querySelector('.hw-menubtn').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  assert.equal(menu.style.display, 'block')
  assert.match(menu.textContent, /小鲸鱼设置/)
  assert.match(menu.textContent, /每轮消耗提示/)
  assert.match(menu.textContent, /今日已用校正/)
  const inputs = menu.querySelectorAll('input')
  assert.ok(inputs.length >= 10, 'menu has controls')
  // reconcile button
  const btn = [...menu.querySelectorAll('button')].find((b) => b.textContent === '校正')
  assert.ok(btn, 'reconcile button present')
  btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  await advance(0)
  assert.ok(restCalls.some((c) => c.path === '/reconcile' && c.opts && c.opts.method === 'POST'), 'reconcile posted')
})

await test('menu button is visible without hover (opacity > 0)', () => {
  const btn = root.querySelector('.hw-menubtn')
  assert.ok(btn, 'menu button exists')
  assert.equal(btn.style.display, '', 'button is not display:none')
  const css = document.getElementById('hw-style').textContent
  assert.match(css, /\.hw-menubtn\{[^}]*opacity:\.55/, 'menubtn has a visible default opacity')
  assert.match(css, /\.hw-root\.hw-menu-open \.hw-menubtn\{[^}]*opacity:1/, 'menu open keeps the button lit')
})

await test('right-click on whale opens the settings menu', async () => {
  // close whatever menu state previous tests left behind
  document.body.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }))
  assert.notEqual(menu.style.display, 'block', 'menu closed before test')
  const img = root.querySelector('.hw-img')
  img.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 700, clientY: 400 }))
  assert.equal(menu.style.display, 'block', 'contextmenu opens menu')
  assert.match(menu.textContent, /小鲸鱼设置/)
  // right-click again closes it
  img.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 700, clientY: 400 }))
  assert.equal(menu.style.display, 'none', 'contextmenu toggles menu closed')
})

await test('long press on whale opens the settings menu (no click sequence)', async () => {
  document.body.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }))
  const img = root.querySelector('.hw-img')
  img.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, button: 0 }))
  await advance(600) // LONG_PRESS_MS = 550
  assert.equal(menu.style.display, 'block', 'long press opens menu')
  root.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, button: 0 }))
  await flush()
  assert.equal(root.classList.contains('hw-open'), false, 'long press does not open the bubble')
})

await test('dispose removes DOM', () => {
  for (const fn of ctxDisposers) fn()
  assert.equal(document.getElementById('hw-root'), null)
  assert.equal(document.getElementById('hw-menu'), null)
})

if (!process.exitCode) console.log('\nall tests passed')
