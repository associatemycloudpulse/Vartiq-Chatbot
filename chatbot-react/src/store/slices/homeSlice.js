// Marketing-site UI state — `store.home`: mobile menu, website live chat widget and demo-request status.
// Imported by: store/rootReducer.js and the header/layout/widget/contact/help-center components listed below.
import { createSlice } from '@reduxjs/toolkit'
import { loadWidgetChat, rateWidgetChat, sendWidgetMessage, startWidgetChat, submitDemoRequest } from 'store/thunks/homeThunk'

// Empty live chat state (no conversation yet). Used in: this file (initialState, endWidgetChat).
const emptyChat = {
  // 'idle' (nothing loaded), 'loading' (restoring a saved chat) or 'ready'.
  status: 'idle',
  // True while the pre-chat form is being submitted.
  starting: false,
  // The visitor's conversation { id, status, contactName, canRate, rating } or null before the chat starts.
  conversation: null,
  // True while someone on the team is typing a public reply (socket 'widget:typing').
  teamTyping: false,
  // True while the rating is being sent.
  rating: false,
  // Public messages { id, sender: 'contact' | 'agent', text, author, createdAt, pending?, failed? }.
  messages: [],
  // Agent replies received while the widget was closed (badge on the launcher).
  unread: 0,
}

// Default home state. Used in: this file (HomeSlice initialState).
const initialState = {
  mobileMenuOpen: false,
  widget: { open: false, ...emptyChat },
  demoStatus: 'idle',
}

/**
 * Appends a message unless one with the same id is already shown (socket events and API responses can both deliver it).
 * Used in: this file (receiveWidgetMessage, sendWidgetMessage.fulfilled).
 */
const addMessage = (widget, message) => {
  if (!widget.messages.some((item) => item.id === message.id)) widget.messages.push(message)
}

/**
 * Home slice. `mobileMenuOpen` is read in components/header/Header.jsx, `widget` in components/chatWidget/ChatWidget.jsx
 * and pages/helpCenter/HelpCenter.jsx, `demoStatus` in pages/contactUs/ContactUs.jsx.
 */
