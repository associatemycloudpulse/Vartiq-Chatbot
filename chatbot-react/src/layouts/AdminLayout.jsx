// AdminLayout: dedicated shell for the admin panel – sidebar, admin header, and page content.
// Does not include the public website Header, Footer, or ChatWidget.
// Styled by layouts/dashboardLayout.css. Rendered by routes/index.jsx under /admin/*.
import { useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector, useStore } from 'react-redux'
import { Outlet, useNavigate } from 'react-router-dom'
import AdminHeader from 'components/admin/AdminHeader'
import AppSidebar from 'components/sidebar/AppSidebar'
import { showDesktopNotification } from 'helpers/desktopNotification'
import { createMessageAlerts, previewText, unlockAudio } from 'helpers/notificationSound'
import { DEMO_ROLE, inboxFor, normalizeRole, urls } from 'routes/url'
import { SESSION_EXPIRED_EVENT } from 'services/errorHandler'
import { refreshSession, scheduleRenewal } from 'services/tokenRefresh'
import {
  connectAgentSocket,
  disconnectAgentSocket,
  joinConversation,
  leaveConversation,
} from 'services/socket'
import {
  removeConversation,
  setActiveConversation,
  setPresence,
  setVisitorTyping,
  upsertConversation,
} from 'store/slices/conversationSlice'
import { receiveNotification, setUnreadCount } from 'store/slices/notificationSlice'
import { setTeamPresence } from 'store/slices/teamPresenceSlice'
import { fetchConversations, fetchMessages, fetchOverview } from 'store/thunks/conversationThunk'
import { fetchNotifications } from 'store/thunks/notificationThunk'
import './shellTokens.css'
import './dashboardLayout.css'

// How long after the last live push the list and the dashboard numbers are read from the server again.
// Used in: this file (scheduleRefresh).
const REFRESH_DELAY_MS = 1500

/**
 * True when the agent is looking at this conversation right now (inbox page open with it selected).
 */
const isViewing = (state, conversationId) =>
  [urls.inbox, urls.agentInbox].includes(window.location.pathname) &&
  state.conversation.activeId === conversationId

// A list loaded this recently is not read again when the live connection opens (ms). Used in: this file (onConnect).
const FRESH_LIST_MS = 5000

/**
 * Layout route for admin pages. `<Outlet />` renders Dashboard, Inbox, Settings, etc.
 * Used in: routes/index.jsx
 */
