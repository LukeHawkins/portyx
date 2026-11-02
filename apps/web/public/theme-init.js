// Apply the persisted theme before first paint so a light-mode reload never flashes
// the dark default. Dark needs no class (it is :root). A plain script, not inline,
// so the CSP `script-src 'self'` needs no hash.
try {
  if (localStorage.getItem("portyx.theme") === "light") {
    document.documentElement.classList.add("light");
  }
} catch (_) {}
