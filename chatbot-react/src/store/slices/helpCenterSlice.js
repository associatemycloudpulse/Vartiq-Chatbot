// Help center state — `store.helpCenter`: categories, articles, search text and loading/saving flags.
// Imported by: store/rootReducer.js, pages/helpCenter/HelpCenter.jsx, pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx.
import { createSelector, createSlice } from '@reduxjs/toolkit'
import {
  changeArticleStatus,
  deleteArticle,
  deleteCategory,
  fetchArticles,
  recordArticleView,
  saveArticle,
  saveCategory,
  sendArticleFeedback,
} from 'store/thunks/helpCenterThunk'

// Default help center state. Used in: this file (HelpCenterSlice initialState).
const initialState = {
  categories: [],
  articles: [],
  search: '',
  status: 'idle',
  // Why the last load failed (message or translation key), shown with the Try again button.
  error: '',
  saving: false,
}

/**
 * Help center slice. Read in pages/helpCenter/HelpCenter.jsx, pages/helpCenter/article/Article.jsx,
 * pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx and ArticleEditor.jsx (`saving`).
 */
const HelpCenterSlice = createSlice({
  name: 'helpCenter',
  initialState,
  reducers: {
    // Stores the article search text. Used in: pages/helpCenter/HelpCenter.jsx and
    // pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx (search inputs).
    setArticleSearch: (state, action) => {
      state.search = action.payload
    },
  },
  extraReducers: (builder) => {
    builder
      // Loading articles: loading -> succeeded (save categories + articles) or failed.
      .addCase(fetchArticles.pending, (state) => {
        state.status = 'loading'
      })
      .addCase(fetchArticles.fulfilled, (state, action) => {
        state.status = 'succeeded'
        state.categories = action.payload.categories
        state.articles = action.payload.articles
      })
      .addCase(fetchArticles.rejected, (state, action) => {
        state.status = 'failed'
        state.error = action.payload ?? 'common.somethingWrong'
      })
      // Saving an article: toggle `saving`; add it to the top if new, otherwise replace the existing one.
      .addCase(saveArticle.pending, (state) => {
        state.saving = true
      })
      .addCase(saveArticle.fulfilled, (state, action) => {
        state.saving = false
        const index = state.articles.findIndex((item) => item.id === action.payload.id)
        if (index === -1) state.articles.unshift(action.payload)
        else state.articles[index] = action.payload
      })
      .addCase(saveArticle.rejected, (state) => {
        state.saving = false
      })
      // Publish / unpublish / archive: update the article's status in the list.
      .addCase(changeArticleStatus.fulfilled, (state, action) => {
        const article = state.articles.find((item) => item.id === action.payload.id)
        if (article) article.status = action.payload.status
      })
      .addCase(deleteArticle.fulfilled, (state, action) => {
        state.articles = state.articles.filter((item) => item.id !== action.payload.id)
      })
      // Categories: a new one goes to the end, a renamed one is replaced, a deleted one is removed.
      .addCase(saveCategory.fulfilled, (state, action) => {
        const index = state.categories.findIndex((item) => item.id === action.payload.id)
        if (index === -1) state.categories.push(action.payload)
        else state.categories[index] = action.payload
      })
      .addCase(deleteCategory.fulfilled, (state, action) => {
        state.categories = state.categories.filter((item) => item.id !== action.payload.id)
      })
      // A visitor's view / vote was counted by the server: show it on the page they are reading.
      .addCase(recordArticleView.fulfilled, (state, action) => {
        const article = state.articles.find((item) => item.slug === action.meta.arg.slug)
        if (article && action.payload.counted) article.views += 1
      })
      .addCase(sendArticleFeedback.fulfilled, (state, action) => {
        const article = state.articles.find((item) => item.slug === action.meta.arg.slug)
        if (article && action.payload.counted) article[action.meta.arg.helpful ? 'helpful' : 'notHelpful'] += 1
      })
  },
})

/**
 * Memoized selector: articles whose title or excerpt contains the search text (all articles if search is empty).
 * Used in: pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx (articles table), and this file (selectPublishedArticles).
 */
export const selectSearchedArticles = createSelector(
  [(state) => state.helpCenter.articles, (state) => state.helpCenter.search],
  (articles, search) => {
    const query = search.trim().toLowerCase()
    if (!query) return articles
    return articles.filter(
      (article) => article.title.toLowerCase().includes(query) || article.excerpt.toLowerCase().includes(query),
    )
  },
)

/**
 * Memoized selector: searched articles that are published (hides drafts from the public site).
 * Used in: pages/helpCenter/HelpCenter.jsx (public article list).
 */
export const selectPublishedArticles = createSelector([selectSearchedArticles], (articles) =>
  articles.filter((article) => article.status === 'published'),
)

export const { setArticleSearch } = HelpCenterSlice.actions
export default HelpCenterSlice.reducer
