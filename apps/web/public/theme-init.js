// Applies the saved theme, language and brand colour before first paint (external file: CSP forbids inline scripts).
(function () {
  try {
    var mode = localStorage.getItem('theme') || 'light'
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    if (dark) document.documentElement.classList.add('dark')
    // Signed in: what this person last saw here. Signed out: the visitor's choice (store/language.ts).
    var lang = localStorage.getItem(localStorage.getItem('access_token') ? 'language' : 'language-visitor')
    if (lang) document.documentElement.lang = lang
    var css = localStorage.getItem('brand-css')
    if (css) { var s = document.createElement('style'); s.id = 'brand-vars'; s.textContent = css; document.head.appendChild(s) }
  } catch (e) { /* storage blocked: defaults apply */ }
})()
