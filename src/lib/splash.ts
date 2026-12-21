/**
 * The loading screen is the logo drawing itself. It lives in index.html (so it appears the
 * moment the page does, before any script has loaded) and covers the page until the app is
 * ready. This fades it out, but never before the drawing has had time to finish.
 */
const MIN_VISIBLE_MS = 1900;

export function dismissSplash() {
  const splash = document.getElementById('splash');
  if (!splash || splash.classList.contains('splash-done')) return;
  // performance.now() counts from the start of the page load, so a slow start is not made slower.
  const wait = Math.max(0, MIN_VISIBLE_MS - performance.now());
  window.setTimeout(() => {
    splash.classList.add('splash-done');
    window.setTimeout(() => splash.remove(), 700);
  }, wait);
}
