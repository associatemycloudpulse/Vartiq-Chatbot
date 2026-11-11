// PublicLayout: page shell for the marketing website – Header, current page, Footer and the floating ChatWidget.
// No own CSS file (global styles in `assets/css/style.css` target `.site-main`). Rendered by `routes/index.jsx` (PUBLIC ROUTES).
import { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import { Outlet, useLocation } from 'react-router-dom'
import ChatWidget from 'components/chatWidget/ChatWidget'
import Footer from 'components/footer/Footer'
import Header from 'components/header/Header'
import { closeMobileMenu } from 'store/slices/homeSlice'

/**
 * Layout route for public pages. `<Outlet />` renders Home, Features, Solutions, Pricing, ContactUs,
 * HelpCenter, Article, Legal or NotFoundRoute. Takes no props.
 * Used in: `routes/index.jsx`
 */
export default function PublicLayout() {
  const dispatch = useDispatch()
  // Current URL path – used to detect page navigation.
  const { pathname } = useLocation()

  // Close the header's mobile menu whenever the user navigates to another page.
  useEffect(() => {
    dispatch(closeMobileMenu())
  }, [dispatch, pathname])

  return (
    <>
      <Header />
      {/* Section: main content – the active public page renders here */}
      <main className="site-main">
        <Outlet />
      </main>
      <Footer />
      <ChatWidget />
    </>
  )
}
