// Single help center article page: breadcrumbs, article body, "Was this helpful?" feedback and related articles.
// Styled by ../helpCenter.css. Rendered by routes/index.jsx at `${urls.helpCenter}/:slug` inside PublicLayout.
import { useEffect, useState } from 'react'
import { ChevronRight, Clock, Eye, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { Link, useParams } from 'react-router-dom'
import NotFoundRoute from 'components/notFound/NotFoundRoute'
import LazyLoader from 'components/shared/Loader/LazyLoader'
import { formatDate } from 'helpers/formatTime'
import { urls } from 'routes/url'
import { fetchArticles, recordArticleView, sendArticleFeedback } from 'store/thunks/helpCenterThunk'
import { successToast } from 'utils/toastMessage'
import '../helpCenter.css'

/**
 * Article page: finds the published article by the URL slug and shows it, or the 404 page if not found.
 * Used in: routes/index.jsx (lazy-loaded route for `${urls.helpCenter}/:slug`); linked from pages/helpCenter/HelpCenter.jsx
 */
export default function Article() {
  const { t } = useTranslation()
  // Article slug from the URL, e.g. /help-center/<slug>
  const { slug } = useParams()
  const dispatch = useDispatch()
  const { articles, categories, status } = useSelector((store) => store.helpCenter)
  // True after the visitor clicks Yes/No; hides the feedback buttons
  const [voted, setVoted] = useState(false)

  // Load articles if the user opened this page directly: dispatch the fetchArticles thunk
  // (store/thunks/helpCenterThunk.js), which GETs pathObj.ARTICLE_LIST ('help-center/articles')
  useEffect(() => {
    if (status === 'idle') dispatch(fetchArticles())
  }, [dispatch, status])

  // Count this visit once the article is known to be published (the server also counts a visitor once per hour).
  const published = status === 'succeeded' && articles.some((item) => item.slug === slug && item.status === 'published')
  useEffect(() => {
    if (published) dispatch(recordArticleView({ slug }))
  }, [dispatch, published, slug])

  if (status === 'idle' || status === 'loading') return <LazyLoader />

  const article = articles.find((item) => item.slug === slug && item.status === 'published')
  if (!article) return <NotFoundRoute />

  // Category for the breadcrumb, other published articles in the same category, and read time (~200 words/min)
  const category = categories.find((item) => item.id === article.categoryId)
  const related = articles.filter(
    (item) => item.categoryId === article.categoryId && item.id !== article.id && item.status === 'published',
  )
  const readMinutes = Math.max(1, Math.round(article.body.join(' ').split(' ').length / 200))

  /**
   * Sends the visitor's answer to the server and shows a thank-you toast. A failed request is ignored: feedback is
   * never worth an error message.
   * Used in: this file (Yes / No buttons in the article feedback box)
   */
  const vote = (helpful) => {
    setVoted(true)
    dispatch(sendArticleFeedback({ slug, helpful }))
    successToast(t('hc.feedbackThanks'))
  }

  return (
    <div className="container article-layout">
      <article className="article-body">
        <nav className="breadcrumbs" aria-label={t('hc.breadcrumb')}>
          <Link to={urls.helpCenter}>{t('nav.helpCenter')}</Link>
          <ChevronRight size={14} />
          <Link to={`${urls.helpCenter}?category=${category?.id}`}>{category?.name}</Link>
        </nav>
        <h1 className="display-2">{article.title}</h1>
        <div className="article-meta">
          <span>{t('reports.updated', { time: formatDate(article.updatedAt) })}</span>
          <span>
            <Clock size={14} /> {t('hc.minRead', { count: readMinutes })}
          </span>
          <span>
            <Eye size={14} /> {t('hc.views', { count: article.views, value: article.views.toLocaleString() })}
          </span>
        </div>
        <div className="article-content">
          {article.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
        <div className="article-feedback card">
          {voted ? (
            <p>{t('hc.feedbackDone')}</p>
          ) : (
            <>
              <p>{t('hc.helpful')}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => vote(true)}>
                <ThumbsUp size={14} /> {t('hc.yes')}
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => vote(false)}>
                <ThumbsDown size={14} /> {t('common.no')}
              </button>
            </>
          )}
        </div>
      </article>

      {/* Section: sidebar with related articles from the same category */}
      <aside className="article-aside">
        <h2>{t('hc.moreIn', { name: category?.name })}</h2>
        {related.length === 0 && <p className="muted text-sm">{t('hc.noOther')}</p>}
        {related.map((item) => (
          <Link key={item.id} to={`${urls.helpCenter}/${item.slug}`}>
            {item.title}
          </Link>
        ))}
      </aside>
    </div>
  )
}
