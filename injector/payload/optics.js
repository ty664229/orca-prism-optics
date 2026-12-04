/*
 * Prism for Orca — Optical Refraction Canvas, Smooth Glowing Caret & Live Activity Engine.
 * Inspired by Obsidian Prism's prism-rim-canvas.js and smooth-caret.js; authored for Orca.
 *
 * Performance contract:
 *   - Rim canvas sleeps completely (0 rAF, 0% CPU) whenever the mouse stops for 750ms.
 *   - Zero getBoundingClientRect() calls inside the pointermove/rAF draw loop (rects cached).
 *   - Smooth caret uses MutationObserver on xterm's helper textarea (zero polling) and snaps
 *     quietly on huge TUI repaints so it never streaks across the screen.
 */

function createOpticsEngine({ root, overlay, getSettings, on, cleanups, onTyping, onActivityChange }) {
  /* --------------------------------------------------------------------------------------- */
  /* 1. Prism Rim Refraction Canvas                                                          */
  /* --------------------------------------------------------------------------------------- */

  const canvas = document.createElement('canvas')
  canvas.id = 'prism-rim-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.append(canvas)
  const ctx = canvas.getContext('2d', { alpha: true })
  cleanups.push(() => canvas.remove())

  const RIM_SEL = [
    '[data-retained-pane-host]',
    '.settings-view-shell > div:last-child',
    '[data-rail-page]',
    '[data-settings-group-card]',
    '.settings-view-shell aside button[aria-current="page"]',
    '.settings-view-shell [role="radiogroup"]',
    '.native-chat-composer-card',
    '[data-testid="sortable-tab"]',
    '[role="option"][data-worktree-id]',
    '[data-contextual-tour-target="sidebar-navigation"] > button:first-child',
    '[data-slot="toggle-group"][data-variant="segmented"]',
    '[data-slot="select-trigger"]',
    '[data-slot="card"]',
    '[data-slot="dialog-content"]',
    '[data-slot="popover-content"]',
    '[data-slot="dropdown-menu-content"]',
    '[data-slot="select-content"]',
    '[data-slot="button"][data-variant="default"]',
    '[data-slot="button"][data-variant="outline"]',
    '#prism-panel:not([hidden])'
  ].join(', ')

  let cw = 0, ch = 0, dpr = 1
  let cachedBoxes = []
  let boxesAt = 0
  const ptr = { x: -9999, y: -9999, active: false, movedAt: 0 }
  let rimRaf = 0
  let rimCleared = true
  let fadeAlpha = 0

  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    cw = Math.max(1, Math.round(window.innerWidth * dpr))
    ch = Math.max(1, Math.round(window.innerHeight * dpr))
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    boxesAt = 0
  }

  function refreshBoxes(force = false) {
    const now = performance.now()
    if (!force && now - boxesAt < 450) return
    boxesAt = now
    const out = []
    for (const node of document.querySelectorAll(RIM_SEL)) {
      if (node.closest('[aria-hidden="true"], [inert]')) continue
      if (node.checkVisibility && !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const r = node.getBoundingClientRect()
      if (r.width < 24 || r.height < 18) continue
      if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue
      const cs = getComputedStyle(node)
      if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 8, r.height * 0.5, r.width * 0.5)
      const isHero = node.matches('[data-retained-pane-host], .settings-view-shell > div:last-child, [data-rail-page], .native-chat-composer-card, #prism-panel, [data-slot="dialog-content"]')
      out.push({ x: r.left, y: r.top, w: r.width, h: r.height, r: rad, hero: isHero })
    }
    cachedBoxes = out
  }

  function paletteColors() {
    const warm = root.getAttribute('data-prism-palette') === 'warm'
    const light = root.classList.contains('light')
    if (warm) {
      return light
        ? ['rgba(194,89,52,0.75)', 'rgba(217,119,6,0.5)', 'rgba(181,77,40,0.28)', 'rgba(194,89,52,0)']
        : ['rgba(255,246,235,0.9)', 'rgba(233,184,92,0.72)', 'rgba(217,119,87,0.52)', 'rgba(229,143,160,0.22)', 'rgba(217,119,87,0)']
    }
    return light
      ? ['rgba(49,134,255,0.72)', 'rgba(124,58,237,0.48)', 'rgba(14,165,233,0.28)', 'rgba(49,134,255,0)']
      : ['rgba(255,255,255,0.92)', 'rgba(92,198,252,0.78)', 'rgba(155,114,203,0.55)', 'rgba(234,67,53,0.26)', 'rgba(251,188,4,0.12)', 'rgba(49,134,255,0)']
  }

  function traceRR(x, y, w, h, r) {
    ctx.beginPath()
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r)
      return
    }
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  function drawRimFrame(now) {
    rimRaf = 0
    const s = getSettings()
    if (!ctx || !s.enabled || !s.rim || document.hidden) {
      if (!rimCleared && ctx) {
        ctx.clearRect(0, 0, cw, ch)
        rimCleared = true
      }
      fadeAlpha = 0
      return
    }

    const idleMs = now - ptr.movedAt
    const wantAlpha = ptr.active && idleMs < 650 ? 1 : 0
    fadeAlpha += (wantAlpha - fadeAlpha) * (wantAlpha > fadeAlpha ? 0.35 : 0.14)

    if (fadeAlpha < 0.015) {
      if (!rimCleared) {
        ctx.clearRect(0, 0, cw, ch)
        rimCleared = true
      }
      fadeAlpha = 0
      return
    }

    refreshBoxes(false)
    ctx.clearRect(0, 0, cw, ch)
    rimCleared = false

    const light = root.classList.contains('light')
    const stops = paletteColors()
    const reach = 155
    const px = ptr.x
    const py = ptr.y

    ctx.save()
    ctx.scale(dpr, dpr)

    for (let i = 0; i < cachedBoxes.length; i++) {
      const b = cachedBoxes[i]
      // Distance from pointer to box perimeter
      const cx = Math.max(b.x, Math.min(px, b.x + b.w))
      const cy = Math.max(b.y, Math.min(py, b.y + b.h))
      const dist = Math.hypot(px - cx, py - cy)
      if (dist > reach) continue

      const prox = 1 - dist / reach
      const strength = fadeAlpha * (0.28 + 0.72 * prox) * (b.hero ? 1 : 0.82)
      const gradRadius = b.hero ? 190 : 135

      // 1. Prismatic refracted border stroke
      const g = ctx.createRadialGradient(px, py, 0, px, py, gradRadius)
      for (let k = 0; k < stops.length; k++) {
        g.addColorStop(k / (stops.length - 1), stops[k])
      }
      ctx.save()
      ctx.globalAlpha = strength
      traceRR(b.x + 0.75, b.y + 0.75, Math.max(1, b.w - 1.5), Math.max(1, b.h - 1.5), b.r)
      ctx.strokeStyle = g
      ctx.lineWidth = b.hero ? 1.5 : 1.25
      ctx.stroke()

      // 2. Subtle specular surface wash inside the glass card right under the cursor
      if (dist < 40 && b.w * b.h < 220000) {
        ctx.clip()
        const wash = ctx.createRadialGradient(px, py, 0, px, py, 110)
        if (light) {
          wash.addColorStop(0, 'rgba(49, 134, 255, 0.055)')
          wash.addColorStop(1, 'rgba(49, 134, 255, 0)')
        } else {
          wash.addColorStop(0, 'rgba(220, 236, 255, 0.065)')
          wash.addColorStop(0.5, 'rgba(92, 198, 252, 0.025)')
          wash.addColorStop(1, 'rgba(92, 198, 252, 0)')
        }
        ctx.fillStyle = wash
        ctx.fillRect(b.x, b.y, b.w, b.h)
      }
      ctx.restore()
    }

    ctx.restore()

    // Keep animating only while fading in/out or shortly after pointer movement
    if (fadeAlpha > 0.015 && (idleMs < 950 || Math.abs(wantAlpha - fadeAlpha) > 0.01)) {
      rimRaf = requestAnimationFrame(drawRimFrame)
    }
  }

  function wakeRim() {
    if (!rimRaf) rimRaf = requestAnimationFrame(drawRimFrame)
  }

  on(
    document,
    'pointermove',
    (e) => {
      const s = getSettings()
      if (!s.enabled || !s.rim) return
      ptr.x = e.clientX
      ptr.y = e.clientY
      ptr.active = true
      ptr.movedAt = performance.now()
      wakeRim()
    },
    { passive: true }
  )

  on(document, 'pointerleave', () => {
    ptr.active = false
    wakeRim()
  })

  on(window, 'blur', () => {
    ptr.active = false
    wakeRim()
  })

  on(window, 'resize', () => {
    resizeCanvas()
    boxesAt = 0
  })

  on(document, 'scroll', () => { boxesAt = 0 }, { capture: true, passive: true })
  on(document, 'click', () => { setTimeout(() => { boxesAt = 0 }, 80) }, { passive: true })

  resizeCanvas()
  cleanups.push(() => { if (rimRaf) cancelAnimationFrame(rimRaf) })

  /* --------------------------------------------------------------------------------------- */
  /* 2. Smooth Glowing Optical Caret (Terminal + Chat Composer) + Keystroke Pulse            */
  /* --------------------------------------------------------------------------------------- */

  const caretEl = document.createElement('div')
  caretEl.id = 'prism-caret'
  const trailEl = document.createElement('div')
  trailEl.id = 'prism-caret-trail'
  const pulseEl = document.createElement('div')
  pulseEl.id = 'prism-pulse'
  overlay.append(trailEl, caretEl, pulseEl)
  cleanups.push(() => {
    caretEl.remove()
    trailEl.remove()
    pulseEl.remove()
  })

  const caretState = {
    x: 0, y: 0, h: 16,
    tx: 0, ty: 0, th: 16,
    visible: false,
    mode: 'chat',
    raf: 0,
    blinkTimer: 0,
    lastKeyAt: 0,
    initialized: false
  }

  let pulseAnim = null
  function emitKeystrokePulse(screenX) {
    const s = getSettings()
    if (!s.enabled || !s.motion || s.ambient <= 0) return
    const x = Math.max(80, Math.min(window.innerWidth - 280, (screenX || window.innerWidth * 0.5) - 110))
    if (pulseAnim) try { pulseAnim.cancel() } catch { /* noop */ }
    pulseAnim = pulseEl.animate(
      [
        { opacity: 0.78, transform: `translate3d(${x}px, 0, 0) scaleX(0.35)` },
        { opacity: 0, transform: `translate3d(${x}px, 0, 0) scaleX(1.65)` }
      ],
      { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    )
  }

  let trailAnim = null
  function flashTrail(fromX, toX, y, h) {
    const dist = Math.abs(toX - fromX)
    if (dist < 4 || dist > 180) return
    const left = Math.min(fromX, toX)
    trailEl.style.width = `${Math.round(dist)}px`
    trailEl.style.height = `${Math.round(h)}px`
    trailEl.style.background =
      toX >= fromX
        ? 'linear-gradient(90deg, transparent, rgb(var(--p-glow-rgb) / 0.42))'
        : 'linear-gradient(270deg, transparent, rgb(var(--p-glow-rgb) / 0.42))'
    if (trailAnim) try { trailAnim.cancel() } catch { /* noop */ }
    trailAnim = trailEl.animate(
      [
        { opacity: 0.85, transform: `translate3d(${left}px, ${y}px, 0) scaleX(1)` },
        { opacity: 0, transform: `translate3d(${left}px, ${y}px, 0) scaleX(0.25)` }
      ],
      { duration: 190, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    )
  }

  function stepCaret() {
    caretState.raf = 0
    if (!caretState.visible) {
      caretEl.style.opacity = '0'
      return
    }
    const dx = caretState.tx - caretState.x
    const dy = caretState.ty - caretState.y
    const dh = caretState.th - caretState.h
    if (Math.hypot(dx, dy) < 0.4 && Math.abs(dh) < 0.4) {
      caretState.x = caretState.tx
      caretState.y = caretState.ty
      caretState.h = caretState.th
    } else {
      // Snappy spring-like exponential ease
      caretState.x += dx * 0.44
      caretState.y += dy * 0.44
      caretState.h += dh * 0.4
      caretState.raf = requestAnimationFrame(stepCaret)
    }
    caretEl.style.height = `${Math.round(caretState.h)}px`
    caretEl.style.transform = `translate3d(${caretState.x.toFixed(1)}px, ${caretState.y.toFixed(1)}px, 0)`
    caretEl.style.opacity = '1'
  }

  function setCaretTarget(x, y, h, mode, allowGlide = true) {
    const s = getSettings()
    if (!s.enabled || !s.caret) {
      hideCaret()
      return
    }
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
      hideCaret()
      return
    }
    const prevX = caretState.x
    const prevY = caretState.y
    const dist = Math.hypot(x - prevX, y - prevY)
    const sameLine = Math.abs(y - prevY) < Math.max(12, h * 0.7)

    caretEl.dataset.mode = mode
    caretState.mode = mode
    caretState.tx = x
    caretState.ty = y
    caretState.th = Math.max(12, Math.min(34, h))

    if (!caretState.initialized || !caretState.visible || !allowGlide || dist > 260) {
      caretState.x = caretState.tx
      caretState.y = caretState.ty
      caretState.h = caretState.th
      caretState.initialized = true
    } else if (sameLine && dist >= 4 && s.motion) {
      flashTrail(prevX, x, y, caretState.th)
    }

    caretState.visible = true
    caretEl.dataset.blink = 'false'
    clearTimeout(caretState.blinkTimer)
    caretState.blinkTimer = setTimeout(() => {
      if (caretState.visible) caretEl.dataset.blink = 'true'
    }, 520)

    if (!caretState.raf) caretState.raf = requestAnimationFrame(stepCaret)
  }

  function hideCaret() {
    caretState.visible = false
    caretEl.style.opacity = '0'
    caretEl.dataset.blink = 'false'
    if (caretState.raf) {
      cancelAnimationFrame(caretState.raf)
      caretState.raf = 0
    }
  }

  /* Track terminal helper textarea (zero polling: MutationObserver on style attribute) */
  let observedTa = null
  let taObserver = null
  let cachedXtermRect = null
  let lastTermMoveAt = 0
  let streamMoves = 0
  let streamingUntil = 0
  let streamCheckTimer = 0

  function markStreaming() {
    const was = performance.now() < streamingUntil
    streamingUntil = performance.now() + 1800
    if (!was) onActivityChange?.(true)
    clearTimeout(streamCheckTimer)
    streamCheckTimer = setTimeout(() => {
      if (performance.now() >= streamingUntil) onActivityChange?.(false)
    }, 1850)
  }

  function attachTerminalCaret(ta) {
    if (ta === observedTa) return
    if (taObserver) taObserver.disconnect()
    observedTa = ta
    cachedXtermRect = null
    if (!ta) return

    const xtermScreen = ta.closest('.xterm-screen') || ta.closest('.xterm')
    const measureHost = () => {
      cachedXtermRect = xtermScreen ? xtermScreen.getBoundingClientRect() : null
    }
    measureHost()

    const handleMove = () => {
      const now = performance.now()
      const typedRecently = now - caretState.lastKeyAt < 450

      // Detect rapid output streaming (e.g. CLI agent printing response) when not typing
      if (!typedRecently) {
        if (now - lastTermMoveAt < 500) {
          streamMoves++
          if (streamMoves >= 4) markStreaming()
        } else {
          streamMoves = 1
        }
      } else {
        streamMoves = 0
      }
      lastTermMoveAt = now

      if (document.activeElement !== ta) return
      if (!cachedXtermRect || cachedXtermRect.width < 40) measureHost()
      if (!cachedXtermRect) return

      const lx = parseFloat(ta.style.left)
      const ly = parseFloat(ta.style.top)
      const lh = parseFloat(ta.style.height) || 16
      if (!Number.isFinite(lx) || !Number.isFinite(ly)) return

      const sx = cachedXtermRect.left + lx
      const sy = cachedXtermRect.top + ly
      // Glide smoothly during user typing/navigation; snap quietly during TUI/output jumps
      setCaretTarget(sx, sy, lh, 'terminal', typedRecently)
    }

    taObserver = new MutationObserver(handleMove)
    taObserver.observe(ta, { attributes: true, attributeFilter: ['style'] })
    handleMove()
  }

  cleanups.push(() => {
    if (taObserver) taObserver.disconnect()
    clearTimeout(caretState.blinkTimer)
    clearTimeout(streamCheckTimer)
    if (caretState.raf) cancelAnimationFrame(caretState.raf)
  })

  /* Track chat composer caret via Selection API */
  function syncChatCaret(allowGlide = true) {
    const active = document.activeElement
    if (!(active instanceof Element) || !active.matches('[data-native-chat-prompt-editor="true"]')) return false
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
      hideCaret()
      return true
    }
    const range = sel.getRangeAt(0)
    let r = range.getBoundingClientRect()
    if (!r || (r.width === 0 && r.height === 0)) {
      const rects = range.getClientRects()
      r = rects && rects.length ? rects[0] : null
    }
    if (!r || (r.width === 0 && r.height === 0)) {
      // Empty editor fallback: start of first paragraph
      const p = active.querySelector('p') || active
      const pr = p.getBoundingClientRect()
      const cs = getComputedStyle(p)
      const padL = parseFloat(cs.paddingLeft) || 0
      const padT = parseFloat(cs.paddingTop) || 0
      const lh = parseFloat(cs.lineHeight) || 20
      setCaretTarget(pr.left + padL, pr.top + padT + 1, lh - 2, 'chat', allowGlide)
      return true
    }
    setCaretTarget(r.left, r.top, r.height || 18, 'chat', allowGlide)
    return true
  }

  on(
    document,
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      caretState.lastKeyAt = performance.now()
      const active = document.activeElement
      if (!(active instanceof Element)) return

      if (active.classList.contains('xterm-helper-textarea')) {
        attachTerminalCaret(active)
        emitKeystrokePulse(caretState.tx)
        onTyping?.()
      } else if (active.matches('[data-native-chat-prompt-editor="true"]')) {
        requestAnimationFrame(() => syncChatCaret(true))
        emitKeystrokePulse(caretState.tx)
        onTyping?.()
      }
    },
    true
  )

  on(
    document,
    'focusin',
    (e) => {
      const t = e.target
      if (!(t instanceof Element)) return
      if (t.classList.contains('xterm-helper-textarea')) {
        attachTerminalCaret(t)
      } else if (t.matches('[data-native-chat-prompt-editor="true"]')) {
        requestAnimationFrame(() => syncChatCaret(false))
      } else {
        hideCaret()
      }
    },
    true
  )

  on(
    document,
    'focusout',
    () => {
      requestAnimationFrame(() => {
        const a = document.activeElement
        if (!(a instanceof Element) || (!a.classList.contains('xterm-helper-textarea') && !a.matches('[data-native-chat-prompt-editor="true"]'))) {
          hideCaret()
        }
      })
    },
    true
  )

  on(document, 'selectionchange', () => {
    const a = document.activeElement
    if (a instanceof Element && a.matches('[data-native-chat-prompt-editor="true"]')) {
      syncChatCaret(true)
    }
  })

  on(window, 'resize', () => {
    cachedXtermRect = null
    hideCaret()
  })

  // Also observe active terminal even before focus, to catch streaming output right away
  function scanTerminalForStream() {
    const active = document.activeElement
    if (active instanceof Element && active.classList.contains('xterm-helper-textarea')) {
      attachTerminalCaret(active)
      return
    }
    for (const host of document.querySelectorAll('[data-terminal-tab-id]')) {
      if (host.offsetHeight > 100) {
        const ta = host.querySelector('.xterm-helper-textarea')
        if (ta) {
          attachTerminalCaret(ta)
          return
        }
      }
    }
  }

  const streamScan = setInterval(scanTerminalForStream, 1500)
  cleanups.push(() => clearInterval(streamScan))
  scanTerminalForStream()

  /* Subscribe to Orca's PTY output stream so CLI agents (Claude Code, Antigravity, Codex, etc.)
   * trigger the flowing spectral rim, aurora swell and mascot excitement whenever text streams. */
  if (window.api?.pty && typeof window.api.pty.onData === 'function') {
    let activePtyId = null
    let ptyAt = 0
    let burstBytes = 0
    let burstChunks = 0
    let burstWindowStart = 0

    const readActivePtyId = (now) => {
      if (now - ptyAt < 400 && activePtyId) return activePtyId
      ptyAt = now
      activePtyId = null
      for (const host of document.querySelectorAll('[data-terminal-tab-id]')) {
        if (host.offsetHeight > 100) {
          const pane = host.querySelector('[data-pty-id]')
          if (pane) {
            activePtyId = pane.getAttribute('data-pty-id')
            break
          }
        }
      }
      return activePtyId
    }

    const offPty = window.api.pty.onData((payload) => {
      if (!payload || !payload.id || !payload.data) return
      const s = getSettings()
      if (!s.enabled) return
      const now = performance.now()
      const currentId = readActivePtyId(now)
      if (!currentId || payload.id !== currentId) return
      // Ignore tiny single-character keyboard echoes right after a keystroke
      const len = payload.data.length
      if (len <= 6 && now - caretState.lastKeyAt < 180) return
      if (now - burstWindowStart > 650) {
        burstWindowStart = now
        burstBytes = 0
        burstChunks = 0
      }
      burstBytes += len
      burstChunks += 1
      if (burstChunks >= 2 || burstBytes >= 70) {
        markStreaming()
      }
    })
    if (typeof offPty === 'function') cleanups.push(offPty)
  }

  return {
    isStreaming: () => performance.now() < streamingUntil,
    invalidateBoxes: () => { boxesAt = 0 },
    hideCaret
  }
}
