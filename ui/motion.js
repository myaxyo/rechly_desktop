/**
 * Motion helpers for the renderer: the page-enter animation and counting figures.
 * The animations themselves are CSS (ui/motion.css). Nothing runs when the system asks for
 * reduced motion.
 */
(function (root) {
  "use strict";

  const reduced = () => !root || !root.matchMedia || root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let enterTimer = null;

  /**
   * Plays the page-enter animation once. Call it when another page opens, not when the same
   * page is drawn again (a filter, a search, a saved record), so lists never flicker.
   */
  function enter(container) {
    if (!container || !container.classList) return;
    container.scrollTop = 0;
    if (reduced()) return;
    container.classList.remove("view-enter");
    void container.offsetWidth; // restart the CSS animations
    container.classList.add("view-enter");
    clearTimeout(enterTimer);
    // Pages that load their data first (calendar, projects) still get the animation.
    enterTimer = setTimeout(() => container.classList.remove("view-enter"), 900);
  }

  /** easeOutCubic */
  const ease = (t) => 1 - Math.pow(1 - t, 3);

  /**
   * Counts every [data-count] figure inside `scope` from 0 to its value. The final text is in
   * the page from the start (screen readers and tests read it); the animation only replaces
   * it for a moment. `format` turns a number into the text to show.
   */
  function countUp(scope, format, duration) {
    if (!scope || reduced() || typeof root.requestAnimationFrame !== "function") return;
    const nodes = Array.from(scope.querySelectorAll("[data-count]")).map((el) => ({ el, value: Number(el.dataset.count), final: el.textContent }))
      .filter((n) => Number.isFinite(n.value) && n.value !== 0);
    if (!nodes.length) return;
    const total = duration || 600;
    const start = root.performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / total);
      for (const n of nodes) {
        if (!n.el.isConnected) continue;
        n.el.textContent = t >= 1 ? n.final : format(n.value * ease(t));
      }
      if (t < 1 && nodes.some((n) => n.el.isConnected)) root.requestAnimationFrame(step);
    };
    root.requestAnimationFrame(step);
  }

  const api = { enter, countUp, reduced };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.RechlyMotion = api;
})(typeof window !== "undefined" ? globalThis : null);