const HomeSlice = createSlice({
  name: 'home',
  initialState,
  reducers: {
    // Opens/closes the mobile nav menu. Used in: components/header/Header.jsx (hamburger button).
    toggleMobileMenu: (state) => {
      state.mobileMenuOpen = !state.mobileMenuOpen
    },
    // Closes the mobile nav menu. Used in: layouts/PublicLayout.jsx (on route change).
    closeMobileMenu: (state) => {
      state.mobileMenuOpen = false
    },
    // Opens/closes the chat widget. Used in: components/chatWidget/ChatWidget.jsx (launcher + minimise),
    // pages/helpCenter/HelpCenter.jsx (button that opens the widget if it is closed).
    toggleWidget: (state) => {
      state.widget.open = !state.widget.open
      if (state.widget.open) state.widget.unread = 0
    },
    // Adds a message pushed by the server (agent reply or the visitor's own message from another tab);
    // counts agent replies that arrive while the widget is closed. Ignores duplicates already shown
    // via the REST response so socket + API never double-render the same message.
    // Used in: components/chatWidget/ChatWidget.jsx (socket 'widget:message').
    receiveWidgetMessage: (state, action) => {
      const message = action.payload
      if (!message?.id) return
      const isNew = !state.widget.messages.some((item) => item.id === message.id)
      addMessage(state.widget, message)
      if (isNew && !state.widget.open && message.sender === 'agent') state.widget.unread += 1
    },
    // Updates the conversation status (open / pending / resolved) and whether it can be rated, pushed by the server
    // as { status, canRate }. Used in: components/chatWidget/ChatWidget.jsx (socket 'widget:status').
    setWidgetChatStatus: (state, action) => {
      const { status, canRate } = action.payload
      if (!state.widget.conversation) return
      state.widget.conversation.status = status
      if (canRate !== undefined) state.widget.conversation.canRate = canRate
    },
    // Shows / hides "Support is typing…". Used in: components/chatWidget/ChatWidget.jsx (socket 'widget:typing').
    setWidgetTeamTyping: (state, action) => {
      state.widget.teamTyping = Boolean(action.payload)
    },
    // Forgets the current chat so the pre-chat form shows again. Used in: components/chatWidget/ChatWidget.jsx ("Start a new chat").
    endWidgetChat: (state) => {
      Object.assign(state.widget, emptyChat)
    },
    // Resets the demo form status back to idle. Used in: pages/contactUs/ContactUs.jsx (on mount and "send another" button).
    resetDemoRequest: (state) => {
      state.demoStatus = 'idle'
    },
  },
  extraReducers: (builder) => {
    builder
      // Start chat: save the new conversation and its first message.
      .addCase(startWidgetChat.pending, (state) => {
        state.widget.starting = true
      })
      .addCase(startWidgetChat.fulfilled, (state, action) => {
        const { messages, ...conversation } = action.payload.conversation
        Object.assign(state.widget, { starting: false, status: 'ready', conversation, messages })
      })
      .addCase(startWidgetChat.rejected, (state) => {
        state.widget.starting = false
      })
      // Restore a saved chat after a refresh; on failure fall back to the pre-chat form.
      .addCase(loadWidgetChat.pending, (state) => {
        state.widget.status = 'loading'
      })
      .addCase(loadWidgetChat.fulfilled, (state, action) => {
        // Not refreshed (the network or server failed): keep what is on screen.
        if (action.payload?.stale) {
          state.widget.status = 'ready'
          return
        }
        const { messages, ...conversation } = action.payload
        // What the server holds, plus the messages typed here that it has not confirmed yet (still sending, or not sent) so a refresh never drops them.
        const unconfirmed = state.widget.messages.filter((message) => (message.pending || message.failed) && !messages.some((item) => item.id === message.id))
        Object.assign(state.widget, { status: 'ready', conversation, messages: [...messages, ...unconfirmed] })
      })
      .addCase(loadWidgetChat.rejected, (state) => {
        Object.assign(state.widget, emptyChat, { status: 'ready' })
      })
      // Send: show the message right away (pending), swap in the saved one on success, mark it failed on error.
      .addCase(sendWidgetMessage.pending, (state, action) => {
        state.widget.messages.push({
          id: action.meta.requestId,
          sender: 'contact',
          text: action.meta.arg,
          createdAt: Date.now(),
          pending: true,
        })
      })
      .addCase(sendWidgetMessage.fulfilled, (state, action) => {
        state.widget.messages = state.widget.messages.filter((message) => message.id !== action.meta.requestId)
        addMessage(state.widget, action.payload.message)
        if (state.widget.conversation) {
          state.widget.conversation.status = action.payload.status
          // Writing again reopens a resolved chat, which closes the rating prompt.
          if (action.payload.status !== 'resolved') state.widget.conversation.canRate = false
        }
      })
      .addCase(sendWidgetMessage.rejected, (state, action) => {
        const message = state.widget.messages.find((item) => item.id === action.meta.requestId)
        if (message) Object.assign(message, { pending: false, failed: true })
      })
      // Rating: keep the server's answer (canRate false, the saved rating).
      .addCase(rateWidgetChat.pending, (state) => {
        state.widget.rating = true
      })
      .addCase(rateWidgetChat.fulfilled, (state, action) => {
        state.widget.rating = false
        if (state.widget.conversation) {
          Object.assign(state.widget.conversation, { canRate: action.payload.canRate, rating: action.payload.rating })
        }
      })
      .addCase(rateWidgetChat.rejected, (state) => {
        state.widget.rating = false
      })
      // Demo request form: track loading / succeeded / failed for pages/contactUs/ContactUs.jsx.
      .addCase(submitDemoRequest.pending, (state) => {
        state.demoStatus = 'loading'
      })
      .addCase(submitDemoRequest.fulfilled, (state) => {
        state.demoStatus = 'succeeded'
      })
      .addCase(submitDemoRequest.rejected, (state) => {
        state.demoStatus = 'failed'
      })
  },
})

export const {
  toggleMobileMenu,
  closeMobileMenu,
  toggleWidget,
  receiveWidgetMessage,
  setWidgetChatStatus,
  setWidgetTeamTyping,
  endWidgetChat,
  resetDemoRequest,
} = HomeSlice.actions
export default HomeSlice.reducer
