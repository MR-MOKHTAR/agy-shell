import "@fontsource-variable/vazirmatn"
import "@fontsource-variable/geist"
import "@fontsource-variable/geist-mono"
import "./index.css"
import "./i18n"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import App from "./App"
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
