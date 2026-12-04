/*
 * Prism for Orca v2 — Runtime, Terminal Sync, Companions & Control Panel.
 * Unofficial port of Obsidian Prism (https://github.com/RMvdesi/obsidian-prism, GPL-3.0, by RMvdesi).
 *
 * The injector bundles motion.js + optics.js + runtime.js inside:
 *   (function (PRISM_CSS, PRISM_VERSION) { ... })(css, version)
 * Re-running cleanly replaces the earlier instance in place.
 */
'use strict'

const KEY = 'prism-orca:settings'
const DEFAULTS = {
  enabled: true,
  palette: 'obsidian',
  ambient: 1,
  rim: true,
  caret: true,
  motion: true,
  ripple: true,
  mascots: true,
  terminal: true
}
const LIVE_STATUSES = new Set(['working', 'monitoring', 'permission'])

if (window.__prismOrca && typeof window.__prismOrca.destroy === 'function') {
  try {
    window.__prismOrca.destroy()
  } catch {
    /* a broken earlier instance must not block this one */
  }
}

const root = document.documentElement
const cleanups = []
const on = (target, type, fn, opts) => {
  target.addEventListener(type, fn, opts)
  cleanups.push(() => target.removeEventListener(type, fn, opts))
}
const every = (ms, fn) => {
  const id = setInterval(fn, ms)
  cleanups.push(() => clearInterval(id))
}
const el = (tag, props = {}, children = []) => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') node.style.cssText = v
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
    else if (v !== undefined && v !== null) node.setAttribute(k, v)
  }
  for (const c of [].concat(children)) node.append(c)
  return node
}

function uiLanguage() {
  try {
    const s = window.api?.settings?.getSync?.()
    if (s && typeof s.uiLanguage === 'string' && s.uiLanguage !== 'system') return s.uiLanguage
  } catch {
    /* fall back to system language */
  }
  return root.lang || navigator.language || ''
}
const zh = /^zh/i.test(uiLanguage())
const T = zh
  ? {
      sub: 'Obsidian Prism 光学界面 · 非官方移植',
      palette: '配色',
      obsidian: '黑曜石',
      obsidianSub: 'Obsidian Dark · Daylight Crystal',
      warm: '暖调',
      warmSub: 'Warm Charcoal · Warm Alabaster',
      ambient: '环境光',
      intensity: '光强',
      rim: '流光折射边',
      caret: '顺滑光晕光标',
      motion: '弹簧动效与滑轨',
      ripple: '点击涟漪',
      mascots: '像素伙伴',
      terminal: '终端融合同步',
      off: '关闭 Prism',
      onAgain: '开启 Prism',
      follows: '明暗跟随 Orca 外观',
      streaming: '输出中'
    }
  : {
      sub: 'Obsidian Prism optics · unofficial port',
      palette: 'Palette',
      obsidian: 'Obsidian',
      obsidianSub: 'Obsidian Dark · Daylight Crystal',
      warm: 'Warm',
      warmSub: 'Warm Charcoal · Warm Alabaster',
      ambient: 'Ambient light',
      intensity: 'Intensity',
      rim: 'Prism rim refraction',
      caret: 'Smooth glowing caret',
      motion: 'Spring motion & glide',
      ripple: 'Click ripples',
      mascots: 'Pixel companions',
      terminal: 'Terminal blend sync',
      off: 'Turn Prism off',
      onAgain: 'Turn Prism on',
      follows: 'Light/dark follows Orca',
      streaming: 'Streaming'
    }

/* ----------------------------------------------------------------------------------------- */
/* Settings                                                                                  */
/* ----------------------------------------------------------------------------------------- */

let settings = { ...DEFAULTS }
try {
  settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
} catch {
  /* keep defaults */
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    /* keep session-only if storage unavailable */
  }
}

/* Pause Orca's plugin video wallpaper while Prism is enabled so it doesn't fight or decode */
function syncPluginVideo() {
  for (const v of document.querySelectorAll('.theme-background-video video')) {
    if (settings.enabled) {
      if (!v.paused) {
        try { v.pause() } catch { /* noop */ }
      }
    } else if (v.paused && !document.hidden) {
      try { v.play().catch(() => {}) } catch { /* noop */ }
    }
  }
}

