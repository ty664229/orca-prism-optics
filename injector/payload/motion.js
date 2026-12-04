/*
 * Prism for Orca — Damped-Spring Motion & Gliding Choreography Engine.
 * Inspired by Obsidian Prism's motion-engine.js; authored cleanly for Orca.
 *
 * All animations use Web Animations API with solved damped-spring `linear(...)` timing curves
 * on compositor-only properties (`transform`, `opacity`), running at native display refresh rate
 * (60/120Hz) without blocking the main thread.
 */

function createMotionEngine({ overlay, getSettings, on, cleanups }) {
  const springCache = new Map()

  /** Solve a damped harmonic oscillator into a CSS `linear(...)` easing + duration in ms. */
  function springCurve(stiffness = 380, damping = 28, mass = 1) {
    const key = `${stiffness}|${damping}|${mass}`
    if (springCache.has(key)) return springCache.get(key)
    const dt = 1 / 120
    let x = 0, v = 0, t = 0
    const pts = []
    let settled = 0
    while (t < 1.6) {
      const a = (stiffness * (1 - x) - damping * v) / mass
      v += a * dt
      x += v * dt
      t += dt
      pts.push([t, x])
      if (Math.abs(1 - x) < 0.0015 && Math.abs(v) < 0.005) {
        if (++settled >= 6) break
      } else {
        settled = 0
      }
    }
    const duration = Math.max(180, Math.min(900, Math.round(t * 1000)))
    const step = Math.max(1, Math.floor(pts.length / 28))
    const stops = ['0']
    for (let i = step; i < pts.length - 1; i += step) {
      stops.push(pts[i][1].toFixed(4))
    }
    stops.push('1')
    const out = { easing: `linear(${stops.join(',')})`, duration }
    springCache.set(key, out)
    return out
  }

  function animateSpring(node, keyframes, { stiffness = 380, damping = 28, mass = 1, fill = 'none' } = {}) {
    if (!node || typeof node.animate !== 'function') return null
    const { easing, duration } = springCurve(stiffness, damping, mass)
    try {
      return node.animate(keyframes, { duration, easing, fill })
    } catch {
      return null
    }
  }

  const isMotionOn = () => {
    const s = getSettings()
    return !!(s.enabled && s.motion)
  }

  /* --------------------------------------------------------------------------------------- */
  /* 1. Spring-gliding active tab bar indicator                                              */
  /* --------------------------------------------------------------------------------------- */

  const tabBar = document.createElement('div')
  tabBar.id = 'prism-tab-glide'
  overlay.append(tabBar)
  cleanups.push(() => tabBar.remove())

  let lastTabRect = null
  let lastTabId = null
  let tabAnim = null

  function isVisibleNode(node) {
    if (!node || !node.isConnected) return false
    if (node.closest('[aria-hidden="true"], [inert]')) return false
    if (node.checkVisibility && !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    return true
  }

  function syncTabBar(animate = true) {
    if (!isMotionOn() || document.querySelector('.settings-view-shell, [data-rail-page]')) {
      tabBar.style.opacity = '0'
      lastTabRect = null
      return
    }
    let tab = null
    let r = null
    for (const candidate of document.querySelectorAll('[data-testid="sortable-tab"][data-active="true"]')) {
      if (!isVisibleNode(candidate)) continue
      const cr = candidate.getBoundingClientRect()
      if (cr.width >= 12 && cr.height >= 10 && cr.bottom > 0 && cr.top < window.innerHeight) {
        tab = candidate
        r = cr
        break
      }
    }
    if (!tab || !r) {
      tabBar.style.opacity = '0'
      lastTabRect = null
      return
    }
    const tabId = tab.getAttribute('data-tab-id') || tab.getAttribute('data-tab-title') || ''
    const next = { left: r.left + 12, top: r.bottom - 2, width: Math.max(16, r.width - 24) }

    if (tabAnim) {
      try { tabAnim.cancel() } catch { /* noop */ }
      tabAnim = null
    }

    tabBar.style.opacity = '1'
    if (animate && lastTabRect && tabId !== lastTabId && Math.abs(lastTabRect.top - next.top) < 12) {
      const fromX = lastTabRect.left
      const toX = next.left
      const fromW = lastTabRect.width
      const toW = next.width
      tabBar.style.width = `${toW}px`
      tabBar.style.transform = `translate3d(${toX}px, ${next.top}px, 0)`
      const dx = fromX - toX
      const sx = fromW / toW
      tabAnim = animateSpring(
        tabBar,
        [
          { transform: `translate3d(${toX + dx}px, ${next.top}px, 0) scaleX(${sx})`, transformOrigin: 'left center' },
          { transform: `translate3d(${toX}px, ${next.top}px, 0) scaleX(1)`, transformOrigin: 'left center' }
        ],
        { stiffness: 430, damping: 31, mass: 0.9 }
      )
      // Gently settle the newly active pane so tab switching feels liquid rather than a hard cut.
      settleActivePane()
    } else {
      tabBar.style.width = `${next.width}px`
      tabBar.style.transform = `translate3d(${next.left}px, ${next.top}px, 0)`
    }
    lastTabRect = next
    lastTabId = tabId
  }

  function settleActivePane() {
    if (!isMotionOn()) return
    requestAnimationFrame(() => {
      const pane =
        document.querySelector('[data-native-chat-root]') ||
        [...document.querySelectorAll('[data-terminal-tab-id]')].find((e) => e.getBoundingClientRect().height > 100)
      if (!pane) return
      animateSpring(
        pane,
        [
          { opacity: 0.78, transform: 'translate3d(0, 4px, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ],
        { stiffness: 360, damping: 30, mass: 0.85 }
      )
    })
  }

  /* --------------------------------------------------------------------------------------- */
  /* 2. Magnetic sidebar hover spotlight                                                     */
  /* --------------------------------------------------------------------------------------- */

  const hoverPill = document.createElement('div')
  hoverPill.id = 'prism-hover-glide'
  overlay.append(hoverPill)
  cleanups.push(() => hoverPill.remove())

  const HOVER_SEL = [
    '[data-contextual-tour-target="sidebar-navigation"] button',
    '[data-contextual-tour-target="sidebar-navigation"] [data-slot="context-menu-trigger"]',
    '[role="option"][data-worktree-id]',
    '[data-orca-explorer-shell] [data-index] > div',
    '[data-orca-explorer-shell] [data-index] button',
    '[data-right-sidebar-panel] [role="button"]',
    '.settings-view-shell aside button:not([disabled]):not([aria-label*="Clear"]):not([aria-label*="清除"])'
  ].join(', ')

  let hoveredEl = null
  let hoverRect = null
  let hoverAnim = null
  let hoverHideTimer = 0

  function moveHoverPill(target) {
    if (!isMotionOn() || !target) return hideHoverPill()
    const r = target.getBoundingClientRect()
    if (r.width < 30 || r.height < 16 || r.height > 120 || r.width > 420) return hideHoverPill()
    clearTimeout(hoverHideTimer)
    const next = { left: r.left, top: r.top, width: r.width, height: r.height }
    const sameColumn = hoverRect && Math.abs(hoverRect.left - next.left) < 48 && Math.abs(hoverRect.top - next.top) < 340

    if (hoverAnim) {
      try { hoverAnim.cancel() } catch { /* noop */ }
      hoverAnim = null
    }

    hoverPill.style.width = `${next.width}px`
    hoverPill.style.height = `${next.height}px`
    hoverPill.style.transform = `translate3d(${next.left}px, ${next.top}px, 0)`
    hoverPill.style.opacity = '1'

    if (sameColumn && hoverPill.dataset.shown === '1') {
      const dx = hoverRect.left - next.left
      const dy = hoverRect.top - next.top
      const sy = hoverRect.height / next.height
      hoverAnim = animateSpring(
        hoverPill,
        [
          { transform: `translate3d(${next.left + dx}px, ${next.top + dy}px, 0) scaleY(${sy.toFixed(3)})`, transformOrigin: 'top center' },
          { transform: `translate3d(${next.left}px, ${next.top}px, 0) scaleY(1)`, transformOrigin: 'top center' }
        ],
        { stiffness: 460, damping: 34, mass: 0.8 }
      )
    }
    hoverPill.dataset.shown = '1'
    hoverRect = next
  }

  function hideHoverPill() {
    hoverPill.style.opacity = '0'
    hoverPill.dataset.shown = '0'
    hoveredEl = null
    hoverRect = null
  }

  /* --------------------------------------------------------------------------------------- */
  /* 3. Segmented control FLIP glide (e.g. 名称/内容, 工作区/项目/全部)                      */
  /* --------------------------------------------------------------------------------------- */

  const segPrev = new WeakMap()

  function captureSegmented(group) {
    const active = group.querySelector('[data-state="on"], [aria-checked="true"]')
    if (active) segPrev.set(group, active.getBoundingClientRect())
  }

  function glideSegmented(group) {
    if (!isMotionOn()) return
    const prev = segPrev.get(group)
    const active = group.querySelector('[data-state="on"], [aria-checked="true"]')
    if (!prev || !active) return
    const next = active.getBoundingClientRect()
    const dx = prev.left - next.left
    if (Math.abs(dx) < 2) return
    const sx = prev.width / Math.max(1, next.width)
    animateSpring(
      active,
      [
        { transform: `translate3d(${dx}px, 0, 0) scaleX(${sx.toFixed(3)})`, transformOrigin: 'left center' },
        { transform: 'translate3d(0, 0, 0) scaleX(1)', transformOrigin: 'left center' }
      ],
      { stiffness: 440, damping: 32, mass: 0.85 }
    )
    segPrev.set(group, next)
  }

  /* --------------------------------------------------------------------------------------- */
  /* 4. Animated SVG icons on hover + damped-spring button press                             */
  /* --------------------------------------------------------------------------------------- */

  const iconCooldown = new WeakMap()

  on(
    document,
    'pointerover',
    (e) => {
      if (!isMotionOn() || !(e.target instanceof Element)) return

      // Magnetic sidebar highlight
      const row = e.target.closest(HOVER_SEL)
      if (row) {
        if (row !== hoveredEl) {
          hoveredEl = row
          moveHoverPill(row)
        }
      } else if (hoveredEl && !e.target.closest('[data-sidebar-content-shell], [data-right-sidebar-panel], .settings-view-shell aside')) {
        hideHoverPill()
      }

      // Micro-animated SVG icons inside buttons
      const host = e.target.closest('button, [role="button"], [role="tab"], #prism-chip')
      if (!host || host.disabled || host.closest('.xterm')) return
      if (e.relatedTarget instanceof Node && host.contains(e.relatedTarget)) return
      const svg = host.querySelector('svg')
      if (!svg) return
      const now = performance.now()
      if (now - (iconCooldown.get(svg) || 0) < 260) return
      iconCooldown.set(svg, now)
      animateSpring(
        svg,
        [
          { transform: 'translate3d(0, 0, 0) scale(1) rotate(0deg)' },
          { transform: 'translate3d(0, -1.5px, 0) scale(1.13) rotate(-6deg)', offset: 0.35 },
          { transform: 'translate3d(0, 0, 0) scale(1) rotate(0deg)' }
        ],
        { stiffness: 460, damping: 20, mass: 0.75 }
      )
    },
    { passive: true }
  )

  on(
    document,
    'pointerleave',
    () => hideHoverPill(),
    { passive: true }
  )

  on(
    document,
    'scroll',
    () => { if (hoveredEl) hideHoverPill() },
    { capture: true, passive: true }
  )

  /* --------------------------------------------------------------------------------------- */
  /* 5. Click ripples, sonar rings & tactile spring press                                    */
  /* --------------------------------------------------------------------------------------- */

  const RIPPLE_SEL =
    'button, [role="button"], [role="tab"], [role="option"], [role="menuitem"], [data-slot$="-item"], #prism-chip'

  function emitSonar(rect, radius = '10px') {
    const ring = document.createElement('div')
    ring.className = 'prism-sonar'
    ring.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;border-radius:${radius}`
    overlay.append(ring)
    setTimeout(() => ring.remove(), 580)
  }

  on(
    document,
    'pointerdown',
    (e) => {
      const s = getSettings()
      if (!s.enabled || e.button !== 0 || !(e.target instanceof Element)) return

      // Capture segmented control state before click mutates it
      const group = e.target.closest('[data-slot="toggle-group"], [role="radiogroup"]')
      if (group) {
        captureSegmented(group)
        requestAnimationFrame(() => glideSegmented(group))
      }

      const target = e.target.closest(RIPPLE_SEL)
      if (!target || target.closest('.xterm')) return
      const r = target.getBoundingClientRect()
      if (r.width > 900 || r.height > 260) return

      // Tactile damped-spring press on buttons & tabs
      if (s.motion && r.width < 460 && r.height < 96 && !target.querySelector('textarea, [contenteditable="true"]')) {
        animateSpring(
          target,
          [
            { transform: 'scale(1)' },
            { transform: 'scale(0.955)', offset: 0.25 },
            { transform: 'scale(1)' }
          ],
          { stiffness: 520, damping: 28, mass: 0.7 }
        )
      }

      // Luminous click ripple
      if (s.ripple) {
        const cs = getComputedStyle(target)
        const box = document.createElement('div')
        box.className = 'prism-ripple'
        box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:${cs.borderRadius}`
        const size = Math.hypot(r.width, r.height) * 2.15
        const dot = document.createElement('span')
        dot.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;width:${size}px;height:${size}px`
        box.append(dot)
        overlay.append(box)
        setTimeout(() => box.remove(), 600)

        if (target.matches('[role="option"][data-worktree-id], [data-testid="sortable-tab"]')) {
          emitSonar(r, cs.borderRadius || '8px')
        }
      }
    },
    true
  )

  on(
    document,
    'focusin',
    (e) => {
      if (!isMotionOn() || !(e.target instanceof Element)) return
      const composer = e.target.closest('.native-chat-composer-card')
      if (composer) emitSonar(composer.getBoundingClientRect(), '16px')
    },
    true
  )

  /* --------------------------------------------------------------------------------------- */
  /* 6. Observe active tab changes cleanly without polling                                   */
  /* --------------------------------------------------------------------------------------- */

  let tabSyncQueued = false
  function queueTabSync(animate = true) {
    if (tabSyncQueued) return
    tabSyncQueued = true
    requestAnimationFrame(() => {
      tabSyncQueued = false
      syncTabBar(animate)
    })
  }

  const TAB_OR_PAGE_SEL = '[data-testid="sortable-tab"], .settings-view-shell, [data-rail-page]'
  const tabObserver = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') {
        if (m.attributeName === 'data-active') {
          queueTabSync(true)
          return
        }
        if (
          (m.attributeName === 'aria-hidden' || m.attributeName === 'inert' || m.attributeName === 'class') &&
          m.target instanceof Element &&
          m.target.matches('[data-terminal-workbench-container]')
        ) {
          hideHoverPill()
          queueTabSync(false)
          return
        }
      }
      if (m.type === 'childList') {
        for (const list of [m.addedNodes, m.removedNodes]) {
          for (const n of list) {
            if (n instanceof Element && (n.matches?.(TAB_OR_PAGE_SEL) || n.querySelector?.(TAB_OR_PAGE_SEL))) {
              if (n.matches?.('.settings-view-shell, [data-rail-page]') || n.querySelector?.('.settings-view-shell, [data-rail-page]')) {
                hideHoverPill()
              }
              queueTabSync(false)
              return
            }
          }
        }
      }
    }
  })
  tabObserver.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-active', 'aria-hidden', 'inert', 'class'],
    childList: true
  })
  cleanups.push(() => tabObserver.disconnect())

  on(window, 'resize', () => {
    hideHoverPill()
    queueTabSync(false)
  })

  // Initial sync
  queueTabSync(false)

  return {
    syncTabBar: () => queueTabSync(false),
    hideHoverPill,
    animateSpring
  }
}