export default function AdminLayout() {
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const store = useStore()
  // Decides which live customer messages get a sound / desktop notification (one per message, at most one sound per
  // couple of seconds). Reads the user's sound settings from the store, so a saved change applies at once.
  const [alerts] = useState(() => createMessageAlerts())
  const status = useSelector((state) => state.conversation.status)
  const signedIn = useSelector((state) => state.auth.signedIn)
  // A demo account has no inbox: it loads no conversations and opens no live connection (the API would refuse both).
  const isDemo = useSelector((state) => normalizeRole(state.auth.user?.role) === DEMO_ROLE)
  const activeId = useSelector((state) => state.conversation.activeId)
  // When the inbox list last finished loading: a socket that connects right after it needs no second read of the same data.
  const loadedAtRef = useRef(0)
  useEffect(() => {
    if (status === 'succeeded') loadedAtRef.current = Date.now()
  }, [status])
  const activeIdRef = useRef(activeId)
  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  // Browsers only allow sound after the user has interacted with the page: unlock audio on the first click or key press.
  useEffect(() => {
    const unlock = () => {
      unlockAudio()
      window.removeEventListener('click', unlock)
      window.removeEventListener('keydown', unlock)
    }
    window.addEventListener('click', unlock)
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('click', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  useEffect(() => {
    if (isDemo) return undefined
    if (status === 'idle') {
      dispatch(fetchConversations())
      dispatch(fetchOverview())
    }
  }, [dispatch, status, isDemo])

  // The bell's notifications are read from the server as soon as the user is signed in (so a reload or a new login finds them).
  useEffect(() => {
    if (!isDemo && signedIn) dispatch(fetchNotifications())
  }, [dispatch, signedIn, isDemo])

  useEffect(() => {
    // A demo account has no inbox: no live connection either (the server would refuse it and the client would keep retrying).
    if (isDemo || !signedIn) return undefined
    const socket = connectAgentSocket(signedIn)
    if (!socket) return undefined

    // The list is a page of what the server holds, so counts and membership (a chat that now matches another tab) are
    // read again a moment after the last push instead of once per message. A hidden tab makes no request: the live
    // pushes already keep the list current, and the numbers are read once when the tab is shown again.
    let refreshTimer = null
    let refreshWaiting = false
    const refreshNow = () => {
      refreshWaiting = false
      dispatch(fetchConversations())
      dispatch(fetchOverview())
    }
    const scheduleRefresh = () => {
      clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => {
        if (document.hidden) refreshWaiting = true
        else refreshNow()
      }, REFRESH_DELAY_MS)
    }
    const onVisible = () => {
      if (!document.hidden && refreshWaiting) refreshNow()
    }
    document.addEventListener('visibilitychange', onVisible)

    const onUpsert = ({ conversation, message }) => {
      dispatch(upsertConversation({ conversation, message }))
      scheduleRefresh()
      // Sound for a new customer message (per the user's profile settings), and a desktop notification when the tab is
      // hidden. Silent for the conversation that is open in the focused window.
      const state = store.getState()
      const { desktop } = alerts.handle({
        conversation,
        message,
        prefs: state.auth.user?.notificationSound,
        viewing: isViewing(state, conversation.id) && document.hasFocus(),
        hidden: document.hidden,
      })
      if (desktop) {
        showDesktopNotification(conversation.contact.name, previewText(message.text), {
          tag: conversation.id,
          onClick: () => {
            navigate(inboxFor(state.auth.user))
            dispatch(setActiveConversation(conversation.id))
          },
        })
      }
    }

    // The server only pushes conversations this user may access; a reassigned one is taken out of the inbox.
    const onRemove = ({ id }) => {
      dispatch(removeConversation(id))
      scheduleRefresh()
    }

    // Who else is viewing / typing in the open conversation, and whether the customer is typing.
    const onPresence = (payload) => dispatch(setPresence(payload))
    const onVisitorTyping = (payload) => dispatch(setVisitorTyping(payload))
    // The bell: a notification saved for this user (with the unread number after it), or the unread number alone after reading in
    // another tab or opening the conversation - then the list is read again so the rows show their new state.
    const onNotification = (payload) => dispatch(receiveNotification(payload))
    const onNotificationCount = ({ unreadCount }) => {
      dispatch(setUnreadCount(unreadCount))
      dispatch(fetchNotifications())
    }
    // Who on the team is online / busy / offline right now (the whole team, sent when anyone connects, leaves or switches).
    const onTeamPresence = (payload) => dispatch(setTeamPresence(payload))

    // Runs on the first connect and on every reconnect. Pushes sent before this socket was connected (a chat
    // started between the REST list load and the handshake, or during a network drop) are missed, so a list that
    // already loaded is fetched again. The "list was read a moment ago" shortcut only applies to the first connect: after a drop,
    // whatever was pushed while the socket was down is missing however recent the last read was.
    let connectedBefore = false
    const onConnect = () => {
      const reconnected = connectedBefore
      connectedBefore = true
      joinConversation(socket, activeIdRef.current)
      // Notifications pushed while the socket was down are read again after a reconnect.
      if (reconnected) dispatch(fetchNotifications())
      if (store.getState().conversation.status === 'succeeded' && (reconnected || Date.now() - loadedAtRef.current > FRESH_LIST_MS)) {
        dispatch(fetchConversations())
        dispatch(fetchOverview())
        if (activeIdRef.current) dispatch(fetchMessages({ conversationId: activeIdRef.current }))
      }
    }

    const onConnectError = (err) => {
      console.warn('Agent socket connection error:', err.message)
    }

    // The server closes an agent socket itself when the short-lived access token ended or the account was deactivated. Try to renew the session first:
    // on success services/socket.js opens the socket again with the new token; only when the server refuses is the person signed out, like an API 401
    // (main.jsx listener). With no answer the renewal is tried again in a moment.
    const onDisconnect = async (reason) => {
      if (reason !== 'io server disconnect') return
      const outcome = await refreshSession()
      if (outcome === 'denied') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      else if (outcome === 'error') scheduleRenewal(Date.now() + 90 * 1000)
    }

    socket.on('conversation:upsert', onUpsert)
    socket.on('conversation:remove', onRemove)
    socket.on('conversation:presence', onPresence)
    socket.on('conversation:visitor-typing', onVisitorTyping)
    socket.on('team:presence', onTeamPresence)
    socket.on('notification:new', onNotification)
    socket.on('notification:count', onNotificationCount)
    socket.on('connect', onConnect)
    socket.on('connect_error', onConnectError)
    socket.on('disconnect', onDisconnect)
    if (socket.connected) onConnect()

    return () => {
      clearTimeout(refreshTimer)
      document.removeEventListener('visibilitychange', onVisible)
      socket.off('conversation:upsert', onUpsert)
      socket.off('conversation:remove', onRemove)
      socket.off('conversation:presence', onPresence)
      socket.off('conversation:visitor-typing', onVisitorTyping)
      socket.off('team:presence', onTeamPresence)
      socket.off('notification:new', onNotification)
      socket.off('notification:count', onNotificationCount)
      socket.off('connect', onConnect)
      socket.off('connect_error', onConnectError)
      socket.off('disconnect', onDisconnect)
      disconnectAgentSocket()
    }
  }, [dispatch, store, signedIn, isDemo, alerts, navigate])

  useEffect(() => {
    if (isDemo || !signedIn || !activeId) return undefined
    const socket = connectAgentSocket(signedIn)
    if (!socket) return undefined
    joinConversation(socket, activeId)
    return () => leaveConversation(socket, activeId)
  }, [isDemo, signedIn, activeId])

  return (
    <div className="dashboard adminPanel">
      <AppSidebar />
      <div className="dashboardMain">
        <AdminHeader />
        <div className="adminContent">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