/* ----------------------------------------------------------------------------------------- */
/* Style, ambient field and overlay                                                          */
/* ----------------------------------------------------------------------------------------- */

const style = el('style', { id: 'prism-style' })
style.textContent = PRISM_CSS
document.head.append(style)

const ambient = el(
  'div',
  { id: 'prism-ambient', 'aria-hidden': 'true' },
  ['p-sheen', 'p-core', 'p-a', 'p-b', 'p-c', 'p-horizon', 'p-sweep'].map((c) => el('i', { class: c }))
)
document.body.prepend(ambient)

const overlay = el('div', { id: 'prism-overlay', 'aria-hidden': 'true' })
document.body.append(overlay)

cleanups.push(() => {
  style.remove()
  ambient.remove()
  overlay.remove()
  for (const a of [
    'data-prism',
    'data-prism-palette',
    'data-prism-ambient',
    'data-prism-rim',
    'data-prism-caret',
    'data-prism-mascots',
    'data-prism-motion',
    'data-prism-active'
  ]) {
    root.removeAttribute(a)
  }
  root.style.removeProperty('--p-ambient')
})

every(2500, () => {
  if (!style.isConnected) document.head.append(style)
  if (!ambient.isConnected) document.body.prepend(ambient)
  if (!overlay.isConnected) document.body.append(overlay)
  if (settings.enabled) syncPluginVideo()
})

/* ----------------------------------------------------------------------------------------- */
/* Terminal palettes + seamless opacity sync                                                 */
/* ----------------------------------------------------------------------------------------- */

const TERMINAL_THEMES = {
  'prism-obsidian-dark': {
    name: 'Prism · Obsidian Dark',
    mode: 'dark',
    terminal: {
      background: '#090b11', foreground: '#eef0f6', cursor: '#5cc6fc', cursorAccent: '#090b11',
      selectionBackground: '#243556', selectionForeground: '#ffffff',
      black: '#1c1f29', red: '#f28b82', green: '#81c995', yellow: '#fdd663', blue: '#8ab4f8', magenta: '#c58af9', cyan: '#78d9ec', white: '#c5c8d4',
      brightBlack: '#6b7188', brightRed: '#f6aea9', brightGreen: '#a8dab5', brightYellow: '#fde293', brightBlue: '#aecbfa', brightMagenta: '#d7aefb', brightCyan: '#a1e4f2', brightWhite: '#f8f9fa'
    }
  },
  'prism-warm-charcoal': {
    name: 'Prism · Warm Charcoal',
    mode: 'dark',
    terminal: {
      background: '#12110e', foreground: '#f0ece4', cursor: '#e59377', cursorAccent: '#12110e',
      selectionBackground: '#3a2a24', selectionForeground: '#ffffff',
      black: '#26231f', red: '#ec7f6f', green: '#a9c27f', yellow: '#e9b85c', blue: '#8fa8d8', magenta: '#d69ac4', cyan: '#84bfb4', white: '#cfc8bc',
      brightBlack: '#706b63', brightRed: '#f2a193', brightGreen: '#c3d6a0', brightYellow: '#f2cf8a', brightBlue: '#b0c3e6', brightMagenta: '#e4b8d6', brightCyan: '#a8d4cb', brightWhite: '#f7f4ee'
    }
  },
  'prism-daylight-crystal': {
    name: 'Prism · Daylight Crystal',
    mode: 'light',
    terminal: {
      background: '#f6f9fd', foreground: '#1e293b', cursor: '#2563eb', cursorAccent: '#ffffff',
      selectionBackground: '#c9d9f7', selectionForeground: '#0f172a',
      black: '#0f172a', red: '#c5221f', green: '#137333', yellow: '#8a5300', blue: '#1a56db', magenta: '#8430ce', cyan: '#0b6e7f', white: '#5e6c82',
      brightBlack: '#475569', brightRed: '#cc2b21', brightGreen: '#188038', brightYellow: '#a15c00', brightBlue: '#2563eb', brightMagenta: '#9334e6', brightCyan: '#0e7c8e', brightWhite: '#7b879b'
    }
  },
  'prism-warm-alabaster': {
    name: 'Prism · Warm Alabaster',
    mode: 'light',
    terminal: {
      background: '#f9f7f2', foreground: '#2a241e', cursor: '#c25934', cursorAccent: '#ffffff',
      selectionBackground: '#ebd5c7', selectionForeground: '#1c1814',
      black: '#1c1814', red: '#b3261e', green: '#4a7325', yellow: '#855a00', blue: '#2f5f9e', magenta: '#8e3f86', cyan: '#1f6a64', white: '#6f665a',
      brightBlack: '#574f45', brightRed: '#ae4a26', brightGreen: '#4a761f', brightYellow: '#906100', brightBlue: '#3d6baa', brightMagenta: '#9c4a93', brightCyan: '#29756e', brightWhite: '#857a6c'
    }
  }
}
const TERMINAL_PAIRS = {
  obsidian: { dark: 'prism-obsidian-dark', light: 'prism-daylight-crystal' },
  warm: { dark: 'prism-warm-charcoal', light: 'prism-warm-alabaster' }
}
const TARGET_OPACITY = 0.18
const themeId = (key) => `manual:${key}`
const selection = (key) => `custom:${themeId(key)}`

