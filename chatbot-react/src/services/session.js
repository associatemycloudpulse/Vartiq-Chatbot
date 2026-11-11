// Whether this browser has a signed-in session, for code outside React (the axios interceptors). The sign-in token
// itself is an httpOnly cookie that scripts cannot read; this flag only says "the server accepted a sign-in".
// Imported by: store/store.js (keeps it current), services/axiosInstance.js and services/errorHandler.js.

// Set by setSessionActive. Used in: this file (isSessionActive).
let active = false

/**
 * Remembers whether a user is signed in. Used in: store/store.js (on load and after every action).
 */
export const setSessionActive = (value) => {
  active = Boolean(value)
}

/**
 * True while a user is signed in. Used in: services/errorHandler.js (a 401 then means "session expired").
 */
export const isSessionActive = () => active
