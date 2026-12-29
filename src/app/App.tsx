import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import AppRoutes from './routes'

type Theme = 'dark' | 'light'

function initialTheme(): Theme {
  try {
    return window.localStorage.getItem('oop-theme') === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const location = useLocation()

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem('oop-theme', theme)
    } catch {
      // The theme still applies for this session when storage is blocked.
    }
  }, [theme])

  // Route changes swap content in place (single-page app), and the browser
  // keeps the old scroll offset; reset it so a newly opened lesson starts at
  // the top instead of wherever the previous page ended.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  const toggle = () => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }

  return (
    <div className="min-h-screen bg-base text-hi">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-4">
          <Link
            to="/"
            className="inline-flex items-center min-h-[44px] text-lg font-semibold tracking-tight"
          >
            C++ OOP Lab
          </Link>
          <nav className="flex items-center gap-2" aria-label="Site">
            {location.pathname !== '/' ? (
              <Link
                to="/"
                className="inline-flex min-h-[44px] min-w-[44px] items-center px-3 text-mid underline-offset-4 hover:underline"
              >
                All topics
              </Link>
            ) : null}
            <button
              type="button"
              onClick={toggle}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius)] border border-line px-3"
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-8">
        <AppRoutes />
      </main>
    </div>
  )
}