let terminalSyncBusy = false
let terminalReloadNeeded = false
async function syncTerminal() {
  const api = window.api && window.api.settings
  if (!api || typeof api.get !== 'function' || typeof api.set !== 'function' || terminalSyncBusy) return
  terminalSyncBusy = true
  try {
    const current = await api.get()
    const want = settings.enabled && settings.terminal
    const ours = (t) => typeof t?.id === 'string' && t.id.startsWith('manual:prism-')
    const isOurs = (sel) => typeof sel === 'string' && sel.startsWith('custom:manual:prism-')
    if (want) {
      const pair = TERMINAL_PAIRS[settings.palette] || TERMINAL_PAIRS.obsidian
      if (!settings.prevTerminal && !isOurs(current.terminalThemeDark)) {
        settings.prevTerminal = {
          dark: current.terminalThemeDark,
          light: current.terminalThemeLight,
          separate: current.terminalUseSeparateLightTheme,
          opacity: current.terminalBackgroundOpacity ?? 1
        }
        save()
      }
      const custom = Array.isArray(current.terminalCustomThemes) ? current.terminalCustomThemes : []
      const installed = custom.filter(ours)
      const patch = {}
      const upToDate = Object.keys(TERMINAL_THEMES).every((key) =>
        installed.some(
          (t) =>
            t.id === themeId(key) &&
            t.terminal?.background === TERMINAL_THEMES[key].terminal.background &&
            t.terminal?.brightBlack === TERMINAL_THEMES[key].terminal.brightBlack
        )
      )
      if (!upToDate) {
        patch.terminalCustomThemes = [
          ...custom.filter((t) => !ours(t)),
          ...Object.entries(TERMINAL_THEMES).map(([key, t]) => ({
            id: themeId(key),
            name: t.name,
            source: 'manual',
            mode: t.mode,
            terminal: t.terminal,
            importedAt: new Date().toISOString(),
            sourceLabel: 'Prism for Orca'
          }))
        ]
      }
      if (current.terminalThemeDark !== selection(pair.dark)) patch.terminalThemeDark = selection(pair.dark)
      if (current.terminalThemeLight !== selection(pair.light)) patch.terminalThemeLight = selection(pair.light)
      if (current.terminalUseSeparateLightTheme !== true) patch.terminalUseSeparateLightTheme = true
      if (Math.abs((current.terminalBackgroundOpacity ?? 1) - TARGET_OPACITY) > 0.01) {
        patch.terminalBackgroundOpacity = TARGET_OPACITY
      }
      if (Object.keys(patch).length) {
        await api.set(patch)
        if ('terminalBackgroundOpacity' in patch || 'terminalThemeDark' in patch) {
          terminalReloadNeeded = true
        }
      }
    } else if (settings.prevTerminal) {
      const prev = settings.prevTerminal
      const patch = {}
      if (isOurs(current.terminalThemeDark) && prev.dark) patch.terminalThemeDark = prev.dark
      if (isOurs(current.terminalThemeLight) && prev.light) patch.terminalThemeLight = prev.light
      if (typeof prev.separate === 'boolean') patch.terminalUseSeparateLightTheme = prev.separate
      if (typeof prev.opacity === 'number') patch.terminalBackgroundOpacity = prev.opacity
      if (Object.keys(patch).length) await api.set(patch)
      delete settings.prevTerminal
      save()
    }
  } catch (e) {
    console.warn('[prism-orca] terminal sync failed', e)
  } finally {
    terminalSyncBusy = false
  }
}

