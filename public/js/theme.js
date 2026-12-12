// Applies the saved theme before the app renders, so there is no flash.
// ?theme=light|dark|contrast (set by a host such as Teams) wins over the
// saved choice; "auto" follows the system.
export const THEMES = ['auto', 'light', 'dark', 'contrast']
const KEY = 'lathe.theme'

const read = () => {
  let saved = 'auto'
  try {
    saved = localStorage.getItem(KEY) || 'auto'
  } catch (err) {
    saved = 'auto'
  }
  return THEMES.includes(saved) ? saved : 'auto'
}

export const currentTheme = () => {
  const forced = new URLSearchParams(location.search).get('theme')
  return THEMES.includes(forced) && forced !== 'auto' ? forced : read()
}

export const applyTheme = theme => {
  const root = document.documentElement
  if (theme === 'auto') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', theme)
}

export const saveTheme = theme => {
  try {
    localStorage.setItem(KEY, theme)
  } catch (err) {
    // Private mode: the choice lasts for this page only.
  }
  applyTheme(theme)
}

applyTheme(currentTheme())
if (new URLSearchParams(location.search).get('embed')) document.documentElement.setAttribute('data-embed', 'true')
