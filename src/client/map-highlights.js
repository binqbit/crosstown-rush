const stopSelector = '[data-linked-stop], [data-map-stop]'
const actionSelector = '[data-action], [data-map-action], [data-preview-action]'

function actionIndex(el) {
  return el?.dataset.action ?? el?.dataset.mapAction ?? el?.dataset.previewAction
}

// Address inspection and a legal move can point at the same stop. Only the
// move previews a road. A parcel may be addressed several streets away.
export function bindMapHighlights(content, canInspect) {
  let pinnedStop, activeStop, activeAction

  function paint(source) {
    const target = canInspect() && content.contains(source) ? source : null
    const address = target?.closest(stopSelector)?.dataset
    const stop = pinnedStop ?? address?.linkedStop ?? address?.mapStop
    const action = pinnedStop ? undefined : actionIndex(target?.closest(actionSelector))
    if (stop !== activeStop) {
      for (const el of content.querySelectorAll(stopSelector)) {
        el.classList.toggle('is-stop-linked', stop !== undefined && (el.dataset.linkedStop ?? el.dataset.mapStop) === stop)
      }
      if (stop && !pinnedStop && target.closest('[data-linked-stop]')) panMapToStop(content, stop)
      activeStop = stop
    }
    if (action !== activeAction) {
      for (const el of content.querySelectorAll(actionSelector)) {
        el.classList.toggle('is-preview', action !== undefined && actionIndex(el) === action)
      }
      activeAction = action
    }
  }

  function keyboardTarget() {
    return document.activeElement?.matches(':focus-visible') ? document.activeElement : null
  }
  content.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return
    const linked = event.target.closest(stopSelector + ', ' + actionSelector)
    paint(linked ? event.target : keyboardTarget())
  })
  content.addEventListener('pointerleave', () => paint(keyboardTarget()))
  content.addEventListener('focusin', event => paint(event.target))
  content.addEventListener('focusout', event => paint(event.relatedTarget?.matches?.(':focus-visible') ? event.relatedTarget : null))

  return function refresh(stop) {
    for (const el of content.querySelectorAll('.is-stop-linked, .is-preview'))
      el.classList.remove('is-stop-linked', 'is-preview')
    pinnedStop = stop
    activeStop = activeAction = undefined
    paint(null)
  }
}

function panMapToStop(content, stop) {
  const signs = content.querySelectorAll('.world-stop[data-map-stop="' + CSS.escape(stop) + '"]')
  const sign = [...signs].find(el => el.getClientRects().length)
  if (!sign) return null
  const scroller = sign.closest('.map-scroller')
  const viewport = scroller.getBoundingClientRect()
  const marker = sign.getBoundingClientRect()
  if (marker.left < viewport.left + 4 || marker.right > viewport.right - 4)
    scroller.scrollLeft += (marker.left + marker.right - viewport.left - viewport.right) / 2
  if (marker.top < viewport.top + 4 || marker.bottom > viewport.bottom - 4)
    scroller.scrollTop += (marker.top + marker.bottom - viewport.top - viewport.bottom) / 2
  return sign
}

export function revealMapStop(content, stop) {
  const sign = panMapToStop(content, stop)
  if (!sign) return
  const board = sign.closest('.trip-board')
  const top = board.getBoundingClientRect().top
  const bottom = sign.getBoundingClientRect().bottom
  if (top < 0 || bottom > window.innerHeight) {
    if (bottom - top <= window.innerHeight) board.scrollIntoView({block:'start', behavior:'instant'})
    else sign.scrollIntoView({block:'center', behavior:'instant'})
  }
}
