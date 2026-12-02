# Vartiq — React

Marketing site, auth pages and support dashboard for Vartiq, built with Vite, React 19, Redux Toolkit,
React Router and Socket.IO. Talks to `chatbot-server` (see `../chatbot-server/README.md`).

## Getting started

```bash
npm install
cp .env.example .env   # VITE_API_BASE_URL, defaults to http://localhost:5000/v1
npm run dev            # http://localhost:5173
npm run build
npm run lint
npm test             # unit tests of the Redux slices (vitest)
```

The server must be running; there is no mock API.

## Deploying

`npm run build` writes content-hashed file names to `dist/assets` (`Team-3fa9c1.js`; see `vite.config.js`). Serve `dist/`
as a single-page app (unknown paths return `index.html`). A file's name changes whenever its content does, so `/assets` can
be cached for a year, while `index.html` (which names the current files) must always be re-checked. `chatbot-server` does
not serve the client, so set this on the web server or CDN that does, for example with nginx:

```nginx
location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
location / { try_files $uri /index.html; add_header Cache-Control "no-cache"; }
```

Netlify / Cloudflare Pages use a `_headers` file (`/assets/*` then `  Cache-Control: public, max-age=31536000, immutable`);
Vercel uses `headers` in `vercel.json`.

The sign-in token is an httpOnly cookie set by `chatbot-server` (see its `.env.example`: `CLIENT_URL`, `COOKIE_SAMESITE`),
so a script injected into the page cannot read it, and the app sends it with `withCredentials`. Serve the web app and the
API on the same site (for example `app.example.com` and `api.example.com`) so browsers keep accepting the cookie. As a
further layer against injected scripts, send a Content-Security-Policy header from the same web server, for example
`default-src 'self'; connect-src 'self' <API origin> wss://<API host>; img-src 'self' data: blob: https: http:;
style-src 'self' 'unsafe-inline'`, and test the site with it before enforcing. The only untrusted HTML the app shows is
incoming mail, and that is drawn in a sandboxed frame with a stricter policy of its own (`src/helpers/emailFrame.js`). The
app's policy applies inside that frame too, which is why it must allow inline styles and `blob:` / `https:` / `http:`
pictures (mail pictures load only after the agent chooses "Load images").

## Installable app (PWA)

The app can be installed on a phone, tablet or computer (Chrome / Edge: the install icon in the address bar or "Install app";
Android: "Add to Home screen"; iOS Safari: Share, then "Add to Home Screen"). It opens in its own window and starts on
`/login-options`: a signed-in person is sent straight to their own start page (admin → dashboard, agent → inbox, demo → profile),
anyone else sees the sign-in choice.

It uses no plugin, only three small files in `public/`: `manifest.webmanifest` (name, icons, colours, standalone display, an
Inbox shortcut), `sw.js` (the service worker) and `offline.html`, plus the icons in `public/icons/`. `src/helpers/serviceWorker.js`
registers the worker, in production builds only (in development any old worker is removed, so it never hides a change).

**What is cached, and what is not.** The worker stores only a fixed list of public files (the offline page, the favicon and the app
icons), the same for everyone. It never stores pages, scripts, styles, API answers, Socket.IO traffic or anything from another
origin, and it ignores every request that is not a GET. So no conversation, contact, token or other private data can end up in
Cache Storage, signing out leaves nothing to clear, and the app is never served stale after a deploy (the browser still fetches
every page and script from the network). With no connection a page shows `offline.html` instead of the browser's error page.

**Updates.** `npm run build` stamps a new id into `dist/sw.js` (`vite.config.js`), so every deploy changes that file. The browser
checks it on every page load (and a tab that stays open asks again after an hour); the new worker takes over at once and deletes
the old version's cache. Nothing else has to be done.

**Hosting.** Installing needs HTTPS (`localhost` counts as secure for testing). Serve `sw.js`, `manifest.webmanifest` and `offline.html`
from the site root with `Cache-Control: no-cache` (the nginx rule above for `/` already does that; `sw.js` must never be behind a
long cache, or browsers will not see updates). If you send a Content-Security-Policy, `'self'` also covers the worker and the
manifest (`worker-src` and `manifest-src` fall back to `default-src`).

