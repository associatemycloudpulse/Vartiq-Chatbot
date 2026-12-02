// Auth state (logged-in user, signed-in flag, loading status, error) — `store.auth`. The sign-in token itself is an
// httpOnly cookie the browser keeps; it is never in the Redux state or localStorage.
// Imported by: store/rootReducer.js, store/store.js, main.jsx, pages/logout/Logout.jsx.
import { createSlice, isFulfilled, isPending, isRejected } from '@reduxjs/toolkit'
import {
  changePassword,
  confirmVerificationCode,
  fetchSession,
  forgotPassword,
  logoutUser,
  resetPassword,
  updateAvailability,
  updateAvatar,
  updateMfa,
  updatePreferences,
  updateProfile,
  verifyResetCode,
} from 'store/thunks/authThunk'

// Starting auth state. Used in: this file (initialState, logout reset) and store/store.js (merged with saved state on reload).
export const authInitialState = {
  user: null,
  // True while the server's sign-in cookie is believed valid; a 401 resets it (services/errorHandler.js).
  signedIn: false,
  status: 'idle',
  error: null,
  // True once the saved user has been confirmed by the server on this page load (or came from a login just now).
  // Never persisted (store/store.js saves only user + signedIn), so every reload checks the role again.
  sessionChecked: false,
}

// Auth thunks that drive the form spinners, so loading/error status can be handled once with matchers
// (fetchSession is left out: a background session check must not disable the sign-in forms).
// Used in: this file (addMatcher calls).
const authThunks = [forgotPassword, verifyResetCode, resetPassword, updateProfile, logoutUser]

/**
 * Auth slice. `status === 'loading'` drives spinners on the sign-in, ForgotPassword and Settings pages;
 * `store.auth.signedIn` / `sessionChecked` are read by routes/protectedRoute.jsx and components/header/Header.jsx.
 */
const AuthSlice = createSlice({
  name: 'auth',
  initialState: authInitialState,
  reducers: {
    // Clears user + signed-in flag (rootReducer also resets every other slice).
    // Used in: pages/logout/Logout.jsx, main.jsx (session expired).
    logout: () => authInitialState,
    // Starts the session after a sign-in that pages/auth/signIn/loginApi.js has already completed: save the user and mark
    // the session signed in (persisted by store/store.js). The user comes straight from the server, so the session counts
    // as checked. Used in: pages/auth/signIn/SignIn.jsx.
    sessionStarted: (state, action) => {
      state.user = action.payload
      state.signedIn = true
      state.sessionChecked = true
    },
    // Clears the last auth error. Used in: not dispatched anywhere yet.
    clearAuthError: (state) => {
      state.error = null
    },
  },
  extraReducers: (builder) => {
    builder
      // Session check: the server's copy of the user (its role decides which pages open) replaces the saved one.
      // The saved user and role in localStorage are only a hint. When the FIRST check of a page load fails (a 401, the
      // server down, offline) the hint is dropped and the person is signed out here, so no page opens or redirects on a role
      // the server never confirmed; the cookie is untouched, so a reload signs in again once the server answers. A failed
      // refresh later in the session (after the role was confirmed) keeps the confirmed user.
      .addCase(fetchSession.fulfilled, (state, action) => {
        state.user = action.payload.user
        state.sessionChecked = true
      })
      .addCase(fetchSession.rejected, (state) => {
        if (!state.sessionChecked) return authInitialState
        return state
      })
      // Name / email (and an admin's workspace) saved on the My profile page: merge new fields into the user.
      .addCase(updateProfile.fulfilled, (state, action) => {
        state.user = { ...state.user, ...action.payload }
      })
      // A verified email / mobile number: the answer carries the user with the new flag.
      .addCase(confirmVerificationCode.fulfilled, (state, action) => {
        state.user = { ...state.user, ...action.payload.user }
      })
      // Sound preferences and the password change answer with the user (the password change
      // also sets a fresh session cookie), so the stored user stays in step with the server.
      .addCase(updatePreferences.fulfilled, (state, action) => {
        state.user = { ...state.user, ...action.payload }
      })
      .addCase(updateMfa.fulfilled, (state, action) => {
        state.user = { ...state.user, ...action.payload }
      })
      // The profile picture (set or removed): the server answers with the user.
      .addCase(updateAvatar.fulfilled, (state, action) => {
        state.user = { ...state.user, ...action.payload }
      })
      // The agent's online / busy / offline choice (the server answers with the user).
      .addCase(updateAvailability.fulfilled, (state, action) => {
        state.user = { ...state.user, ...action.payload }
      })
      .addCase(changePassword.fulfilled, (state, action) => {
        if (action.payload?.user) state.user = { ...state.user, ...action.payload.user }
      })
      // Shared status handling for every auth thunk: loading -> idle, or failed with the error message.
      .addMatcher(isPending(...authThunks), (state) => {
        state.status = 'loading'
        state.error = null
      })
      .addMatcher(isFulfilled(...authThunks), (state) => {
        state.status = 'idle'
      })
      .addMatcher(isRejected(...authThunks), (state, action) => {
        state.status = 'failed'
        state.error = action.payload
      })
  },
})

export const { logout, clearAuthError, sessionStarted } = AuthSlice.actions
export default AuthSlice.reducer
