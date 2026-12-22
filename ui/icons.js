/**
 * One line-icon set for the app (24×24, 2px strokes in the current text colour, in the style of
 * the sidebar icons). Replaces emoji in buttons and headings. Never used in printed documents.
 * icon(name) returns decorative SVG markup (aria-hidden); pass { label } for a meaningful icon.
 */
(function (root) {
  "use strict";
  const P = (d) => `<path d="${d}"/>`;
  const C = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
  const R = (x, y, w, h, rx = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
  const SHAPES = {
    plus: P("M5 12h14M12 5v14"),
    x: P("M18 6 6 18M6 6l12 12"),
    check: P("M20 6 9 17l-5-5"),
    edit: P("M12 20h9") + P("M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"),
    copy: R(9, 9, 13, 13) + P("M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"),
    trash: P("M3 6h18") + P("M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6") + P("M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"),
    file: P("M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z") + P("M14 2v6h6") + P("M16 13H8M16 17H8"),
    download: P("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4") + P("m7 10 5 5 5-5") + P("M12 15V3"),
    upload: P("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4") + P("m17 8-5-5-5 5") + P("M12 3v12"),
    code: P("m16 18 6-6-6-6") + P("m8 6-6 6 6 6"),
    undo: P("M9 14 4 9l5-5") + P("M4 9h10.5a5.5 5.5 0 0 1 0 11H11"),
    mail: R(2, 4, 20, 16) + P("m22 7-10 6L2 7"),
    more: C(5, 12, 1) + C(12, 12, 1) + C(19, 12, 1),
    folder: P("M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"),
    refresh: P("M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8") + P("M3 3v5h5") + P("M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16") + P("M16 16h5v5"),
    save: P("M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z") + P("M17 21v-8H7v8M7 3v5h8"),
    palette: P("M12 22a10 10 0 1 1 10-10c0 2.2-1.8 3-4 3h-1.5a1.5 1.5 0 0 0-1.1 2.6A1.5 1.5 0 0 1 12 22Z") + C(7.5, 10.5, 1) + C(10.5, 7, 1) + C(15.5, 8, 1),
    image: R(3, 3, 18, 18) + C(9, 9, 2) + P("m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"),
    sparkles: P("m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z") + P("M19 3v4M17 5h4"),
    globe: C(12, 12, 10) + P("M2 12h20") + P("M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"),
    lock: R(3, 11, 18, 11) + P("M7 11V7a5 5 0 0 1 10 0v4"),
    chart: P("M3 3v18h18") + P("M18 17V9M13 17V5M8 17v-3"),
    calendar: R(3, 4, 18, 18) + P("M16 2v4M8 2v4M3 10h18"),
    clock: C(12, 12, 10) + P("M12 6v6l4 2"),
    zap: P("M13 2 3 14h9l-1 8 10-12h-9l1-8z"),
    cpu: R(4, 4, 16, 16) + R(9, 9, 6, 6, 1) + P("M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"),
    card: R(2, 5, 20, 14) + P("M2 10h20"),
    alert: P("M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z") + P("M12 9v4M12 17h.01"),
    star: P("m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"),
    printer: P("M6 9V2h12v7") + P("M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2") + R(6, 14, 12, 8, 1),
    landmark: P("M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7") + P("M12 2l8 5H4z"),
    monitor: R(2, 3, 20, 14) + P("M8 21h8M12 17v4"),
    info: C(12, 12, 10) + P("M12 16v-4M12 8h.01"),
    paperclip: P("m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"),
    package: P("m16.5 9.4-9-5.19") + P("M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z") + P("M3.27 6.96 12 12.01l8.73-5.05M12 22.08V12"),
    layout: R(3, 3, 18, 18) + P("M3 9h18M9 21V9"),
    cloud: P("M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"),
    eye: P("M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z") + C(12, 12, 3),
    ruler: P("M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z") + P("m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"),
    user: P("M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2") + C(12, 7, 4),
    users: P("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2") + C(9, 7, 4) + P("M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"),
    scale: P("m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z") + P("m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z") + P("M7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"),
    sliders: P("M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"),
    receipt: P("M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z") + P("M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"),
    building: R(4, 2, 16, 20) + P("M9 22v-4h6v4M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"),
    hash: P("M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"),
    wand: P("M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5"),
    euro: P("M4 10h12M4 14h9M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2"),
    search: C(11, 11, 8) + P("m21 21-4.3-4.3"),
    send: P("m22 2-7 20-4-9-9-4Z") + P("M22 2 11 13"),
    home: P("m3 11 9-8 9 8") + P("M5 10v11h14V10") + P("M9 21v-7h6v7"),
    sidebar: R(3, 4, 18, 16) + P("M9 4v16"),
    chevron: P("m6 9 6 6 6-6"),
    sortUp: P("M12 19V5M6 11l6-6 6 6"),
    sortDown: P("M12 5v14M6 13l6 6 6-6"),
    arrowRight: P("M5 12h14M13 6l6 6-6 6"),
    trend: P("m3 17 6-6 4 4 8-8") + P("M15 7h6v6"),
    tasks: P("M10 6h11M10 12h11M10 18h11M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"),
    settings: C(12, 12, 3) + P("M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"),
    enter: P("M20 5v8a2 2 0 0 1-2 2H5") + P("m9 11-4 4 4 4"),
    moon: P("M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"),
  };
  const escapeText = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function icon(name, opts) {
    const shape = Object.prototype.hasOwnProperty.call(SHAPES, name) ? SHAPES[name] : null;
    if (!shape) return "";
    const label = opts && opts.label ? String(opts.label) : "";
    const a11y = label ? `role="img" aria-label="${escapeText(label)}"` : 'aria-hidden="true" focusable="false"';
    return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${label ? `<title>${escapeText(label)}</title>` : ""}${shape}</svg>`;
  }

  const api = { icon, names: Object.keys(SHAPES) };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.RechlyIcons = api;
})(typeof window !== "undefined" ? window : globalThis);
