// ErrorBoundary: catches errors thrown while rendering a page (or loading its lazy chunk after a redeploy) and shows a
// recovery screen instead of a blank app. It clears itself on a page change, on "Try again" and after a dev hot reload. Styled only by global classes in `assets/css/style.css`.
// Rendered by `App.jsx` around the route tree.
import { Component } from 'react'
import { RefreshCw } from 'lucide-react'
import { Translation } from 'react-i18next'

/**
 * Shows the children, or a "Something went wrong" screen with Reload / Back to home once a child throws.
 * When `resetKey` changes (App.jsx passes the current path) the error is cleared, so moving to another page recovers
 * without remounting healthy layouts (and their live sockets) on every navigation. "Try again" clears it in place, and
 * in development a hot reload (a fixed file) clears it too, so no full page reload is needed.
 * Used in: `App.jsx`.
 */
export default class ErrorBoundary extends Component {
  state = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error) {
    return { error }
  }

  // A new resetKey (the user moved to another page) clears the error before rendering.
  static getDerivedStateFromProps(props, state) {
    return props.resetKey === state.resetKey ? null : { error: null, resetKey: props.resetKey }
  }

  // Dev only: after Vite hot-swaps a fixed module, render the page again instead of staying on the error screen.
  componentDidMount() {
    this.stopListening = import.meta.hot ? this.listenForHotUpdate() : undefined
  }

  componentWillUnmount() {
    this.stopListening?.()
  }

  listenForHotUpdate() {
    const retry = () => this.setState({ error: null })
    import.meta.hot.on("vite:afterUpdate", retry)
    return () => import.meta.hot.off("vite:afterUpdate", retry)
  }

  componentDidCatch(error, info) {
    console.error('Render error:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    // <Translation> (not a hook: this is a class) re-renders the screen when the language changes.
    return (
      <Translation>
        {(t) => (
          <section className="section pixel-bg">
            <div className="container section-heading">
              <h1 className="display-1">{t('errors.crashTitle')}</h1>
              <p className="lead">{t('errors.crashText')}</p>
              <div className="btn-row is-center">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => this.setState({ error: null })}>
                  <RefreshCw size={18} /> {t('common.tryAgain')}
                </button>
                <button type="button" className="btn btn-outline btn-lg" onClick={() => window.location.reload()}>
                  {t('errors.reload')}
                </button>
                {/* Plain link: the router may be part of what failed. */}
                <a href="/" className="btn btn-outline btn-lg">
                  {t('errors.backHome')}
                </a>
              </div>
            </div>
          </section>
        )}
      </Translation>
    )
  }
}
