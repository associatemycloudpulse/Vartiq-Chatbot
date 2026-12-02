// New-message sound for the dashboard: three short tones made with the Web Audio API (no audio files), the browser
// autoplay unlock, and the rules that decide when a customer message is worth a sound or a desktop notification.
// Imported by: layouts/AdminLayout.jsx (plays on a live message), pages/admin/profile/NotificationSection.jsx (sample).

// Shortest time between two sounds, so a burst of messages plays one. Used in: this file (createMessageAlerts).
export const SOUND_GAP_MS = 2000
// How many recent message ids are remembered to avoid a second alert for the same message. Used in: this file.
const SEEN_LIMIT = 300

// The tones: each note is [frequency in Hz, start in seconds, length in seconds]. Used in: this file (playTone).
const TONES = {
  ding: [[880, 0, 0.4]],
  bell: [[660, 0, 0.5], [990, 0.12, 0.6]],
  chime: [[523.25, 0, 0.3], [659.25, 0.15, 0.3], [783.99, 0.3, 0.5]],
}

// One shared audio context (browsers limit how many can exist). Used in: this file (getContext).
let audioContext = null

/**
 * The shared AudioContext, created on first use; null when the browser has none.
 * Used in: this file (playTone, unlockAudio).
 */
const getContext = () => {
  if (audioContext) return audioContext
  try {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return null
    audioContext = new Context()
    return audioContext
  } catch {
    return null
  }
}

/**
 * Lets sounds play: browsers keep audio suspended until the user has clicked or pressed a key. Call it from such an
 * event. Never throws.
 * Used in: layouts/AdminLayout.jsx (first click / key press), pages/admin/profile/NotificationSection.jsx ("Play sample").
 */
export const unlockAudio = () => {
  try {
    const context = getContext()
    if (context?.state === 'suspended') context.resume().catch(() => {})
  } catch {
    // No audio available: the page keeps working without sound.
  }
}

/**
 * Plays one of the tones ('ding', 'bell', 'chime'; anything else plays 'ding'). Never throws.
 * Used in: this file (createMessageAlerts), pages/admin/profile/NotificationSection.jsx ("Play sample").
 */
export const playTone = (tone) => {
  try {
    const context = getContext()
    if (!context) return
    // Still locked: starting a note now would only log the autoplay warning and stay silent. Inside a user gesture
    // (e.g. "Play sample") resume first, then play; with no gesture yet, skip it instead of queuing old tones.
    if (context.state === 'suspended') {
      if (navigator.userActivation?.isActive) context.resume().then(() => playTone(tone), () => {})
      return
    }
    if (context.state !== 'running') return
    const start = context.currentTime
    for (const [frequency, offset, length] of TONES[tone] ?? TONES.ding) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = frequency
      // Quick fade in, then a smooth fade out, so the note does not click.
      gain.gain.setValueAtTime(0.0001, start + offset)
      gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + length)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start + offset)
      oscillator.stop(start + offset + length + 0.05)
    }
  } catch {
    // Audio blocked or unavailable: silence is fine.
  }
}

/**
 * True when a conversation falls under the user's "play for" choice: 'mine' (assigned to me), 'mine-and-unassigned' or
 * 'all'. `assignee` is the conversation's assignee as the dashboard receives it: 'me', a teammate's name, or empty.
 * Used in: this file (createMessageAlerts), pages/admin/profile/NotificationSection.jsx (help text).
 */
export const matchesScope = (when, assignee) => {
  if (when === 'all') return true
  if (when === 'mine') return assignee === 'me'
  return assignee === 'me' || !assignee
}

/**
 * True when a live push carries a new message written by the customer (not by an agent, not a private note, not a
 * status / tag change that has no message).
 * Used in: this file (createMessageAlerts).
 */
export const isCustomerMessage = (message) => Boolean(message?.id) && message.sender === 'contact' && !message.isPrivate

/**
 * A short plain-text preview of a message for a desktop notification: tags removed, white space collapsed, cut to
 * `max` characters.
 * Used in: layouts/AdminLayout.jsx (desktop notification body).
 */
export const previewText = (text, max = 100) => {
  const plain = String(text ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain
}

/**
 * Creates the gate for live customer messages. `handle` is called for every 'conversation:upsert' push and answers what
 * to do: `{ sound, desktop }`. A message id is judged once (a refetch or reconnect cannot replay it); the sound is
 * limited to one per SOUND_GAP_MS and is off when the conversation is open in the focused window or the user turned
 * sound off; a desktop notification is wanted only while the page is hidden. Both follow the "play for" choice.
 * `play` is injectable for tests.
 * Used in: layouts/AdminLayout.jsx.
 */
export const createMessageAlerts = (play = playTone) => {
  const seen = new Set()
  let lastSoundAt = 0

  /**
   * @param {{ conversation: object, message?: object, prefs?: object, viewing: boolean, hidden: boolean, now?: number }} push
   * Used in: layouts/AdminLayout.jsx (onUpsert).
   */
  const handle = ({ conversation, message, prefs, viewing, hidden, now = Date.now() }) => {
    const none = { sound: false, desktop: false }
    if (!isCustomerMessage(message) || seen.has(message.id)) return none
    seen.add(message.id)
    if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value)

    if (!matchesScope(prefs?.when ?? 'mine-and-unassigned', conversation?.assignee)) return none
    const desktop = hidden

    let sound = false
    if (prefs?.enabled !== false && !viewing && now - lastSoundAt >= SOUND_GAP_MS) {
      lastSoundAt = now
      play(prefs?.tone ?? 'ding')
      sound = true
    }
    return { sound, desktop }
  }

  return { handle }
}
