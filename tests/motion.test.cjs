/* Animations (ui/motion.css): never while printing, never for people who asked for less motion. */
"use strict";

const { it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "../ui", file), "utf8");
const GUARD = "@media screen and (prefers-reduced-motion: no-preference) {";

it("animations are declared only for the screen and only without a reduced-motion wish", () => {
  for (const file of ["motion.css", "experience.css"]) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    // Everything outside the guarded blocks: keyframes may be defined, but nothing may run them.
    let outside = "";
    let rest = css;
    for (;;) {
      const at = rest.indexOf(GUARD);
      if (at < 0) { outside += rest; break; }
      outside += rest.slice(0, at);
      let depth = 1;
      let i = at + GUARD.length;
      while (i < rest.length && depth > 0) { if (rest[i] === "{") depth += 1; else if (rest[i] === "}") depth -= 1; i += 1; }
      rest = rest.slice(i);
    }
    const running = outside.replace(/@media print \{[^}]*\{[^}]*\}\s*\}/g, "").match(/animation(-name)?\s*:[^;}]*/g) || [];
    assert.deepEqual(running, [], `${file}: animation outside the screen/no-preference block`);
    assert.doesNotMatch(css, /@media \(prefers-reduced-motion: no-preference\)/, `${file}: the motion block must be limited to the screen`);
  }
});

it("printing and PDF export switch every animation off (a moving preview sheet would unpin the page footers)", () => {
  assert.match(read("motion.css"), /@media print \{ \*, \*::before, \*::after \{ animation: none !important; transition: none !important; \} \}/);
});

it("the page loads the motion styles and scripts", () => {
  const html = read("index.html");
  for (const file of ["motion.css", "experience.css", "listTools.js", "insights.js", "motion.js", "palette.js", "sidebar.js"]) assert.ok(html.includes(file), file);
  assert.ok(html.indexOf("insights.js") < html.indexOf('src="app.js"'), "helpers load before app.js");
});
