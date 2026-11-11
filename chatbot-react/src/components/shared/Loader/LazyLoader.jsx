// LazyLoader: full-area centered loading spinner shown while a page is loading.
// Styled by `.lazy-loader` in `components/shared/Loader/loader.css`. Rendered by `routes/index.jsx`,
// `pages/logout/Logout.jsx` and `pages/helpCenter/article/Article.jsx`.
import Loader from './Loader'

/**
 * Wraps `Loader` in a centered container. Takes no props.
 * Used in: `routes/index.jsx` (Suspense fallback for lazy pages in `withSuspense`), `pages/logout/Logout.jsx`
 * (while logging out), `pages/helpCenter/article/Article.jsx` (while the article loads)
 */
export default function LazyLoader() {
  return (
    <div className="lazy-loader">
      <Loader />
    </div>
  )
}