/* ----------------------------------------------------------------------------------------- */
/* Pixel companions (interactive, compositor-positioned, zero layout thrash)                 */
/* ----------------------------------------------------------------------------------------- */

const SPRITES = {
  crab: {
    colors: { O: '#e8735a', o: '#c95a44', H: '#f59a84', K: '#1d1210', Y: '#fbbc04' },
    frames: [
      [
        '.....Y.......',
        '.....O.......',
        '..HHHHHHHHH..',
        '..OOOOOOOOO..',
        '..OKOOOOOKO..',
        'OOOKOOOOOKOOO',
        '..OOOOOOOOO..',
        '..ooooooooo..',
        '..o.o...o.o..',
        '..o.o...o.o..'
      ],
      [
        '.....Y.......',
        '.....O.......',
        '..HHHHHHHHH..',
        '..OOOOOOOOO..',
        '..OOOOOOOOO..',
        'OOOKKOOOKKOOO',
        '..OOOOOOOOO..',
        '..ooooooooo..',
        '..o.o...o.o..',
        '..o.o...o.o..'
      ]
    ]
  },
  invader: {
    colors: { P: '#8e7cf0', p: '#6f5ed6', H: '#b3a6ff', W: '#ffffff' },
    frames: [
      [
        '..P.....P..',
        '...P...P...',
        '..HHHHHHH..',
        '.PPWPPPWPP.',
        'PPPPPPPPPPP',
        'P.PPPPPPP.P',
        'P.p.....p.P',
        '...pp.pp...'
      ],
      [
        '..P.....P..',
        'P..P...P..P',
        'P.HHHHHHH.P',
        'PPP.PPP.PPP',
        'PPPPPPPPPPP',
        '.PPPPPPPPP.',
        '..p.....p..',
        '.p.......p.'
      ]
    ]
  }
}

const PIXEL = 3
function spriteUrl(sprite, frame) {
  const rows = sprite.frames[frame]
  const c = document.createElement('canvas')
  c.width = rows[0].length * PIXEL
  c.height = rows.length * PIXEL
  const ctx = c.getContext('2d')
  rows.forEach((row, y) => {
    ;[...row].forEach((ch, x) => {
      const color = sprite.colors[ch]
      if (!color) return
      ctx.fillStyle = color
      ctx.fillRect(x * PIXEL, y * PIXEL, PIXEL, PIXEL)
    })
  })
  return { url: c.toDataURL(), w: c.width, h: c.height }
}

const mascotFrames = Object.fromEntries(
  Object.entries(SPRITES).map(([name, s]) => [name, s.frames.map((_, i) => spriteUrl(s, i))])
)
const mascotImgs = Object.entries(mascotFrames).map(([name, frames]) =>
  el('img', { class: 'prism-mascot', 'data-name': name, src: frames[0].url, width: frames[0].w, height: frames[0].h, alt: '' })
)
const mascots = el('div', { class: 'prism-mascots', style: 'opacity:0', title: 'Prism companions' }, mascotImgs)
overlay.append(mascots)

const SPARK_COLORS = ['#3186ff', '#5cc6fc', '#9b72cb', '#ea4335', '#fbbc04', '#34a853']
function spark(x, y, count = 1) {
  if (!settings.motion) return
  for (let i = 0; i < count; i++) {
    const s = el('i', { class: 'prism-spark' })
    const angle = Math.random() * Math.PI - Math.PI
    const dist = 14 + Math.random() * 28
    s.style.left = `${x}px`
    s.style.top = `${y}px`
    s.style.background = SPARK_COLORS[(Math.random() * SPARK_COLORS.length) | 0]
    s.style.setProperty('--dx', `${(Math.cos(angle) * dist).toFixed(1)}px`)
    s.style.setProperty('--dy', `${(Math.sin(angle) * dist - 10).toFixed(1)}px`)
    overlay.append(s)
    setTimeout(() => s.remove(), 900)
  }
}

let mascotPos = { x: 0, y: 0, visible: false }
let mascotWorking = false
let typingTimer = 0

function nudgeMascots() {
  if (!settings.mascots || !settings.motion || !mascotPos.visible) return
  mascots.dataset.typing = 'true'
  clearTimeout(typingTimer)
  typingTimer = setTimeout(() => { mascots.dataset.typing = 'false' }, 340)
}

