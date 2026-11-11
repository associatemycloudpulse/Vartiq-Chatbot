// Public help center page: article search, category filter, article list and "Chat with us" box.
// Styled by ./helpCenter.css. Rendered by routes/index.jsx at urls.helpCenter ('/help-center') inside PublicLayout.
import { useEffect } from 'react'
import { BookOpen, ChevronRight, CircleAlert, CreditCard, Eye, MessagesSquare, Rocket, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { Link, useSearchParams } from 'react-router-dom'
import Loader from 'components/shared/Loader/Loader'
import { urls } from 'routes/url'
import { selectPublishedArticles, setArticleSearch } from 'store/slices/helpCenterSlice'
import { fetchArticles } from 'store/thunks/helpCenterThunk'
import { toggleWidget } from 'store/slices/homeSlice'
import './helpCenter.css'

// Icon for each category card, keyed by category id (falls back to BookOpen)
const CATEGORY_ICONS = { 'getting-started': Rocket, channels: MessagesSquare, billing: CreditCard }

/**
 * Help center home: search box, category cards, filtered/popular article list and a button to open the chat widget.
 * Used in: routes/index.jsx (lazy-loaded route for urls.helpCenter)
 */
export default function HelpCenter() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Selected category is kept in the `?category=` URL query (also set by the breadcrumb link in article/Article.jsx)
  const [params, setParams] = useSearchParams()
  const categoryId = params.get('category')
  const { categories, status, error, search } = useSelector((store) => store.helpCenter)
  // Whether the floating chat widget is already open (store/slices/homeSlice.js)
  const widgetOpen = useSelector((store) => store.home.widget.open)
  // Published articles that match the current search text (selector in store/slices/helpCenterSlice.js)
  const published = useSelector(selectPublishedArticles)

  // Load articles once: dispatch the fetchArticles thunk (store/thunks/helpCenterThunk.js),
  // which GETs pathObj.ARTICLE_LIST ('help-center/articles'), only while the store is still 'idle'
  useEffect(() => {
    if (status === 'idle') dispatch(fetchArticles())
  }, [dispatch, status])

  // Articles to list: search results or the chosen category, otherwise the 6 most viewed
  const category = categories.find((item) => item.id === categoryId)
  const visible = category ? published.filter((article) => article.categoryId === category.id) : published
  const listed = search || category ? visible : [...visible].sort((a, b) => b.views - a.views).slice(0, 6)
  const listTitle = search ? t('hc.results', { search }) : category ? category.name : t('hc.popular')

  return (
    <>
      {/* Section: hero with the article search input (updates setArticleSearch in HelpCenterSlice) */}
      <section className="hc-hero">
        <div className="container">
          <span className="eyebrow">
            <BookOpen size={14} /> {t('nav.helpCenter')}
          </span>
          <h1 className="display-1">{t('hc.title')}</h1>
          <div className="hc-search input-icon">
            <Search />
            <input
              className="input"
              value={search}
              onChange={(event) => dispatch(setArticleSearch(event.target.value))}
              placeholder={t('hc.searchPlaceholder')}
              aria-label={t('hcAdmin.search')}
            />
          </div>
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          {/* Section: loader while fetching, otherwise category cards and the article list */}
          {status === 'loading' ? (
            <div className="lazy-loader">
              <Loader label={t('hcAdmin.loading')} />
            </div>
          ) : status === 'failed' && categories.length === 0 ? (
            <div className="empty-state card" role="alert">
              <CircleAlert />
              <strong>{t('errors.loadFailed')}</strong>
              <p>{t(error)}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => dispatch(fetchArticles())}>
                {t('common.tryAgain')}
              </button>
            </div>
          ) : (
            <>
              {!search && (
                <div className="hc-categories">
                  {categories.map((item) => {
                    const Icon = CATEGORY_ICONS[item.id] ?? BookOpen
                    const count = published.filter((article) => article.categoryId === item.id).length
                    const active = item.id === categoryId
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={active ? 'hc-category card is-active' : 'hc-category card'}
                        onClick={() => setParams(active ? {} : { category: item.id })}
                      >
                        <span className="feature-card-icon">
                          <Icon size={20} />
                        </span>
                        <strong>{item.name}</strong>
                        <span>{item.description}</span>
                        <em>{t('hcAdmin.cat.articles', { count })}</em>
                      </button>
                    )
                  })}
                </div>
              )}

              <div className="hc-list-head">
                <h2 className="display-3">{listTitle}</h2>
                {category && !search && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setParams({})}>
                    {t('hc.showAll')}
                  </button>
                )}
              </div>

              {listed.length === 0 ? (
                <div className="empty-state card">
                  <Search />
                  <strong>{t('hcAdmin.noArticles')}</strong>
                  <p>{t('hc.noArticlesText')}</p>
                </div>
              ) : (
                <div className="hc-articles card">
                  {listed.map((article) => (
                    <Link key={article.id} to={`${urls.helpCenter}/${article.slug}`} className="hc-article-row">
                      <div>
                        <strong>{article.title}</strong>
                        <span>{article.excerpt}</span>
                      </div>
                      <span className="hc-article-views">
                        <Eye size={14} /> {article.views.toLocaleString()}
                      </span>
                      <ChevronRight size={18} />
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Section: "Still need help?" box; button opens the chat widget via toggleWidget (HomeSlice) if it is closed */}
          <div className="hc-contact card">
            <div>
              <h3 className="display-3">{t('hc.stillNeed')}</h3>
              <p className="muted">{t('hc.oneMessage')}</p>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => !widgetOpen && dispatch(toggleWidget())}>
              <MessagesSquare size={16} /> {t('widget.chatWithUs')}
            </button>
          </div>
        </div>
      </section>
    </>
  )
}
