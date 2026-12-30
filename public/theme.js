// Apply the saved appearance before the first paint, including on deep links.
try {
  if (localStorage.getItem('ragre-theme') === 'dark') document.documentElement.dataset.theme = 'dark'
} catch {
  // Storage can be disabled in private or embedded browsing.
}