on(mascots, 'click', (e) => {
  e.stopPropagation()
  if (!settings.motion) return
  spark(mascotPos.x + 36, mascotPos.y + 8, 8)
  motion.animateSpring(
    mascots,
    [
      { transform: `translate3d(${mascotPos.x}px, ${mascotPos.y}px, 0) scale(1)` },
      { transform: `translate3d(${mascotPos.x}px, ${mascotPos.y - 16}px, 0) scale(1.12, 0.92)`, offset: 0.35 },
      { transform: `translate3d(${mascotPos.x}px, ${mascotPos.y}px, 0) scale(1)` }
    ],
    { stiffness: 420, damping: 18, mass: 0.8 }
  )
})

every(240, () => {
  if (!mascotPos.visible || !settings.mascots) return
  mascotImgs.forEach((img) => {
    const frames = mascotFrames[img.dataset.name]
    const busy = mascotWorking && Math.random() < 0.5
    const blink = !mascotWorking && Math.random() < 0.035
    img.src = frames[busy || blink ? 1 : 0].url
  })
})

every(180, () => {
  if (!mascotWorking || !mascotPos.visible || !settings.mascots) return
  spark(mascotPos.x + Math.random() * 72, mascotPos.y + 4 + Math.random() * 10, 1)
})

/* ----------------------------------------------------------------------------------------- */
/* Working rim & layout loop (pure read-then-write, zero layout thrashing)                   */
/* ----------------------------------------------------------------------------------------- */

const rim = el('div', { class: 'prism-rim' })
const streamBadge = el('div', { id: 'prism-stream-badge', 'data-on': 'false' }, [el('i'), el('span', {}, T.streaming)])
overlay.append(rim, streamBadge)

