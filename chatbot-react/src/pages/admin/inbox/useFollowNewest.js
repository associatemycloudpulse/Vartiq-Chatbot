// Keeps a thread on its newest message while that message is still getting its height. A mail body is drawn in a frame and
// pictures load after the thread is shown, so the thread grows for a moment after it has jumped to the bottom; without this
// the newest message would end up below the visible part.
// Imported by pages/admin/inbox/ConversationThread.jsx.
import { useEffect } from 'react'

// How far from the bottom (px) still counts as "at the newest message". Used in: this file.
const NEAR_BOTTOM = 8

/**
 * Scrolls the list in `threadRef` to its end whenever `key` changes (another conversation, a newer message, the customer
 * typing), and keeps it there while the messages below grow. It lets go as soon as the agent takes over: a click, a key
 * press, the wheel, a touch, or a scroll up and away from the bottom.
 * Used in: pages/admin/inbox/ConversationThread.jsx.
 */
export default function useFollowNewest(threadRef, key) {
  useEffect(() => {
    const list = threadRef.current
    if (!list) return undefined
    let following = true
    let lastTop = 0
    const toNewest = () => {
      list.scrollTop = list.scrollHeight
      lastTop = list.scrollTop
    }
    const stop = () => {
      following = false
    }
    // Only a scroll UP and away from the end is the agent's doing (the wheel over a mail frame never reaches this list as an
    // event). Growth below leaves the position where it was, so it is never mistaken for one.
    const onScroll = () => {
      const top = list.scrollTop
      if (top < lastTop - NEAR_BOTTOM && list.scrollHeight - top - list.clientHeight > NEAR_BOTTOM) stop()
      lastTop = top
    }
    toNewest()
    list.addEventListener('scroll', onScroll, { passive: true })
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) list.addEventListener(type, stop, { passive: true })
    // Each message is watched: when one grows while the view is still following, the view moves down with it.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => following && toNewest())
    if (observer) for (const child of list.children) observer.observe(child)
    return () => {
      observer?.disconnect()
      list.removeEventListener('scroll', onScroll)
      for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) list.removeEventListener(type, stop)
    }
  }, [threadRef, key])
}
