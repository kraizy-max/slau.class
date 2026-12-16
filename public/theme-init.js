// Applies the saved light/dark theme before the page paints, so there is no flash.
(function () {
  try {
    var saved = localStorage.getItem('slau_theme');
    if (saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
    }
  } catch (e) {}
})();
