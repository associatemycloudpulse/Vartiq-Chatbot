// Help center admin page: article stats, search + category filter, article table with publish/draft toggle, the article
// editor modal and the category manager.
// Styled by ./helpCenterAdmin.css (+ shared table/stat-card styles).
// Rendered by src/routes/index.jsx at urls.helpCenterAdmin ('/admin/help-center') inside AdminLayout.
import { useEffect, useState } from 'react'
import { BookOpen, CircleAlert, ExternalLink, FolderCog, Plus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { Link } from 'react-router-dom'
import Loader from 'components/shared/Loader/Loader'
import { relativeTime } from 'helpers/formatTime'
import { urls } from 'routes/url'
import { selectSearchedArticles, setArticleSearch } from 'store/slices/helpCenterSlice'
import { changeArticleStatus, fetchArticles } from 'store/thunks/helpCenterThunk'
import { errorToast } from 'utils/toastMessage'
import ArticleEditor from './ArticleEditor'
import CategoryManager from './CategoryManager'
import './helpCenterAdmin.css'

/**
 * Help center admin page component: loads articles, filters them, toggles status and opens ArticleEditor.
 * Used in: routes/index.jsx (lazy-loaded route for urls.helpCenterAdmin).
 */
export default function HelpCenterAdmin() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Help center slice state: load status, search text, categories and all articles (store/slices/helpCenterSlice.js).
  const { status, error, search, categories, articles: allArticles } = useSelector((store) => store.helpCenter)
  // Articles matching the search text (selectSearchedArticles selector in helpCenterSlice.js).
  const searched = useSelector(selectSearchedArticles)
  // Selected category filter ('all' or a category id).
  const [categoryId, setCategoryId] = useState('all')
  // Article being edited: null = closed, {} = new article, article object = edit.
  const [editing, setEditing] = useState(null)
  // True while the category manager modal is open.
  const [managingCategories, setManagingCategories] = useState(false)

  // On first visit (status 'idle') dispatch fetchArticles thunk -> GET pathObj.ARTICLE_LIST ('help-center/articles').
  useEffect(() => {
    if (status === 'idle') dispatch(fetchArticles())
  }, [dispatch, status])

  // Searched articles further filtered by category. Used in: article table.
  const articles = categoryId === 'all' ? searched : searched.filter((article) => article.categoryId === categoryId)
  // Count of published and draft articles. Used in: Published / Drafts stat cards (archived ones are in neither).
  const published = allArticles.filter((article) => article.status === 'published').length
  const drafts = allArticles.filter((article) => article.status === 'draft').length
  // Sum of views across all articles. Used in: Total views stat card.
  const totalViews = allArticles.reduce((sum, article) => sum + article.views, 0)
  /**
   * Returns the category name for a category id ('—' if not found).
   * Used in: this file (Category column of the article table).
   */
  const categoryName = (id) => categories.find((category) => category.id === id)?.name ?? '—'

  /**
   * Flips an article between 'published' and 'draft' (an archived one is published again) via the changeArticleStatus thunk
   * -> POST pathObj.ARTICLE_STATUS ('help-center/articles/status').
   * Used in: this file (status badge button in each table row).
   */
  const toggleStatus = async (article) => {
    const nextStatus = article.status === 'published' ? 'draft' : 'published'
    try {
      await dispatch(changeArticleStatus({ articleId: article.id, status: nextStatus })).unwrap()
    } catch (message) {
      errorToast(message)
    }
  }

  return (
    <div className="page">
      {/* Section: header with "View portal" link (public help center) and "New article" button */}
      <div className="page-header">
        <div>
          <h1>{t('admin.nav.helpCenter')}</h1>
          <p>{t('hcAdmin.subtitle')}</p>
        </div>
        <div className="page-header-actions">
          <Link to={urls.helpCenter} target="_blank" className="btn btn-outline">
            <ExternalLink size={16} /> {t('hcAdmin.viewPortal')}
          </Link>
          <button type="button" className="btn btn-outline" onClick={() => setManagingCategories(true)}>
            <FolderCog size={16} /> {t('hcAdmin.categories')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing({})}>
            <Plus size={16} /> {t('hcAdmin.newArticle')}
          </button>
        </div>
      </div>

      {/* Section: stat cards */}
      <div className="stat-grid hc-admin-stats">
        <div className="card stat-card">
          <span>{t('hcAdmin.status.published')}</span>
          <strong>{published}</strong>
        </div>
        <div className="card stat-card">
          <span>{t('hcAdmin.drafts')}</span>
          <strong>{drafts}</strong>
        </div>
        <div className="card stat-card">
          <span>{t('hcAdmin.categories')}</span>
          <strong>{categories.length}</strong>
        </div>
        <div className="card stat-card">
          <span>{t('hcAdmin.totalViews')}</span>
          <strong>{totalViews.toLocaleString()}</strong>
        </div>
      </div>

      {/* Section: search (setArticleSearch reducer, shared with public pages/helpCenter/HelpCenter.jsx) + category filter + article table */}
      <div className="card table-card">
        <div className="toolbar">
          <div className="input-icon">
            <Search />
            <input
              className="input"
              value={search}
              onChange={(event) => dispatch(setArticleSearch(event.target.value))}
              placeholder={t('hcAdmin.search')}
              aria-label={t('hcAdmin.search')}
            />
          </div>
          <select
            className="select"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            aria-label={t('hcAdmin.filterCategory')}
          >
            <option value="all">{t('hcAdmin.allCategories')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>

        {status === 'loading' ? (
          <div className="lazy-loader">
            <Loader label={t('hcAdmin.loading')} />
          </div>
        ) : status === 'failed' && allArticles.length === 0 ? (
          <div className="empty-state" role="alert">
            <CircleAlert />
            <strong>{t('errors.loadFailed')}</strong>
            <span className="text-sm">{t(error)}</span>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => dispatch(fetchArticles())}>
              {t('common.tryAgain')}
            </button>
          </div>
        ) : articles.length === 0 ? (
          <div className="empty-state">
            <BookOpen />
            <strong>{t('hcAdmin.noArticles')}</strong>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('hcAdmin.title')}</th>
                  <th>{t('templates.categoryLabel')}</th>
                  <th>{t('contactPanel.status')}</th>
                  <th className="hide-sm">{t('hcAdmin.views')}</th>
                  <th className="hide-sm">{t('hcAdmin.updated')}</th>
                </tr>
              </thead>
              <tbody>
                {articles.map((article) => (
                  <tr key={article.id} className="is-clickable" onClick={() => setEditing(article)}>
                    <td className="hc-admin-title">
                      <strong>{article.title}</strong>
                      <span>{article.excerpt}</span>
                    </td>
                    <td className="nowrap">{categoryName(article.categoryId)}</td>
                    <td>
                      <button
                        type="button"
                        className={article.status === 'published' ? 'badge badge-green status-toggle' : 'badge status-toggle'}
                        title={article.status === 'published' ? t('hcAdmin.toDraft') : t('hcAdmin.toPublish')}
                        onClick={(event) => {
                          event.stopPropagation()
                          toggleStatus(article)
                        }}
                      >
                        {t(`hcAdmin.status.${article.status}`, { defaultValue: article.status })}
                      </button>
                    </td>
                    <td className="hide-sm">
                      {article.views.toLocaleString()}
                      {article.helpful + article.notHelpful > 0 && (
                        <span className="muted text-sm hc-admin-votes"> · {article.helpful} 👍 {article.notHelpful} 👎</span>
                      )}
                    </td>
                    <td className="hide-sm muted nowrap">{relativeTime(article.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section: create/edit modal (pages/admin/helpCenterAdmin/ArticleEditor.jsx) */}
      {editing && <ArticleEditor article={editing} categories={categories} onClose={() => setEditing(null)} />}
      {managingCategories && (
        <CategoryManager categories={categories} articles={allArticles} onClose={() => setManagingCategories(false)} />
      )}
    </div>
  )
}