**Testing it.** `npm run build` then `npx vite preview` and open the address it prints in Chrome: DevTools → Application shows the
manifest, "Installable", the worker and Cache Storage (only the six static files). Stop the preview server and reload a page to see
the offline page. The same build over HTTPS on a real host is the final check on a phone.

## Structure

```
src/
  main.jsx             entry: Redux Provider, router, session-expiry listener
  App.jsx              toasts, scroll restoration, error boundary, routes
  assets/css/          global design system (style.css) and breakpoints (media.css)
  layouts/             page shells: PublicLayout, AuthLayout, AdminLayout (+ their CSS)
  components/
    shared/            reusable UI: Modal, Loader, Avatar, Form inputs, ErrorBoundary, ...
    <feature>/         site-wide pieces: header, footer, sidebar, chatWidget, productPreview, ...
  pages/<page>/        one folder per route; page-only sub-components and CSS live next to the page
  routes/              url map (url.js), route tree (index.jsx), role guards (protectedRoute.jsx)
  services/            API layer: axios instance, HTTP helpers, endpoint paths, socket client
  store/
    slices/            Redux Toolkit slices: state, reducers, selectors
    thunks/            API calls (createApiThunk) whose results the slices handle
    rootReducer.js     combines slices, resets everything on logout
    store.js           configureStore + localStorage persistence of the session
  helpers/             formatting, theme, scroll and UI-interaction helpers
  locales/             i18n.js (i18next setup, saved language, <html lang>) + en.json / hi.json (every UI text)
  utils/
    constants/         shape of the marketing content, demo data, regexes, validation message keys
    formValidation.js  shared field rules (emailError, passwordError, collectErrors)
    toastMessage.js    success / error / info toasts
```

Imports are absolute from `src` (e.g. `import Logo from 'components/shared/Logo/Logo'`), configured in
`vite.config.js` and `jsconfig.json`.

## Languages (English / हिंदी)

Every text on screen comes from `src/locales/en.json`. A component reads
one with `const { t } = useTranslation()` and `t('nav.pricing')`; plain JS files (helpers, toasts) use `i18n.t` from
`locales/i18n`. Text with a link or bold part uses `<Trans i18nKey="..." components={{ link: <Link ... /> }} />`.
To add a text: add the key to `en.json`, then use `t('section.key')`. Messages that come from the server are shown as the server sends them.

## Conventions

- Components are PascalCase `.jsx` files with a camelCase CSS file next to them (`Team.jsx` + `team.css`).
  Everything else (folders, slices, thunks, helpers, constants) is camelCase.
- Components do not call the API. They dispatch a thunk from `store/thunks/*` and read state through
  `useSelector`. Business rules (filtering, sorting, counts) live in slice selectors.
- New endpoint: add the path to `services/apiPath.js`, a thunk built with `createApiThunk` (which unwraps
  `{ data }` and rejects with a readable message), then handle it in a slice.
- Errors: a rejected thunk carries the server's message, which components show with `errorToast`. A 401 on a
  signed-in request fires `chatbot:session-expired` and `main.jsx` signs the user out. A render crash shows the
  `ErrorBoundary` screen instead of a blank page.

## Routes

| Area      | Paths                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------- |
| Public    | `/`, `/features`, `/solutions`, `/pricing`, `/contact-us`, `/help-center`, `/privacy-policy`, `/terms-of-service` |
| Sign-in   | `/login-options` (sign-in page with an Admin / Agent toggle), `/admin/login` and `/agent/login` (same page, opened on that tab), `/forgot-password`, `/logout`; `/login` and `/sign-in` redirect to `/login-options` |
| Dashboard | `/dashboard`, `/admin/inbox`, `/admin/contacts`, `/admin/campaigns`, `/admin/demo-requests`, `/admin/reports`, `/admin/help-center`, `/admin/team`, `/admin/settings`, `/admin/profile` |

There is no sign-up page and no customer account. The first admin is created in the database (see
`../chatbot-server/README.md`, "First administrator") and invites agents from `/admin/team`; an invited agent sets a
password with the emailed code, then signs in at `/agent/login`.

Dashboard pages need an `admin` or `agent` session. Agents only get the inbox and their profile; every other dashboard
page is admin-only (`routes/protectedRoute.jsx`, enforced again by the API).