function visibleRect(node) {
  if (!node || !node.isConnected) return null
  if (node.checkVisibility && !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null
  const r = node.getBoundingClientRect()
  if (r.width < 40 || r.height < 20) return null
  if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return null
  return r
}

function activeComposer() {
  for (const card of document.querySelectorAll('.native-chat-composer-card')) {
    const r = visibleRect(card)
    if (r) return { node: card, rect: r, working: !!card.closest('[data-native-chat-working="true"]') }
  }
  return null
}

function activeTerminal() {
  let best = null
  for (const host of document.querySelectorAll('[data-terminal-tab-id]')) {
    const r = visibleRect(host)
    if (!r) continue
    const area = r.width * r.height
    if (!best || area > best.area) best = { node: host, rect: r, area }
  }
  if (!best) return null
  const tabId = best.node.getAttribute('data-terminal-tab-id')
  const tab = document.querySelector(`[data-testid="sortable-tab"][data-tab-id="${CSS.escape(tabId)}"]`)
  best.working =
    (!!tab && LIVE_STATUSES.has(tab.getAttribute('data-agent-activity-status') || '')) ||
    optics.isStreaming()
  return best
}

let lastPageMode = ''
function layout() {
  const pageMode = document.querySelector('.settings-view-shell, [data-rail-page]') ? 'page' : 'workspace'
  if (pageMode !== lastPageMode) {
    lastPageMode = pageMode
    motion.syncTabBar()
    motion.hideHoverPill()
    optics.invalidateBoxes()
  }
  if (!settings.enabled) {
    mascots.style.opacity = '0'
    mascotPos.visible = false
    rim.dataset.on = 'false'
    streamBadge.dataset.on = 'false'
    root.removeAttribute('data-prism-active')
    return
  }
  // Phase 1: Measure only
  const composer = activeComposer()
  const terminal = composer ? null : activeTerminal()
  const working = composer ? composer.working : !!terminal?.working
  let tabStripRight = 0
  if (terminal) {
    const newTabBtn = document.querySelector('button[aria-label="New tab"], button[aria-label="新建标签页"]')
    if (newTabBtn) {
      const nb = newTabBtn.getBoundingClientRect()
      if (nb.width > 0) tabStripRight = nb.right
    }
  }

  // Phase 2: Mutate only (zero reads after writes)
  mascotWorking = working
  mascots.dataset.working = String(working)
  root.setAttribute('data-prism-active', String(working))

  if (composer) {
    const x = Math.round(composer.rect.right - 118)
    const y = Math.round(composer.rect.top - 30)
    mascotPos = { x, y, visible: true }
    mascots.style.transform = `translate3d(${x}px, ${y}px, 0)`
    mascots.style.opacity = '1'
    rim.dataset.on = 'false'
    streamBadge.dataset.on = 'false'
  } else if (terminal) {
    const r = terminal.rect
    // Perch on top of the floating crystal terminal viewport (just like on the chat composer) so
    // companions NEVER cover CLI prompts or bottom status lines!
    const topRightX = Math.round(r.right - 116)
    const roomOnTopRim = tabStripRight === 0 || topRightX > tabStripRight + 16
    if (roomOnTopRim && r.top >= 30) {
      const y = Math.round(r.top - 29)
      mascotPos = { x: topRightX, y, visible: true }
      mascots.style.transform = `translate3d(${topRightX}px, ${y}px, 0)`
      mascots.style.opacity = '0.96'
    } else {
      // Tab bar is full of tabs: hide cleanly instead of colliding with tabs or terminal output
      mascots.style.opacity = '0'
      mascotPos.visible = false
    }
    rim.style.left = `${Math.round(r.left + 12)}px`
    rim.style.width = `${Math.max(40, Math.round(r.width - 24))}px`
    rim.style.top = `${Math.round(r.top)}px`
    const showStream = working && settings.motion
    rim.dataset.on = String(showStream)
    if (showStream && roomOnTopRim && r.top >= 30) {
      streamBadge.style.transform = `translate3d(${topRightX - 96}px, ${Math.round(r.top - 25)}px, 0)`
      streamBadge.dataset.on = 'true'
    } else {
      streamBadge.dataset.on = 'false'
    }
  } else {
    mascots.style.opacity = '0'
    mascotPos.visible = false
    rim.dataset.on = 'false'
    streamBadge.dataset.on = 'false'
  }
}

/* ----------------------------------------------------------------------------------------- */
/* Boot motion + optics engines                                                              */
/* ----------------------------------------------------------------------------------------- */

const motion = createMotionEngine({
  overlay,
  getSettings: () => settings,
  on,
  cleanups
})

const optics = createOpticsEngine({
  root,
  overlay,
  getSettings: () => settings,
  on,
  cleanups,
  onTyping: nudgeMascots,
  onActivityChange: () => layout()
})

every(320, layout)
on(window, 'resize', layout)

/* ----------------------------------------------------------------------------------------- */
/* Status bar chip and control panel                                                         */
/* ----------------------------------------------------------------------------------------- */

const chip = el('button', { id: 'prism-chip', type: 'button', title: 'Prism' }, [el('i'), 'Prism'])
const panel = el('div', { id: 'prism-panel', hidden: '' })
document.body.append(panel)
cleanups.push(() => {
  chip.remove()
  panel.remove()
})

on(chip, 'click', (e) => {
  e.stopPropagation()
  panel.hidden = !panel.hidden
  renderPanel()
  optics.invalidateBoxes()
})
on(document, 'pointerdown', (e) => {
  if (!panel.hidden && !panel.contains(e.target) && e.target !== chip && !chip.contains(e.target)) {
    panel.hidden = true
    optics.invalidateBoxes()
  }
})
on(document, 'keydown', (e) => {
  if (e.key === 'Escape' && !panel.hidden) {
    panel.hidden = true
    optics.invalidateBoxes()
  }
})

function mountChip() {
  const bar = document.querySelector('[data-orca-status-bar]')
  if (bar && chip.parentElement !== bar) bar.prepend(chip)
}
every(1200, mountChip)

const PALETTE_DOTS = {
  obsidian: ['#0b0c10', '#13151c', '#669df6', '#5cc6fc', '#f3f6fb'],
  warm: ['#141311', '#1d1b18', '#d97757', '#e9b85c', '#f6f3ed']
}

function toggle(label, key) {
  return el('div', { class: 'p-row' }, [
    el('span', { class: 'p-label' }, label),
    el('button', {
      class: 'p-toggle',
      type: 'button',
      role: 'switch',
      'aria-checked': String(!!settings[key]),
      onclick: () => {
        settings[key] = !settings[key]
        save()
        apply()
      }
    })
  ])
}

function renderPanel() {
  if (panel.hidden) return
  panel.replaceChildren(
    el('h3', {}, [
      el('i', {
        style:
          'width:10px;height:10px;border-radius:2px;transform:rotate(45deg);background:conic-gradient(#3186ff,#9b72cb,#ea4335,#fbbc04,#34a853,#3186ff)'
      }),
      'Prism for Orca'
    ]),
    el('div', { class: 'p-sub' }, T.sub),
    el('div', { class: 'p-label' }, T.palette),
    el(
      'div',
      { class: 'p-palettes' },
      ['obsidian', 'warm'].map((name) =>
        el(
          'button',
          {
            class: 'p-swatch',
            type: 'button',
            'aria-pressed': String(settings.palette === name),
            onclick: () => {
              settings.palette = name
              save()
              apply()
            }
          },
          [
            el('b', {}, T[name]),
            el('small', {}, T[`${name}Sub`]),
            el('div', { class: 'p-dots' }, PALETTE_DOTS[name].map((c) => el('span', { style: `background:${c}` })))
          ]
        )
      )
    ),
    el('div', { class: 'p-row' }, [
      el('span', { class: 'p-label' }, T.ambient),
      el('button', {
        class: 'p-toggle',
        type: 'button',
        role: 'switch',
        'aria-checked': String(settings.ambient > 0),
        onclick: () => {
          settings.ambient = settings.ambient > 0 ? 0 : 1
          save()
          apply()
        }
      })
    ]),
    el('div', { class: 'p-row' }, [
      el('span', { class: 'p-label' }, T.intensity),
      el('input', {
        type: 'range',
        min: '0',
        max: '1.6',
        step: '0.05',
        value: String(settings.ambient),
        oninput: (e) => {
          settings.ambient = Number(e.target.value)
          root.style.setProperty('--p-ambient', String(settings.ambient))
          root.setAttribute('data-prism-ambient', settings.ambient > 0 ? 'on' : 'off')
        },
        onchange: () => save()
      })
    ]),
    toggle(T.rim, 'rim'),
    toggle(T.caret, 'caret'),
    toggle(T.motion, 'motion'),
    toggle(T.ripple, 'ripple'),
    toggle(T.mascots, 'mascots'),
    toggle(T.terminal, 'terminal'),
    el('div', { class: 'p-foot' }, [
      el('span', {}, `${T.follows} · v${PRISM_VERSION}`),
      el(
        'button',
        {
          class: 'p-link',
          type: 'button',
          onclick: () => {
            settings.enabled = !settings.enabled
            save()
            apply()
          }
        },
        settings.enabled ? T.off : T.onAgain
      )
    ])
  )
}

function apply() {
  root.toggleAttribute('data-prism', !!settings.enabled)
  root.setAttribute('data-prism-palette', settings.palette)
  root.setAttribute('data-prism-ambient', settings.ambient > 0 ? 'on' : 'off')
  root.setAttribute('data-prism-rim', settings.rim ? 'on' : 'off')
  root.setAttribute('data-prism-caret', settings.caret ? 'on' : 'off')
  root.setAttribute('data-prism-mascots', settings.mascots ? 'on' : 'off')
  root.setAttribute('data-prism-motion', settings.motion ? 'on' : 'off')
  root.style.setProperty('--p-ambient', String(settings.ambient))
  if (!settings.caret || !settings.enabled) optics.hideCaret()
  syncPluginVideo()
  motion.syncTabBar()
  layout()
  renderPanel()
  syncTerminal()
}

/* ----------------------------------------------------------------------------------------- */
/* Boot                                                                                      */
/* ----------------------------------------------------------------------------------------- */

apply()
mountChip()
// Let xterm's FitAddon measure the floating rounded viewport once the shell CSS settles
requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))

window.__prismOrca = {
  version: PRISM_VERSION,
  needsReload: () => terminalReloadNeeded,
  settings: () => ({ ...settings }),
  set(patch) {
    settings = { ...settings, ...patch }
    save()
    apply()
  },
  async uninstall() {
    const keep = { ...settings }
    settings.enabled = false
    syncPluginVideo()
    await syncTerminal()
    settings = { ...keep, enabled: keep.enabled }
    delete settings.prevTerminal
    save()
    this.destroy()
  },
  destroy() {
    while (cleanups.length) {
      try {
        cleanups.pop()()
      } catch {
        /* keep tearing down */
      }
    }
    delete window.__prismOrca
  }
}
