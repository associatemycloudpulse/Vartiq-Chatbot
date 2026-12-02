// Help center API thunks (articles + categories). Results handled in store/slices/helpCenterSlice.js.
// Imported by: store/slices/helpCenterSlice.js, pages/helpCenter/*, pages/admin/helpCenterAdmin/*.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost, apiPostIdempotent } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads all help-center categories and articles. Ignored while a load is already running (the pages ask on mount, and a
 * development double-mount or two pages opening together must not send it twice).
 * API: GET help-center/articles (pathObj.ARTICLE_LIST).
 * Used in: pages/helpCenter/HelpCenter.jsx, pages/helpCenter/article/Article.jsx,
 * pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx (on mount when status is idle).
 */
export const fetchArticles = createApiThunk('helpCenter/fetchArticles', () => apiGet(pathObj.ARTICLE_LIST), {
  condition: (arg, { getState }) => getState().helpCenter.status !== 'loading',
})

/**
 * Creates or updates an article; HelpCenterSlice inserts or replaces it in `articles`.
 * API: POST help-center/articles/save (pathObj.SAVE_ARTICLE).
 * Used in: pages/admin/helpCenterAdmin/ArticleEditor.jsx (save article).
 */
export const saveArticle = createApiThunk('helpCenter/saveArticle', (payload) => apiPostIdempotent(pathObj.SAVE_ARTICLE, payload))

/**
 * Deletes an article ({ articleId }); the slice removes it from `articles`.
 * API: POST help-center/articles/delete (pathObj.ARTICLE_DELETE).
 * Used in: pages/admin/helpCenterAdmin/ArticleEditor.jsx (Delete button).
 */
export const deleteArticle = createApiThunk('helpCenter/deleteArticle', (body) => apiPost(pathObj.ARTICLE_DELETE, body))

/**
 * Creates a category ({ name, description }) or renames one ({ id, name, description }).
 * API: POST help-center/categories/save (pathObj.CATEGORY_SAVE).
 * Used in: pages/admin/helpCenterAdmin/CategoryManager.jsx.
 */
export const saveCategory = createApiThunk('helpCenter/saveCategory', (payload) => apiPostIdempotent(pathObj.CATEGORY_SAVE, payload))

/**
 * Deletes an empty category ({ id }).
 * API: POST help-center/categories/delete (pathObj.CATEGORY_DELETE).
 * Used in: pages/admin/helpCenterAdmin/CategoryManager.jsx.
 */
export const deleteCategory = createApiThunk('helpCenter/deleteCategory', (body) => apiPost(pathObj.CATEGORY_DELETE, body))

/**
 * Tells the server a visitor opened a published article ({ slug }); it adds a view at most once per visitor per hour.
 * API: POST help-center/articles/view (pathObj.ARTICLE_VIEW).
 * Used in: pages/helpCenter/article/Article.jsx (on open).
 */
export const recordArticleView = createApiThunk('helpCenter/recordArticleView', (body) => apiPost(pathObj.ARTICLE_VIEW, body))

/**
 * Sends a visitor's "Was this article helpful?" answer ({ slug, helpful }).
 * API: POST help-center/articles/feedback (pathObj.ARTICLE_FEEDBACK).
 * Used in: pages/helpCenter/article/Article.jsx (Yes / No buttons).
 */
export const sendArticleFeedback = createApiThunk('helpCenter/sendArticleFeedback', (body) =>
  apiPost(pathObj.ARTICLE_FEEDBACK, body),
)

/**
 * Publishes, unpublishes or archives an article ({ articleId, status }).
 * API: POST help-center/articles/status (pathObj.ARTICLE_STATUS).
 * Used in: pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx (publish / draft toggle).
 */
export const changeArticleStatus = createApiThunk('helpCenter/changeArticleStatus', (body) =>
  apiPost(pathObj.ARTICLE_STATUS, body),
)
