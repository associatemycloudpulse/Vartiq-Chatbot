// Combines all slice reducers into one and resets the whole state on logout.
// Imported by: store/store.js.
import { combineReducers } from '@reduxjs/toolkit'
import auth, { logout } from './slices/authSlice'
import contact from './slices/contactSlice'
import conversation from './slices/conversationSlice'
import helpCenter from './slices/helpCenterSlice'
import home from './slices/homeSlice'
import notification from './slices/notificationSlice'
import teamPresence from './slices/teamPresenceSlice'

// State shape: store.auth, store.home, store.conversation, store.notification, store.contact, store.helpCenter, store.teamPresence.
// Used in: this file (rootReducer).
const appReducer = combineReducers({
  auth,
  home,
  conversation,
  notification,
  contact,
  helpCenter,
  teamPresence,
})

/**
 * Root reducer: on the `logout` action it passes undefined state so every slice goes back to its initial state.
 * Used in: store/store.js (configureStore reducer).
 */
const rootReducer = (state, action) => {
  if (action.type === logout.type) {
    return appReducer(undefined, action)
  }
  return appReducer(state, action)
}

export default rootReducer
