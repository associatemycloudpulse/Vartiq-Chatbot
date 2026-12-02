// Marketing-site API thunks (demo request form, website live chat). Results handled in store/slices/homeSlice.js.
// Imported by: store/slices/homeSlice.js, pages/contactUs/ContactUs.jsx, components/chatWidget/ChatWidget.jsx.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost, apiPostIdempotent } from 'services/httpServices'
import { VISITOR_TOKEN } from 'utils/constants/constants'
import { createApiThunk } from './createApiThunk'

/**
 * Submits the "Request a demo" form; HomeSlice tracks `demoStatus` (loading / succeeded / failed).
 * API: POST marketing/demo-request (pathObj.DEMO_REQUEST).
 * Used in: pages/contactUs/ContactUs.jsx (form submit).
 */
export const submitDemoRequest = createApiThunk('home/submitDemoRequest', (payload) =>
  apiPostIdempotent(pathObj.DEMO_REQUEST, payload),
)

/**
 * Starts a live chat ({ name, email, text }) and saves the returned visitor token so the chat survives a refresh;
 * HomeSlice stores the conversation. API: POST widget/chat/start (pathObj.WIDGET_START).
 * Used in: components/chatWidget/ChatWidget.jsx (pre-chat form submit).
 */
export const startWidgetChat = createApiThunk('home/startWidgetChat', async (body) => {
  const res = await apiPostIdempotent(pathObj.WIDGET_START, body)
  localStorage.setItem(VISITOR_TOKEN, res.data.data.visitorToken)
  return res
})

/**
 * Reloads the visitor's saved chat (needs the visitor token); if the chat no longer exists the token is removed
 * so the pre-chat form shows again. A network or server hiccup is different: the chat may well still exist, so the answer is
 * { stale: true } ("not refreshed") and the chat on screen stays as it is; the caller can try again.
 * API: GET widget/chat (pathObj.WIDGET_CHAT).
 * Used in: components/chatWidget/ChatWidget.jsx (on mount when a visitor token is saved, and after the live connection came back).
 */
export const loadWidgetChat = createApiThunk('home/loadWidgetChat', async () => {
  try {
    return await apiGet(pathObj.WIDGET_CHAT)
  } catch (err) {
    if ([401, 404].includes(err.response?.status)) {
      localStorage.removeItem(VISITOR_TOKEN)
      throw err
    }
    // createApiThunk reads res.data.data, so the marker is wrapped the way a reply is.
    return { data: { data: { stale: true } } }
  }
})

/**
 * Sends the visitor's message to the support team; HomeSlice shows it right away and confirms it on success.
 * API: POST widget/chat/messages (pathObj.WIDGET_SEND).
 * Used in: components/chatWidget/ChatWidget.jsx (composer submit).
 */
export const sendWidgetMessage = createApiThunk('home/sendWidgetMessage', (text) =>
  apiPost(pathObj.WIDGET_SEND, { text }),
)

/**
 * Sends the visitor's rating of their resolved chat ({ score: 1–5, comment }); HomeSlice stores the returned chat state.
 * API: POST widget/chat/rating (pathObj.WIDGET_RATING).
 * Used in: components/chatWidget/ChatRating.jsx (rating card submit).
 */
export const rateWidgetChat = createApiThunk('home/rateWidgetChat', (body) => apiPost(pathObj.WIDGET_RATING, body))
