import "@fontsource-variable/vazirmatn"
import "@fontsource-variable/inter"
import "@fontsource-variable/geist-mono"
import "./index.css"
import "./i18n"

import { StrictMode, lazy, Suspense } from "react"
import { createRoot } from "react-dom/client"

import App from "./App"
import { ErrorBoundary, ErrorFallback } from "./components/app/ErrorBoundary"
import { inTauri } from "./lib/agy"

if (inTauri) {
  // no browser context menu / reload in the desktop app (text fields keep their menu)
  window.addEventListener("contextmenu", (e) => {
    const t = e.target instanceof HTMLElement ? e.target : null
    if (!t?.closest("input, textarea, [contenteditable=true]")) e.preventDefault()
  })
  window.addEventListener("keydown", (e) => {
    if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) e.preventDefault()
  })
}

// Dev-only component gallery (see docs/design-system.md): `pnpm dev` then `/?ui-kit`, or a standalone
// kit build with `VITE_UI_KIT=1 pnpm vite build` (for screenshots). Tree-shaken from normal builds.
const showUiKit =
  import.meta.env.VITE_UI_KIT === "1" || (import.meta.env.DEV && new URLSearchParams(window.location.search).has("ui-kit"))
const UiKit = showUiKit ? lazy(() => import("./dev/UiKit")) : null

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary fallback={(caught) => <ErrorFallback {...caught} />}>
      {UiKit ? (
        <Suspense fallback={null}>
          <UiKit />
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </StrictMode>,
)
