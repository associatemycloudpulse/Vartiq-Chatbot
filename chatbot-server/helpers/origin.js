// Which browser origins may call the API, open the live socket and send a cookie-authenticated request.
// Imported by app.js (CORS, Socket.IO) and middleware/csrfGuard.js.
import { env } from '../config/env.js'

// Matches localhost / 127.0.0.1 / [::1] origins on any port (allowed only outside production).
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/**
 * Decides if a browser origin may call the API: no origin (server-to-server/tools), one of CLIENT_URL,
 * or any localhost origin when not in production.
 * Used in: app.js (cors `origin` callback and initSocket), middleware/csrfGuard.js and socket/index.js (cookie login).
 */
export const isAllowedOrigin = (origin) =>
  !origin || env.clientUrls.includes(origin) || (!env.isProduction && LOCAL_ORIGIN.test(origin))
