// Apply the saved theme before first paint (no flash of the wrong theme).
// Separate file (not inline) so the Content-Security-Policy can stay script-src 'self'.
(function () {
  try {
    var t = localStorage.getItem("wt.theme") || "system";
    var dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
  } catch (e) {}
})();
