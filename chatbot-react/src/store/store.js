// Creates the Redux store and persists auth + conversation state to localStorage.
// Imported by: main.jsx (Provider and session-expired listener).
import { configureStore } from '@reduxjs/toolkit'
import { setSessionActive } from 'services/session'
import { STORE_KEY } from 'utils/constants/constants'
import rootReducer from './rootReducer'
import { authInitialState } from './slices/authSlice'
import { conversationInitialState } from './slices/conversationSlice'

/**
 * Reads the saved auth state and the open conversation's id from localStorage (merged over initial state) so a reload keeps
 * the user logged in. Conversations themselves are never saved: they hold customers' names and messages, and are loaded
 * again from the server.
 * Returns undefined if nothing is saved or the JSON is broken.
 * Used in: this file (preloadedState of configureStore).
 */
function loadPersistedState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY))
    if (!saved) return undefined
    return {
      // Older versions saved the sign-in token here; it is dropped (the session is now an httpOnly cookie).
      auth: { ...authInitialState, user: saved.auth?.user ?? null, signedIn: Boolean(saved.auth?.signedIn) },
      conversation: { ...conversationInitialState, activeId: saved.conversation?.activeId ?? null },
    }
  } catch {
    return undefined
  }
}

// The app's single Redux store. Used in: main.jsx (<Provider store>, logout on session expiry).
const store = configureStore({
  reducer: rootReducer,
  preloadedState: loadPersistedState(),
  // The dev-only state checks (off in production builds) are slow on a large inbox; warn only when they get really slow.
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: { warnAfter: 1000 },
      immutableCheck: { warnAfter: 1000 },
    }),
})

// A token saved by an older version stays readable by any script on the page until it is removed.
try {
  localStorage.removeItem('access_token')
} catch {
  // Storage blocked: nothing to remove.
}
setSessionActive(store.getState().auth.signedIn)

/**
 * After every action: saves the user (without the profile picture, which is re-read with the session), the signed-in
 * flag and the open conversation's id to localStorage, and tells
 * services/session.js whether a user is signed in. No token is stored: the sign-in is an httpOnly cookie.
 * Used in: this file (store subscription, runs automatically).
 */
store.subscribe(() => {
  const { auth, conversation } = store.getState()
  setSessionActive(auth.signedIn)
  // Storage can be full or blocked (private mode); the app keeps working from memory, it just won't survive a reload.
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        auth: { user: auth.user && { ...auth.user, avatar: '' }, signedIn: auth.signedIn },
        conversation: { activeId: conversation.activeId },
      }),
    )
  } catch (err) {
    console.warn('Could not save the session to localStorage:', err.message)
  }
})

export default store
