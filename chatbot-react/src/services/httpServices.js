// HTTP helper functions (GET/POST/PUT/DELETE) that call chatbot-server through axios. The read helpers take an optional
// `config` ({ signal }) so a thunk can cancel its request (createApiThunk passes the thunk's abort signal). A GET may
// also reuse a recent answer (`maxAge`); any successful write forgets every kept answer, so a change is never hidden.
// Imported by: store/thunks/authThunk.js, homeThunk.js, conversationThunk.js, contactThunk.js, helpCenterThunk.js.
import { axiosInstance } from 'services/axiosInstance'

// Answers of GET requests made with `maxAge`, by URL and params: { at, res }. Used in: this file (apiGet, cleared).
const recent = new Map()

/**
 * Passes a write's answer through after forgetting every kept GET answer (the write may have changed any of them).
 * Used in: this file (apiPost, apiPostIdempotent, apiPut, apiPatch, apiDelete).
 */
const cleared = (promise) =>
  promise.then((res) => {
    recent.clear()
    return res
  })

/**
 * Sends a GET request with query params; `config.signal` (an AbortSignal) cancels it. With `config.maxAge` (ms) an
 * answer to the same URL and params from less than maxAge ago is reused instead of asking again, and a new answer is
 * kept for later (maxAge 0 = always ask, but keep the answer).
 * Used in: store/thunks/*Thunk.js (fetch thunks); maxAge in teamThunk.js (fetchTeam), quickReplyThunk.js.
 */
function apiGet(url, dataParams = {}, { maxAge, ...config } = {}) {
  if (maxAge === undefined) return axiosInstance.get(url, { ...config, params: dataParams })
  const key = `${url}?${JSON.stringify(dataParams)}`
  const kept = recent.get(key)
  if (kept && Date.now() - kept.at < maxAge) return Promise.resolve(kept.res)
  return axiosInstance.get(url, { ...config, params: dataParams }).then((res) => {
    recent.set(key, { at: Date.now(), res })
    return res
  })
}

/**
 * Sends a POST request with a JSON body; `config.signal` cancels it (only used for POST endpoints that read, such as
 * contacts/history: a request that changes data is never cancelled).
 * Used in: store/thunks/authThunk.js, homeThunk.js, conversationThunk.js, contactThunk.js (saveContact),
 * helpCenterThunk.js (saveArticle, changeArticleStatus).
 */
function apiPost(url, body, dataParams = {}, config = {}) {
  return cleared(axiosInstance.post(url, body, { ...config, params: dataParams }))
}

/**
 * Sends a POST request for a create / save / send endpoint. `payload` is the body plus an optional `idempotencyKey`
 * (helpers/idempotencyKey.js), which goes in the Idempotency-Key header so the server can replay a repeat of the
 * request instead of saving it twice (chatbot-server middleware/idempotency.js). Without a key it is a plain apiPost.
 * Used in: store/thunks/*Thunk.js (save / create / send thunks).
 */
function apiPostIdempotent(url, { idempotencyKey, ...body } = {}) {
  return cleared(axiosInstance.post(url, body, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}))
}

/**
 * Sends a PUT request with a JSON body.
 * Used in: store/thunks/authThunk.js (updateProfile).
 */
function apiPut(url, body, dataParams = {}) {
  return cleared(axiosInstance.put(url, body, { params: dataParams }))
}

/**
 * Sends a PATCH request with a JSON body (partial update).
 * Used in: store/thunks/teamThunk.js (updateAgent).
 */
function apiPatch(url, body, dataParams = {}) {
  return cleared(axiosInstance.patch(url, body, { params: dataParams }))
}

/**
 * Sends a GET request and returns the body as a Blob (file downloads such as CSV exports).
 * Used in: store/thunks/reportThunk.js (downloadInsightsCsv).
 */
function apiDownload(url, dataParams = {}) {
  return axiosInstance.get(url, { params: dataParams, responseType: 'blob' })
}

/**
 * Sends a DELETE request.
 * Used in: available for REST DELETE endpoints (contacts currently use POST contacts/delete).
 */
function apiDelete(url) {
  return cleared(axiosInstance.delete(url))
}

export { apiGet, apiPost, apiPostIdempotent, apiPut, apiPatch, apiDelete, apiDownload }
