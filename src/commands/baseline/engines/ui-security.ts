// @ts-nocheck -- ported JavaScript; the typed surface is the export list at the end of this file.
//
// Rules and source edits for the UI dependency baselines 1-9 (ported from verify-security-release.mjs).
//   1 legacy packages removed from core-ui      2 CVE bumps and overrides        3 ESLint 10, TypeScript 6, unused deps removed
//   4 Tailwind 4                                5 Vite 8                         6 core-ui peers moved (react-markdown 10, ...)
//   7 Redux Toolkit 2, react-redux 9            8 React 19                       9 react-router 8 (react-router-dom removed)
// "Release N" in this file means baseline N. Every release includes the earlier ones.
// Released rules are frozen: later changes go into a new baseline (docs/BASELINE_MUTATIONS.md), not in here.

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

// Where the reports go. Callers that only need the results pass a no-op.
let log = (...parts) => console.log(...parts);

// ---------------------------------------------------------------------------------------------- rules

// Release 1 removed these from core-ui; none should be installed after the upgrade.
const BANNED = [
  "mdbreact", "@material-ui/core", "mongoose", "moment", "moment-range", "jspdf", "xlsx", "cloudinary",
  "stripe", "nodemailer", "faker", "@faker-js/faker", "react-js-pagination", "react-star-ratings", "node-geocoder",
];

// Release 1 removed these from core-ui's dependencies/peers. Apps that imported them without declaring
// them got them through hoisting; after Release 1 those imports fail to build.
const REMOVED_FROM_CORE_UI = [
  "@faker-js/faker", "bcryptjs", "cloudinary", "copyfile", "html2canvas", "jspdf", "mdbreact", "moment",
  "moment-range", "mongoose", "nodemailer", "stripe", "uuid", "xlsx", "node-geocoder", "react-js-pagination",
  "react-star-ratings",
];

// Release 3 (outdated-packages phase 1b) removed these six unused dependencies from core-ui. The value is the
// range core-ui declared, which apply uses when an app imports one of them without declaring it.
const REMOVED_FROM_CORE_UI_R3 = {
  "mapbox-gl": "^2.15.0", shiki: "^3.13.0", "rehype-pretty-code": "^0.14.1", "@tanstack/react-table": "^8.21.3",
  "react-resizable": "^3.1.3", "react-grid-layout": "^2.2.2",
};
const removedFromCoreUi = (target) => [...REMOVED_FROM_CORE_UI, ...(target >= 3 ? Object.keys(REMOVED_FROM_CORE_UI_R3) : [])];

// Minimum fixed-in version per major line (null = the whole major is flagged). A major with no rule is
// reported for manual review. Sources: Kotak's mail and the step 0 table in sbom-remediation-release-2.md.
const MIN = {
  react: { 16: null, 17: null, 18: "18.0.0", 19: "19.0.0" },
  "react-dom": { 16: null, 17: null, 18: "18.0.0", 19: "19.0.0" },
  "react-router": { 5: null, 6: null, 7: "7.18.5" },
  "react-router-dom": { 5: null, 6: null, 7: "7.18.5" },
  "chart.js": { 2: null, 3: null, 4: "4.0.0" },
  "node-fetch": { 1: null, 2: "2.6.7", 3: "3.1.1" },
  tar: { 2: null, 4: null, 6: null, 7: "7.5.0" },
  handlebars: { 4: "4.7.10" },
  axios: { 0: null, 1: "1.20.0" },
  "follow-redirects": { 1: "1.16.2" },
  qs: { 6: "6.16.1" },
  dompurify: { 2: null, 3: "3.5.1" },
  echarts: { 5: null, 6: "6.1.0" },
  prismjs: { 1: "1.30.0" },
  vite: { 7: "7.3.7" },
  esbuild: { 0: "0.28.1" },
  terser: { 5: "5.51.3" },
  postcss: { 8: "8.5.23" },
  nanoid: { 3: "3.3.18" },
  "source-map-js": { 1: "1.2.2" },
  "postcss-selector-parser": { 6: "6.1.5" },
  immutable: { 5: "5.1.8" },
  "js-yaml": { 4: "4.3.2" },
  minimatch: { 3: "3.1.5", 7: null, 8: null, 9: null, 10: null, 11: "11.0.8" }, // 7-10: GHSA-c859-jr93-m5j4 fixed only in 11.0.8
  "brace-expansion": { 1: "1.1.21", 2: "2.1.7", 3: "3.0.9", 5: "5.0.12" },
  "cross-spawn": { 7: "7.1.1" },
  zod: { 4: "4.6.6" },
};

// Floors added by later releases, merged over MIN per major line (later releases win). Release 3: the phase 1 pins.
const MIN_BY_RELEASE = {
  3: {
    rollup: { 4: "4.71.0" }, tslib: { 2: "2.9.1" }, "mime-db": { 1: "1.54.0" }, "inline-style-parser": { 0: "0.2.9" },
    minimatch: { 11: "11.0.13" },
  },
  5: { vite: { 7: null, 8: "8.4.2" } }, // Phase 3b: Vite 8. Any Vite 7 copy fails, nested ones included; 8.x from the template pin up
};
// Release 6 (4a): majors core-ui brings. Used for the verify floors below and for the precheck warning about app-declared older majors.
const FOURA_MAJORS = {
  "react-markdown": 10, "html-react-parser": 6, "react-chartjs-2": 6, "react-diff-viewer-continued": 4,
  "react-datepicker": 9, "date-fns": 4, "react-dropzone": 20, gridstack: 14, "@xyflow/react": 13, "lucide-react": 1,
};
MIN_BY_RELEASE[6] = Object.fromEntries(Object.entries(FOURA_MAJORS).map(([n, m]) => [n, { [m]: `${m}.0.0` }])); // older majors have no rule: verify reports them as info
// Release 7 (4b): Redux Toolkit 2 and what it brings. react-redux and @reduxjs/toolkit are core-ui peers the app declares; the rest is hoisted.
const FOURB_MAJORS = { "@reduxjs/toolkit": 2, "react-redux": 9, redux: 5, reselect: 5, immer: 11 };
MIN_BY_RELEASE[7] = { "@reduxjs/toolkit": { 2: "2.16.0" }, "react-redux": { 9: "9.3.1" }, redux: { 5: "5.0.1" }, reselect: { 5: "5.1.0" }, immer: { 11: "11.0.0" } };
// Release 8 (4c): React 19. An older major has no rule here: verify reports it as info, and check 6 requires the template's React ranges.
MIN_BY_RELEASE[8] = { react: { 19: "19.2.7" }, "react-dom": { 19: "19.2.7" }, "@types/react": { 19: "19.2.0" }, "@types/react-dom": { 19: "19.2.0" } };
// Release 9 (4d): react-router 8. react-router-dom no longer exists as a current package (7.18.7 is its last), so any copy of it
// (and any react-router 7 copy it brings) is a second router next to core-ui's.
MIN_BY_RELEASE[9] = { "react-router": { 5: null, 6: null, 7: null, 8: "8.0.0" }, "react-router-dom": { 5: null, 6: null, 7: null } };
// The release that moved a package to its new major, for packages core-ui brings (B reports an older copy as fixed by that core-ui release).
const coreUiMajorRelease = (name, target) => (target >= 7 && name in FOURB_MAJORS ? [7, FOURB_MAJORS[name]] : target >= 6 && name in FOURA_MAJORS ? [6, FOURA_MAJORS[name]] : null);
let RULES = MIN; // the rules for the selected --target, set in main
const rulesFor = (target) => {
  const out = Object.fromEntries(Object.entries(MIN).map(([k, v]) => [k, { ...v }]));
  for (const [rel, extra] of Object.entries(MIN_BY_RELEASE)) {
    if (Number(rel) > target) continue;
    for (const [name, lines] of Object.entries(extra)) out[name] = { ...(out[name] ?? {}), ...lines };
  }
  return out;
};

// Which core-ui release removes a flagged copy that core-ui itself brings in.
const R1_FIXED_NAMES = new Set([...BANNED, "node-fetch", "tar", "handlebars"]);
const R1_FIXED_MAJORS = { react: 18, "react-dom": 18, "react-router": 7, "react-router-dom": 7, "chart.js": 4, dompurify: 3 };
const fixedByCoreUiRelease = (name, version) =>
  R1_FIXED_NAMES.has(name) || (name in R1_FIXED_MAJORS && majorOf(version) < R1_FIXED_MAJORS[name]) ? 1 : 2;

// ui-template (solidctl templates/ui-template/package.json) changes per release: app-level versions to match.
// A target merges every release up to it, later releases winning.
const TEMPLATE_DEPS = {
  2: {
    axios: "^1.22.0", "react-router-dom": "^7.18.7", sass: "^1.109.0",
    vite: "^7.3.8", "@vitejs/plugin-react": "^5.2.0", postcss: "^8.5.34", autoprefixer: "^10.7.1",
    eslint: "^9.39.5", "@eslint/js": "^9.39.5", "typescript-eslint": "^8.75.0",
    "eslint-plugin-react-hooks": "^7.1.1", "eslint-plugin-react-refresh": "^0.4.26", tailwindcss: "^3.4.19", globals: "^16.5.0",
  },
  3: {
    "@types/react": "^18.3.18", "@types/react-dom": "^18.3.5", "echarts-for-react": "^3.1.0",
    eslint: "^10.17.0", "@eslint/js": "^10.0.1", globals: "^17.15.0", "eslint-plugin-react-refresh": "^0.5.8", typescript: "~6.0.3",
  },
  4: { tailwindcss: "^4.3.5" }, // Phase 3a: Tailwind 4
  5: { vite: "^8.4.2", "@vitejs/plugin-react": "^6.3.1" }, // Phase 3b: Vite 8
  7: { "@reduxjs/toolkit": "^2.16.0", "react-redux": "^9.3.1" }, // Phase 4b: RTK 2 + react-redux 9 (6 changes core-ui only)
  8: { react: "^19.2.7", "react-dom": "^19.2.7", "@types/react": "^19.2.0", "@types/react-dom": "^19.2.0" }, // Phase 4c: React 19
  9: { "react-router": "^8.5.4" }, // Phase 4d: react-router 8 (replaces react-router-dom, removed below)
};
// Deps a release adds to an app that declares `when` (the app uses Tailwind, so it needs the PostCSS plugin).
const TEMPLATE_ADD_BY_RELEASE = {
  4: { "@tailwindcss/postcss": { range: "^4.3.5", when: "tailwindcss" } },
  9: { "react-router": { range: "^8.5.4", when: "react-router-dom" } }, // the app declared the old package: it gets the new one
};
// Override values are strings, or objects whose keys are compared one by one.
const TEMPLATE_OVERRIDES = {
  2: { dompurify: "^3.5.1" },
  3: {
    "@typescript-eslint/typescript-estree": { minimatch: "^11.0.13", "brace-expansion": "5.1.4" },
    tslib: "^2.9.1", "mime-db": "^1.54.0", "inline-style-parser": "^0.2.9",
  },
};
// Deps and override keys a release deletes from the app's package.json.
const TEMPLATE_REMOVE_BY_RELEASE = {
  3: { deps: [], overrides: ["eslint"] }, // eslint 10 no longer needs the eslint -> minimatch 3.1.5 override
  4: { deps: ["autoprefixer"], overrides: [] }, // Tailwind 4 (lightningcss) prefixes by itself
  9: { deps: ["react-router-dom"], overrides: [] }, // react-router 8 removed the package; imports move to react-router
};
const templateAddsFor = (target) => mergeReleases(TEMPLATE_ADD_BY_RELEASE, target);
const mergeReleases = (byRelease, target) =>
  Object.entries(byRelease).filter(([rel]) => Number(rel) <= Math.max(target, 2)).sort(([a], [b]) => a - b)
    .reduce((acc, [, m]) => Object.assign(acc, m), {});
const templateDepsFor = (target) => mergeReleases(TEMPLATE_DEPS, target);
const templateOverridesFor = (target) => mergeReleases(TEMPLATE_OVERRIDES, target);
const templateRemovalsFor = (target) => {
  const out = { deps: [], overrides: [] };
  for (const [rel, r] of Object.entries(TEMPLATE_REMOVE_BY_RELEASE)) {
    if (Number(rel) > target) continue;
    out.deps.push(...r.deps);
    out.overrides.push(...r.overrides);
  }
  return out;
};
// The release (3 or later, up to target) whose string-valued template override fixes this package, or null.
// Release 2's dompurify override is left out so target 2 output stays as it was (core-ui Release 2 fixes it too).
const overrideReleaseFor = (name, target) => {
  let found = null;
  for (const [rel, o] of Object.entries(TEMPLATE_OVERRIDES)) {
    if (Number(rel) >= 3 && Number(rel) <= target && typeof o[name] === "string") found = Number(rel);
  }
  return found;
};
const NEW_SYNC_THEMES =
  "node -e \"const fs=require('node:fs');const s='node_modules/@solidxai/core-ui/dist/resources/themes';if(fs.existsSync(s)){fs.cpSync(s,'public/themes',{recursive:true})}else{console.warn('[sync-themes] '+s+' not found; skipping')}\"";

// Release 2 changed core-ui's peer ranges. An app that pins an older version gets an ERESOLVE error on install.
const R2_PEERS = { "react-syntax-highlighter": "16.1.2", "react-chartjs-2": "5.3.0" };
// Release 6 (4a) moved these core-ui peers to a new major (core-ui package.json peerDependencies). An app that declares an older
// range gets ERESOLVE on install, so apply sets core-ui's range (precheck lists it in C; not a blocker, apply handles it).
const R6_PEERS = { "react-markdown": "10.1.0", "react-chartjs-2": "6.0.0", "react-datepicker": "9.1.0", "react-dropzone": "20.2.3", "date-fns-tz": "3.2.0" };
// Release 7 (4b) moved these core-ui peers to RTK 2 / react-redux 9; same handling as R6_PEERS.
// redux is react-redux 9's optional peer (^5): an app-declared redux 4 gets ERESOLVE too.
const R7_PEERS = { "@reduxjs/toolkit": "2.16.0", "react-redux": "9.3.1", redux: "5.0.1" };
const peersFor = (target) => (target >= 7 ? { ...R2_PEERS, ...R6_PEERS, ...R7_PEERS } : target >= 6 ? { ...R2_PEERS, ...R6_PEERS } : R2_PEERS);
const isMovedPeer = (name, target) => (target >= 6 && name in R6_PEERS) || (target >= 7 && name in R7_PEERS);
// Release 2 moved these core-ui dependencies to a new major. Code in the app that imports them without
// declaring them gets the new major's API through hoisting.
const R2_MAJOR_BUMPS = { echarts: "6", "react-syntax-highlighter": "16" };

// Screens to retest (sections D1/D2 of verify-security-releases.md), keyed by what the app uses.
const RETEST = [
  { release: 1, when: "always", text: "D1.1/D1.2 relation-field fixed filters and CustomHtml widgets (handlebars 4.7.10)" },
  { release: 1, imports: ["calculateDaysOfStay"], text: "D1.3 app calls calculateDaysOfStay (moment -> dayjs, same results)" },
  { release: 2, when: "always", text: "D2.1-D2.4 login/token refresh, API errors, list filters (qs), routing (react-router)" },
  { release: 2, when: "always", text: "D2.5-D2.8 rich text, chatter and password helper text (dompurify sanitizing)" },
  { release: 2, when: "always", text: "D2.9-D2.12 markdown code blocks, dashboards/heatmap (echarts 6), MQ chart" },
  { release: 2, imports: ["echarts", "echarts-for-react"], text: "app imports echarts directly: retest its own charts on echarts 6" },
  { release: 2, imports: ["react-syntax-highlighter"], text: "app imports react-syntax-highlighter: check style import paths on v16" },
  { release: 2, imports: ["dompurify"], text: "app uses dompurify directly: check its sanitized output on 3.5" },
  { release: 2, imports: ["chart.js", "react-chartjs-2"], text: "app renders its own chart.js charts: retest on chart.js 4.6" },
  { release: 3, when: "always", text: "R3 smoke test (30 min) and npm run lint" },
  { release: 4, when: "always", text: "R4 (Tailwind 4): every screen in light and dark theme at 576/768/992/1200 px, hover on a touch emulation of one list and one form, and the app's own custom CSS" },
  { release: 5, when: "always", text: "R5 (Vite 8): dev server with HMR and the proxy, import.meta.env values, npm run build then npm run preview with lazy routes, theme sync" },
  { release: 6, when: "always", text: "R6 (4a-1): AI chat markdown, chatter, HTML widget, MQ chart, audit log diff" },
  { release: 6, when: "always", text: "R6 (4a-2): every date field and date filter (locale, format, CSS), file uploads (accept types)" },
  { release: 6, when: "always", text: "R6 (4a-3): dashboard edit mode (gridstack), workflow designer (@xyflow/react), icons across the app" },
  { release: 7, when: "always", text: "R7 (4b): create a record then see it in the list (cache refresh), switch module and entity, log out and in as another user (no stale data), the agent embed page, and the browser console stays free of Redux warnings" },
  { release: 7, imports: ["@reduxjs/toolkit", "react-redux"], text: "app imports Redux Toolkit or react-redux directly: retest its own slices, selectors, thunks and store setup on RTK 2" },
  { release: 8, when: "always", text: "R8 (4c): the browser console stays free of React warnings (keys, refs, act, hydration, deprecated APIs) on every screen; forms (formik), kanban drag and drop, Radix dialogs, menus, popovers and tooltips, Monaco and code editors, quill rich text, date pickers, charts, toasts, light and dark theme; then the full regression" },
  { release: 8, imports: ["react-dom"], text: "app imports react-dom directly (portals, createRoot, flushSync): retest those screens on React 19" },
  { release: 9, when: "always", text: "R9 (4d): every route and a deep link opened in a new tab (a record form, a list with filters in the URL), back and forward, URL search params on lists and kanban, login redirect and return to the page asked for, logout, a 404 URL, menu navigation, form save then navigate, the agent embed page, and the browser console stays free of router warnings; then the full regression" },
  { release: 9, imports: ["react-router", "react-router-dom"], text: "app uses the router directly (routes, navigate, params, search params, Link): retest those screens on react-router 8" },
  ...Object.keys(REMOVED_FROM_CORE_UI_R3).map((lib) => ({ release: 3, imports: [lib], text: `app imports ${lib} (now declared by the app, no longer from core-ui): retest the screens that use it` })),
];

// ---------------------------------------------------------------------------------------------- helpers

const VER = /(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[0-9A-Za-z.-]+)?/;
const parse = (v) => {
  const m = String(v).match(VER);
  return m ? [Number(m[1]), Number(m[2]) || 0, Number(m[3]) || 0] : [0, 0, 0];
};
const gte = (a, b) => {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return true;
};
const majorOf = (v) => parse(v)[0];

// Can a declared range resolve to a version >= min? null = cannot tell (file:, git, tags ...).
function rangeReaches(range, min) {
  if (range == null) return null;
  const r = String(range).trim();
  if (r === "" || r === "*" || r === "x" || r === "latest") return true;
  if (/^(file:|link:|git|github:|https?:|workspace:|npm:)/.test(r)) return null;
  if (r.includes("||")) return r.split("||").some((part) => rangeReaches(part, min));
  if (/>/.test(r) && !/</.test(r)) return true;
  if (!VER.test(r)) return null;
  const [a, b] = parse(r);
  const [ma, mb] = parse(min);
  if (r.startsWith("^")) return a > 0 ? ma === a || gte(r, min) : (ma === 0 && mb === b) || gte(r, min);
  if (r.startsWith("~")) return (ma === a && mb === b) || gte(r, min);
  if (/x|\*/.test(r)) return ma === a || gte(r, min);
  return gte(r, min); // exact pin
}

// Does `version` satisfy the semver `range`? Handles ||, ^, ~, x-ranges, comparators and hyphen ranges; prerelease tags are ignored.
function satisfiesRange(version, range) {
  const v = parse(version);
  const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };
  const partial = (t) => {
    const m = String(t).match(/^v?(\d+|x|\*)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?/i);
    if (!m) return null;
    const n = [m[1], m[2], m[3]].map((x) => (x == null || /[x*]/i.test(x) ? null : Number(x)));
    return n;
  };
  const test = (token) => {
    const op = token.match(/^(>=|<=|>|<|=|\^|~)?(.*)$/);
    const n = partial(op[2]);
    if (!n || n[0] == null) return true;
    const lo = [n[0], n[1] ?? 0, n[2] ?? 0];
    const bump = n[1] == null ? [n[0] + 1, 0, 0] : n[2] == null ? [n[0], n[1] + 1, 0] : null;
    switch (op[1]) {
      case ">=": return cmp(v, lo) >= 0;
      case ">": return bump ? cmp(v, bump) >= 0 : cmp(v, lo) > 0;
      case "<": return cmp(v, lo) < 0;
      case "<=": return bump ? cmp(v, bump) < 0 : cmp(v, lo) <= 0;
      case "^": {
        const hi = n[0] > 0 ? [n[0] + 1, 0, 0] : n[1] == null ? [1, 0, 0] : n[1] > 0 || n[2] == null ? [0, n[1] + 1, 0] : [0, 0, n[2] + 1];
        return cmp(v, lo) >= 0 && cmp(v, hi) < 0;
      }
      case "~": return cmp(v, lo) >= 0 && cmp(v, n[1] == null ? [n[0] + 1, 0, 0] : [n[0], n[1] + 1, 0]) < 0;
      default: return cmp(v, lo) >= 0 && (bump ? cmp(v, bump) < 0 : cmp(v, lo) === 0);
    }
  };
  return String(range).split("||").some((part) => {
    const norm = part.trim().replace(/(\d\S*)\s+-\s+(\d\S*)/, ">=$1 <=$2").replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1");
    return norm.split(/\s+/).filter(Boolean).every(test);
  });
}

function findFlagged(name, version) {
  const lines = RULES[name];
  if (!lines) return null;
  const major = majorOf(version);
  if (!(major in lines)) return { review: true };
  const min = lines[major];
  return min === null ? { why: `major ${major} is flagged` } : !gte(version, min) ? { why: `< ${min}` } : null;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function sourceFiles(appDir) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "dist", "build", "public", "local_packages"].includes(e.name) || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(m?[jt]sx?|cjs)$/.test(e.name)) out.push(p);
    }
  };
  if (fs.existsSync(path.join(appDir, "src"))) walk(path.join(appDir, "src"));
  return out;
}

const importRe = (pkg) =>
  new RegExp(`(from\\s+|require\\(\\s*|import\\(\\s*|import\\s+)["']${pkg.replace(/[/.]/g, "\\$&")}(/[^"']*)?["']`);

// package name -> [files] for imports of the given packages.
function findImports(files, appDir, pkgs) {
  const hits = new Map();
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const pkg of pkgs) {
      if (importRe(pkg).test(text)) {
        if (!hits.has(pkg)) hits.set(pkg, []);
        hits.get(pkg).push(path.relative(appDir, file));
      }
    }
  }
  return hits;
}

const sample = (files) => files.slice(0, 3).join(", ") + (files.length > 3 ? ` (+${files.length - 3} more)` : "");

// Flatten `npm ls --all --json --package-lock-only`: every occurrence with the top-level dependency it hangs off.
const occurrenceCache = new Map();
function dependencyOccurrences(appDir) {
  const key = `${appDir}:${fs.statSync(path.join(appDir, "package-lock.json")).mtimeMs}`;
  if (!occurrenceCache.has(key)) occurrenceCache.set(key, readDependencyOccurrences(appDir));
  return occurrenceCache.get(key);
}
function readDependencyOccurrences(appDir) {
  let json;
  try {
    json = execSync("npm ls --all --json --package-lock-only", { cwd: appDir, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 }).toString();
  } catch (e) {
    json = e.stdout?.toString(); // npm ls exits 1 on peer problems but still prints the tree
  }
  if (!json) return null;
  const tree = JSON.parse(json);
  const occ = [];
  const walk = (deps, top, trail) => {
    for (const [name, node] of Object.entries(deps ?? {})) {
      if (!node?.version || trail.has(`${name}@${node.version}`)) continue;
      occ.push({ name, version: node.version, top: top ?? name });
      const next = new Set(trail).add(`${name}@${node.version}`);
      walk(node.dependencies, top ?? name, next);
    }
  };
  walk(tree.dependencies, null, new Set());
  return occ;
}

// ---------------------------------------------------------------------------------------------- template changes

// Lowest version a declared range allows, or null for file:, git, tags and the like.
function floorOf(range) {
  const r = String(range ?? "").trim();
  if (!r || /^(file:|link:|git|github:|https?:|workspace:|npm:)/.test(r) || !VER.test(r)) return null;
  const [a, b, c] = parse(r);
  return `${a}.${b}.${c}`;
}

// The ui-template changes (Release 2, plus Release 3 from target 3) an app's package.json is missing. Each entry:
//   required: true when the installed tree cannot be fixed without it (a range that cannot reach the fix,
//             a missing override, a copyfiles sync-themes); false when a fresh install already reaches the
//             fix but the range's floor is below the template's (an old lockfile would keep the old version).
//   apply(pkg): makes the change on the parsed package.json.
function templateChanges(pkg, target = 2, appDir = null) {
  const changes = [];
  const sectionOf = (dep) => ["dependencies", "devDependencies"].find((s) => pkg[s]?.[dep] != null);
  const setRange = (dep, range, required, why) => {
    const section = sectionOf(dep);
    const cur = pkg[section][dep];
    changes.push({ required, text: `${section}."${dep}": "${cur}" -> "${range}"${why ? ` (${why})` : ""}`, apply: (p) => { p[section][dep] = range; } });
  };

  const targetRelease = target; // the loop below shadows `target` with a version
  const removals = templateRemovalsFor(target);
  for (const [dep, range] of Object.entries(templateDepsFor(target))) {
    const section = sectionOf(dep);
    if (!section) continue; // not declared by the app: core-ui or the toolchain brings it
    if (removals.deps.includes(dep)) continue; // a later release deletes it: do not bump it first
    const cur = pkg[section][dep];
    const floor = floorOf(cur);
    const target = floorOf(range);
    if (floor && !gte(floor, target)) {
      setRange(dep, range, rangeReaches(cur, target) === false);
      if (isMovedPeer(dep, targetRelease)) changes[changes.length - 1].r6peer = true;
    }
  }
  for (const [peer, min] of Object.entries(peersFor(target))) {
    const section = sectionOf(peer);
    const done = changes.find((c) => c.text.startsWith(`${section}."${peer}":`)); // the template loop already moved it
    if (done) { done.required = true; done.r6peer = isMovedPeer(peer, target); continue; }
    if (section && rangeReaches(pkg[section][peer], min) === false) {
      setRange(peer, `^${min}`, true, "core-ui's peer range; npm install fails with ERESOLVE otherwise");
      if (isMovedPeer(peer, target)) changes[changes.length - 1].r6peer = true; // precheck C lists these whatever the section
    }
  }
  for (const [dep, major] of Object.entries(R2_MAJOR_BUMPS)) {
    const section = sectionOf(dep);
    const fixed = MIN[dep]?.[major] ?? `${major}.0.0`;
    if (section && !(dep in R2_PEERS) && rangeReaches(pkg[section][dep], fixed) === false) setRange(dep, `^${fixed}`, true, `the app's own copy stays flagged otherwise; retest its use of ${dep}`);
  }
  for (const [dep, range] of Object.entries(templateOverridesFor(target))) {
    const cur = pkg.overrides?.[dep];
    if (typeof range === "object") {
      // Object-valued override: compare key by key; keys the template does not set are left alone.
      for (const [key, want] of Object.entries(range)) {
        const have = cur && typeof cur === "object" ? cur[key] : undefined;
        const reaches = have == null ? false : rangeReaches(have, floorOf(want));
        if (reaches === false || (have != null && floorOf(have) && !gte(floorOf(have), floorOf(want)))) {
          changes.push({
            required: true,
            text: `overrides."${dep}"."${key}": ${have == null ? "missing" : `"${have}"`} -> "${want}" (forces nested copies up to the fixed version)`,
            apply: (p) => {
              const o = p.overrides?.[dep];
              p.overrides = { ...(p.overrides ?? {}), [dep]: { ...(o && typeof o === "object" ? o : {}), [key]: want } };
            },
          });
        }
      }
      continue;
    }
    if (cur == null || /^\d/.test(String(cur)) || rangeReaches(cur, floorOf(range)) === false) {
      changes.push({
        required: true,
        text: `overrides."${dep}": ${cur == null ? "missing" : `"${cur}"`} -> "${range}" (forces nested copies up to the fixed version)`,
        apply: (p) => { p.overrides = { ...(p.overrides ?? {}), [dep]: range }; },
      });
    }
  }
  for (const [dep, { range, when }] of Object.entries(templateAddsFor(target))) {
    const hostSection = sectionOf(when);
    if (!hostSection || sectionOf(dep)) continue; // the app does not use `when`, or already declares it
    changes.push({
      required: true,
      text: `${hostSection}."${dep}": missing -> "${range}" (the app declares ${when}, which needs it)`,
      apply: (p) => {
        const sorted = Object.keys(p[hostSection]).every((k, i, a) => !i || a[i - 1] <= k);
        const next = { ...p[hostSection], [dep]: range };
        p[hostSection] = sorted ? Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1))) : next;
      },
    });
  }
  for (const dep of removals.deps) {
    const section = sectionOf(dep);
    if (section) changes.push({ required: true, text: `${section}."${dep}" removed by the template`, apply: (p) => { delete p[section][dep]; } });
  }
  for (const key of removals.overrides) {
    if (pkg.overrides?.[key] != null) {
      changes.push({ required: true, text: `overrides."${key}" removed by the template (no longer needed)`, apply: (p) => { delete p.overrides[key]; } });
    }
  }
  if (target >= 3 && appDir) {
    // An app that imports a library core-ui dropped without declaring it: declare it at the range core-ui had.
    const declaredNow = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }));
    const names = Object.keys(REMOVED_FROM_CORE_UI_R3).filter((n) => !declaredNow.has(n));
    for (const [lib] of findImports(sourceFiles(appDir), appDir, names)) {
      const range = REMOVED_FROM_CORE_UI_R3[lib];
      changes.push({ required: true, text: `dependencies."${lib}": missing -> "${range}" (imported by the app; core-ui no longer provides it)`, apply: (p) => { p.dependencies = { ...(p.dependencies ?? {}), [lib]: range }; } });
    }
  }
  if (/copyfiles/.test(pkg.scripts?.["sync-themes"] ?? "")) {
    changes.push({
      required: true,
      text: `scripts."sync-themes" uses copyfiles (brings in flagged glob 7) -> the template's node script; copyfiles removed`,
      apply: (p) => {
        p.scripts["sync-themes"] = NEW_SYNC_THEMES;
        for (const s of ["dependencies", "devDependencies"]) if (p[s]) delete p[s].copyfiles;
      },
    });
  }
  return changes;
}

// apply: write the Release 2 template changes into the app's package.json. Changes nothing else.
// ---------------------------------------------------------------------------------------------- Tailwind 4 (Release 4)

// What the app's CSS entry and PostCSS config must look like after the upgrade (apply writes them when it safely can).
const R4_POSTCSS_CONFIG = `export default {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};`;
const R4_CSS_BLOCK = `@layer theme, base, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css";
@theme inline {
  --color-background: var(--background, var(--surface-0));
  --color-border: var(--border, var(--surface-border));
  --color-card: var(--card, var(--surface-card, var(--surface-0)));
  --color-foreground: var(--foreground, var(--text-color));
  --color-muted: var(--muted, var(--surface-500));
  --color-muted-foreground: var(--muted-foreground, var(--text-color-secondary));
  --color-primary: var(--primary-color, var(--primary));
  --breakpoint-sm: 576px;
  --breakpoint-md: 768px;
  --breakpoint-lg: 992px;
  --breakpoint-xl: 1200px;
}`;
const R4_BROWSERS = { chrome: 111, chromium: 111, and_chr: 111, safari: 16.4, ios_saf: 16.4, firefox: 128, ff: 128, and_ff: 128 };

function appCssFiles(appDir) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(css|scss|sass|less)$/.test(e.name)) out.push(p);
    }
  };
  if (fs.existsSync(path.join(appDir, "src"))) walk(path.join(appDir, "src"));
  return out;
}
const stripJsComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

// Top-level keys of the config object literal in tailwind.config.*, with the nested keys of theme and theme.extend.
// Read as text (the app's config is not executed). -> { top, theme, extend, pluginsUsed } or null when unreadable.
function tailwindConfigShape(text) {
  const t = stripJsComments(text).replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""');
  const start = t.search(/(?:export\s+default|module\.exports\s*=)[^{]*\{/);
  if (start < 0) return null;
  let i = t.indexOf("{", start), depth = 0;
  const path_ = []; // key stack
  const top = [], theme = [], extend = [];
  let pluginsUsed = false;
  let key = null, buf = "";
  for (; i < t.length; i++) {
    const c = t[i];
    if (c === "{" || c === "[" || c === "(") {
      depth++;
      if (depth > 1) path_[depth - 2] = key;
      buf = "";
    } else if (c === "}" || c === "]" || c === ")") {
      if (c === "]" && depth === 2 && path_[0] === "plugins" && /\S/.test(buf)) pluginsUsed = true;
      depth--;
      if (depth === 0) break;
      buf = "";
    } else if (c === ":" && /^\s*[\w$"-]+\s*$/.test(buf)) {
      key = buf.trim().replace(/"/g, "");
      if (depth === 1) top.push(key);
      else if (depth === 2 && path_[0] === "theme") theme.push(key);
      else if (depth === 3 && path_[0] === "theme" && path_[1] === "extend") extend.push(key);
      buf = "";
    } else if (c === ",") {
      if (depth === 2 && path_[0] === "plugins" && /\S/.test(buf)) pluginsUsed = true;
      buf = "";
    } else buf += c;
  }
  return { top, theme, extend, pluginsUsed: pluginsUsed || /\bplugins\s*:\s*\[\s*[^\]\s]/.test(t) };
}

// Release 5: vite.config.* options Vite 8 renamed or no longer honours. Read-only; apply never edits the config.
// Comments and string literals of a source text. Strings are matched first so "image/*" does not start a block comment.
const CODE_TOKENS = /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*$/gm;
const stripComments = (text) => text.replace(CODE_TOKENS, (m, str) => str ?? "");
// Same length as the text (so positions still match it), with comments and strings blanked: for finding code positions to edit.
const maskCommentsAndStrings = (text) => text.replace(CODE_TOKENS, (m) => m.replace(/[^\n]/g, " "));
// Release 7: patterns in app source that break on Redux Toolkit 2 / Redux 5 (static scan, so a match is a place to look, not proof).
function rtk2Findings(files, appDir) {
  // createReducer(initial, <second argument>): true when the second top-level argument is an object literal (the removed notation).
  const createReducerObject = (t) => {
    for (const m of t.matchAll(/createReducer\s*(?:<[^>]*>)?\s*\(/g)) {
      let depth = 0, commas = 0, k = m.index + m[0].length;
      for (; k < t.length; k++) {
        const c = t[k];
        if ("({[".includes(c)) depth++;
        else if (")}]".includes(c)) { if (depth === 0) break; depth--; }
        else if (c === "," && depth === 0) { commas++; break; }
      }
      if (commas && /^\s*\{/.test(t.slice(k + 1))) return true;
    }
    return false;
  };
  const rules = [
    { re: /@reduxjs\/toolkit\/dist\//, kind: "blockers", text: 'imports "@reduxjs/toolkit/dist/...": RTK 2 has an exports map and no dist paths; import from "@reduxjs/toolkit" or "@reduxjs/toolkit/query" instead' },
    { test: (t) => /extraReducers\s*:\s*\{/.test(t) || createReducerObject(t), kind: "blockers", text: "uses the object notation of extraReducers or createReducer, which RTK 2 removed (it throws at startup): rewrite it with the builder callback" },
    { test: (t) => /\bconfigureStore\b/.test(t) && /\bmiddleware\s*:\s*\[/.test(t), kind: "blockers", text: "passes a middleware array to configureStore, which RTK 2 only accepts as a callback: middleware: (getDefault) => getDefault().concat(...)" },
    { test: (t) => /\bconfigureStore\b/.test(t) && /\benhancers\s*:\s*\[/.test(t), kind: "blockers", text: "passes an enhancers array to configureStore, which RTK 2 only accepts as a callback: enhancers: (getDefault) => getDefault().concat(...)" },
    { re: /import\s*\{[^}]*\bgetDefaultMiddleware\b[^}]*\}\s*from\s*["']@reduxjs\/toolkit["']/, kind: "blockers", text: "imports getDefaultMiddleware, which RTK 2 no longer exports: use the callback argument of configureStore's middleware option" },
    { re: /import\s+[\w$]+\s*(?:,\s*\{[^}]*\})?\s*from\s*["']redux-thunk["']/, kind: "blockers", text: 'default-imports "redux-thunk", which has only named exports since version 3: import { thunk } from "redux-thunk"' },
    { re: /\bAnyAction\b/, kind: "warns", text: "uses AnyAction, which Redux 5 deprecates: use UnknownAction" },
    { re: /\bcreateStore\s*\(/, kind: "warns", text: "calls createStore, which Redux 5 deprecates: use configureStore" },
  ];
  const out = { blockers: [], warns: [] };
  // Comments are dropped first, so commented-out code does not count.
  const texts = files.map((f) => [f, stripComments(fs.readFileSync(f, "utf8"))]);
  for (const r of rules) {
    const hits = texts.filter(([, t]) => (r.re ? r.re.test(t) : r.test(t))).map(([f]) => path.relative(appDir, f));
    if (hits.length) out[r.kind].push(`${r.kind === "blockers" ? "" : "WARN "}App code ${r.text}. Seen in ${sample(hits)}`);
  }
  return out;
}

// Release 8: patterns in app source that break on React 19 (static scan, so a match is a place to look, not proof).
function react19Findings(files, appDir) {
  const ts = (f) => /\.tsx?$/.test(f);
  const rules = [
    { re: /\bReactDOM\s*\.\s*(?:render|hydrate|unmountComponentAtNode|findDOMNode)\s*\(|\bReactDom\s*\.\s*(?:render|hydrate|unmountComponentAtNode|findDOMNode)\s*\(|import\s*\{[^}]*\b(?:render|hydrate|unmountComponentAtNode|findDOMNode)\b[^}]*\}\s*from\s*["']react-dom["']/, kind: "blockers",
      text: "uses ReactDOM.render, hydrate, unmountComponentAtNode or findDOMNode, which React 19 removed: use createRoot / hydrateRoot from react-dom/client, root.unmount(), or a ref" },
    { re: /["']react-dom\/test-utils["']/, kind: "blockers", text: 'imports "react-dom/test-utils", which React 19 removed: import { act } from "react" (or use @testing-library/react)' },
    { re: /\bcreateFactory\s*\(/, kind: "blockers", text: "calls createFactory, which React 19 removed: use JSX" },
    { re: /\b(?:contextTypes|childContextTypes|getChildContext)\b/, kind: "blockers", text: "uses legacy context (contextTypes, childContextTypes, getChildContext), which React 19 removed: use createContext" },
    { test: (t, f) => /\.[jt]sx$/.test(f) && /<[A-Za-z][\w.]*\s[^<>]*?(?<![\w-])ref\s*=\s*["']/.test(t), kind: "blockers", text: 'uses a string ref (ref="name"), which React 19 removed: use useRef or a ref callback' },
    { test: (t, f) => ts(f) && react19TypeEdit(t) !== t, kind: "fixable", text: "has types @types/react 19 rejects: useRef() with no argument (needs useRef<T>(undefined)) or RefObject<T> annotations that a useRef<T>(null) cannot satisfy (React 19 returns RefObject<T | null>)" },
    { test: (t, f) => ts(f) && /(?<![\w.])JSX\.[A-Z]\w*/.test(t) && !/import[^;]*\bJSX\b[^;]*from\s*["']react(?:\/jsx-runtime)?["']/.test(t), kind: "blockers", text: 'uses the global JSX namespace, which @types/react 19 removed (TypeScript "Cannot find namespace JSX"): use React.JSX.Element or import type { JSX } from "react"' },
    { re: /\.(?:defaultProps|propTypes)\s*=/, kind: "warns", text: "assigns defaultProps or propTypes: React 19 ignores both on function components (default values stop applying): use default parameters" },
    { re: /import\s*\{[^}]*\buseFormState\b[^}]*\}\s*from\s*["']react-dom["']/, kind: "warns", text: "imports useFormState from react-dom, which React 19 renamed: use useActionState from react" },
    { test: (t) => /from\s*["']react-transition-group["']/.test(t) && /\b(?:CSSTransition|Transition|TransitionGroup)\b/.test(t) && !/\bnodeRef\b/.test(t), kind: "warns", text: "uses react-transition-group without nodeRef: it calls findDOMNode, which React 19 removed (the transition throws at runtime): pass nodeRef" },
    { test: (t, f) => /\.tsx$/.test(f) && /\bonChange\s*=\s*\{\s*\(\s*\w+\s*:\s*Date\s*\)\s*=>/.test(t), kind: "warns", text: "has a date picker onChange typed (date: Date) => ...: react-datepicker 9 (via core-ui / SolidDatePicker) passes Date | null when the date is cleared, so TypeScript rejects it: type it (date: Date | null) and handle null" },
    { re: /["']react-test-renderer["']/, kind: "warns", text: "imports react-test-renderer, deprecated in React 19: use @testing-library/react" },
  ];
  const out = { blockers: [], warns: [], fixable: [] };
  const texts = files.map((f) => [f, stripComments(fs.readFileSync(f, "utf8"))]); // commented-out code does not count
  for (const r of rules) {
    const hits = texts.filter(([f, t]) => (r.re ? r.re.test(t) : r.test(t, f))).map(([f]) => path.relative(appDir, f));
    if (hits.length) out[r.kind].push(`${r.kind === "warns" ? "WARN " : ""}App code ${r.text}. Seen in ${sample(hits)}`);
  }
  return out;
}

// Release 8: positions just after the "(" of every useRef() / useRef<T>() call with no argument (@types/react 19 requires one).
// The generic is scanned with a depth count (an arrow type like (v: boolean) => void has a ">" that does not close it).
// t is the masked text (comments and strings blanked); original is the unmasked text at the same positions. A string argument
// masks to spaces, so useRef("") looks like useRef(  ) in t: original is checked so only whitespace or comments count as "no argument".
function useRefNoArgPositions(t, original = t) {
  const pos = [];
  for (const m of t.matchAll(/\buseRef\s*/g)) {
    let i = m.index + m[0].length;
    if (t[i] === "<") {
      let depth = 0;
      const end = Math.min(t.length, i + 400);
      for (; i < end; i++) {
        if (t[i] === "<") depth++;
        else if (t[i] === ">" && t[i - 1] !== "=" && --depth === 0) { i++; break; }
      }
      if (depth !== 0) continue;
    }
    const call = /^\s*\(\s*\)/.exec(t.slice(i));
    if (!call) continue;
    const open = i + call[0].indexOf("(") + 1;
    const inside = original.slice(open, i + call[0].length - 1);
    if (inside.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").trim() !== "") continue; // a string literal (or anything else) is an argument
    pos.push(open);
  }
  return pos;
}
// The type-only edit apply applies (what types-react-codemod's useRef-required-initial and refobject-defaults do): useRef() -> useRef(undefined),
// RefObject<T> -> RefObject<T | null> (a plain, non-nested T without null). Returns the text unchanged when there is nothing to do.
function react19TypeEdit(text) {
  const masked = maskCommentsAndStrings(text); // positions come from the masked copy, so comments and string literals are never edited
  const edits = useRefNoArgPositions(masked, text).map((at) => ({ at, end: at, add: "undefined" }));
  for (const m of masked.matchAll(/\bRefObject<([^<>]*)>/g)) {
    const arg = m[1];
    if (/\bnull\b/.test(arg) || !arg.trim()) continue;
    const start = m.index + "RefObject<".length;
    edits.push({ at: start, end: start + arg.length, add: `${arg.trim()} | null` });
  }
  let out = text;
  for (const e of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.add + out.slice(e.end);
  return out;
}
function fixReact19Types(appDir, dryRun) {
  for (const f of sourceFiles(appDir).filter((f) => /\.tsx?$/.test(f))) {
    const text = fs.readFileSync(f, "utf8");
    const next = react19TypeEdit(text);
    if (next === text) continue;
    const rel = path.relative(appDir, f);
    if (dryRun) {
      log(`  would change  ${rel}: useRef() / RefObject<T> types for @types/react 19`);
      printDiff(text, next);
      continue;
    }
    fs.writeFileSync(f, next);
    log(`  changed   ${rel}: useRef() / RefObject<T> types for @types/react 19`);
  }
}

// Release 9: react-router 8 removed the react-router-dom package. RouterProvider and HydratedRouter come from "react-router/dom";
// everything else from "react-router". The same edit is applied to jest.mock / vi.mock / require / import() strings.
const RR_DOM_ONLY = ["RouterProvider", "HydratedRouter"];
// Where a react-router / react-router-dom copy below 8 comes from when the upgrade removes it: core-ui's old dependency, or the app's
// own declaration (C and apply swap or raise it). Any other owner keeps its copy after the upgrade.
const R9_ROUTER_OWNERS_FIXED = ["@solidxai/core-ui", "react-router", "react-router-dom"];
function reactRouter8Edit(text) {
  const out = text.replace(/\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*(["'])react-router-dom\3/g, (m, typeKw, specs, q, at) => {
    const list = specs.split(",").map((x) => x.trim()).filter(Boolean);
    const isDom = (x) => !typeKw && !/^type\s/.test(x) && RR_DOM_ONLY.includes(x.split(/\s+as\s+/)[0].trim());
    const dom = list.filter(isDom);
    if (!dom.length) return m.replace(/react-router-dom/, "react-router");
    const rest = list.filter((x) => !isDom(x));
    const semi = text[at + m.length] === ";" ? ";" : "";
    const stmt = (names, mod) => `import ${typeKw ?? ""}{ ${names.join(", ")} } from ${q}${mod}${q}`;
    return (rest.length ? `${stmt(rest, "react-router")}${semi}\n` : "") + stmt(dom, "react-router/dom");
  });
  return out.replace(/(["'])react-router-dom\1/g, "$1react-router$1");
}
function reactRouter8Findings(files, appDir) {
  const rules = [
    { test: (t) => reactRouter8Edit(t) !== t, kind: "fixable", text: 'imports "react-router-dom", which react-router 8 removed (baseline apply moves it to "react-router", and RouterProvider / HydratedRouter to "react-router/dom")' },
    { re: /["']react-router-dom\//, kind: "blockers", text: 'imports a "react-router-dom/..." subpath, which no longer exists: import from "react-router" (RouterProvider and HydratedRouter from "react-router/dom")' },
    { re: /\b(?:RouterProvider|HydratedRouter)\b[^;\n]*from\s*["']react-router["']|\bimport\s*\*\s*as\s+\w+\s*from\s*["']react-router(?:-dom)?["'][\s\S]*\.(?:RouterProvider|HydratedRouter)\b/, kind: "warns", text: 'takes RouterProvider or HydratedRouter from "react-router" or a namespace import: react-router 8 serves them from "react-router/dom"' },
    { re: /\bhasErrorBoundary\b|\bv8_(?:middleware|trailingSlashAwareDataRequests|passThroughRequests)\b|\bUNSAFE_MiddlewareEnabled\b/, kind: "warns", text: "uses hasErrorBoundary or a future.v8_* flag, which react-router 8 removed (the behavior is now always on): delete it" },
    { re: /\brequire\s*\(\s*["']react-router(?:\/dom)?["']\s*\)/, kind: "warns", text: "require()s react-router, which is ESM-only in v8: use import" },
  ];
  const out = { blockers: [], warns: [], fixable: [] };
  const texts = files.map((f) => [f, stripComments(fs.readFileSync(f, "utf8"))]);
  for (const r of rules) {
    const hits = texts.filter(([, t]) => (r.re ? r.re.test(t) : r.test(t))).map(([f]) => path.relative(appDir, f));
    if (hits.length) out[r.kind].push(`${r.kind === "warns" ? "WARN " : ""}App code ${r.text}. Seen in ${sample(hits)}`);
  }
  return out;
}
function fixReactRouter8Imports(appDir, dryRun) {
  for (const f of sourceFiles(appDir)) {
    const text = fs.readFileSync(f, "utf8");
    if (!/react-router-dom/.test(text) || reactRouter8Edit(stripComments(text)) === stripComments(text)) continue; // only a comment mentions it
    const next = reactRouter8Edit(text);
    const rel = path.relative(appDir, f);
    if (dryRun) {
      log(`  would change  ${rel}: react-router-dom -> react-router`);
      printDiff(text, next);
      continue;
    }
    fs.writeFileSync(f, next);
    log(`  changed   ${rel}: react-router-dom -> react-router`);
  }
}

function viteConfigWarnings(appDir) {
  const out = [];
  for (const f of fs.readdirSync(appDir).filter((n) => /^vite\.config\.[cm]?[jt]s$/.test(n))) {
    const text = fs.readFileSync(path.join(appDir, f), "utf8").replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1");
    if (/\brollupOptions\b/.test(text)) out.push({ kind: "vite", text: `${f}: build.rollupOptions (Vite 8 builds with Rolldown: it is still accepted, but check the build output: manualChunks, output names, rollup plugins)` });
    if (/\besbuild\s*:/.test(text)) out.push({ kind: "vite", text: `${f}: the esbuild option is deprecated in Vite 8 (Oxc replaces it); check the transform behaviour you relied on` });
    if (/\besbuildOptions\b/.test(text)) out.push({ kind: "vite", text: `${f}: optimizeDeps.esbuildOptions is deprecated in Vite 8 (rolldownOptions replaces it)` });
    if (/\bbabel\s*:/.test(text)) out.push({ kind: "vite", text: `${f}: a babel option in the React plugin: @vitejs/plugin-react 6 no longer runs Babel; move it to @rolldown/plugin-babel or drop it` });
  }
  return out;
}

// Things in the app that Tailwind 4 treats differently. Each: { kind, text } (warnings, not blockers).
function tailwind4Warnings(appDir) {
  const out = [];
  for (const f of fs.readdirSync(appDir).filter((n) => /^tailwind\.config\.[cm]?[jt]s$/.test(n))) {
    const shape = tailwindConfigShape(fs.readFileSync(path.join(appDir, f), "utf8"));
    if (!shape) { out.push({ kind: "config", text: `${f}: cannot be read as an object literal; check by hand that it holds only the template's colors and screens` }); continue; }
    const extra = [
      ...shape.top.filter((k) => !["content", "corePlugins", "theme", "plugins"].includes(k)).map((k) => k),
      ...shape.theme.filter((k) => k !== "extend").map((k) => `theme.${k}`),
      ...shape.extend.filter((k) => !["colors", "screens"].includes(k)).map((k) => `theme.extend.${k}`),
      ...(shape.pluginsUsed ? ["plugins"] : []),
    ];
    if (extra.length) out.push({ kind: "config", text: `${f} has ${extra.join(", ")} beyond the template: move them to CSS (@theme, @utility, @plugin, @source) by hand; baseline apply and the template do not` });
  }
  for (const f of appCssFiles(appDir)) {
    const text = fs.readFileSync(f, "utf8");
    const rel = path.relative(appDir, f);
    if (/@apply\b/.test(text)) out.push({ kind: "css", text: `${rel} uses @apply: Tailwind 4 needs @reference to the CSS that defines the utilities (or use plain CSS)` });
    if (/\btheme\(\s*["'\w]/.test(text)) out.push({ kind: "css", text: `${rel} uses theme(): Tailwind 4 removed it for most keys; use the CSS variable (var(--color-...))` });
  }
  const lists = [];
  const bl = path.join(appDir, ".browserslistrc");
  if (fs.existsSync(bl)) lists.push([".browserslistrc", fs.readFileSync(bl, "utf8").split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim()).filter(Boolean)]);
  const pkgPath = path.join(appDir, "package.json");
  const bpkg = fs.existsSync(pkgPath) ? readJson(pkgPath).browserslist : null;
  if (bpkg) lists.push(["package.json browserslist", Array.isArray(bpkg) ? bpkg : Object.values(bpkg).flat()]);
  for (const [src, entries] of lists) {
    for (const q of entries.flatMap((e) => String(e).split(/\s*,\s*/))) {
      const m = q.match(/^(chrome|chromium|and_chr|safari|ios_saf|firefox|ff|and_ff)\s*(?:>=|>|=)?\s*(\d+(?:\.\d+)?)/i);
      if (m && Number(m[2]) < R4_BROWSERS[m[1].toLowerCase()]) out.push({ kind: "browsers", text: `${src}: "${q}" is below Tailwind 4's minimum (Chrome 111, Safari 16.4, Firefox 128)` });
    }
  }
  return out;
}

// The manual steps still open: [{ text, block? }]. Empty when the app is already migrated.
function tailwind4ManualSteps(appDir) {
  const steps = [];
  const postcss = fs.readdirSync(appDir).find((n) => /^postcss\.config\.[cm]?[jt]s$/.test(n) || n === ".postcssrc" || /^\.postcssrc\./.test(n));
  const postcssText = postcss ? fs.readFileSync(path.join(appDir, postcss), "utf8") : "";
  if (postcss && !postcssText.includes("@tailwindcss/postcss")) {
    steps.push({ text: `manual step: replace ${postcss} with (Tailwind 4 moved its PostCSS plugin; autoprefixer is no longer needed)`, block: R4_POSTCSS_CONFIG });
  }
  const old = appCssFiles(appDir).filter((f) => /^\s*@tailwind\s+(base|components|utilities)\b/m.test(fs.readFileSync(f, "utf8")));
  for (const f of old) {
    steps.push({ text: `manual step: in ${path.relative(appDir, f)} replace the @tailwind lines with (keep the rest of the file; move any colors or screens from tailwind.config.* into @theme)`, block: R4_CSS_BLOCK });
  }
  for (const n of fs.readdirSync(appDir).filter((n) => /^tailwind\.config\.[cm]?[jt]s$/.test(n))) {
    steps.push({ text: `manual step: delete ${n} once its colors and screens are in @theme (preflight stays off because preflight.css is not imported)` });
  }
  return steps;
}
function printManualSteps(steps) {
  for (const st of steps) {
    log(`  ${st.text}`);
    if (st.block) log(st.block.split("\n").map((l) => `      ${l}`).join("\n"));
  }
}

// ---------------------------------------------------------------------------------------------- Tailwind 4: apply

// Value-neutral renames (Tailwind 4 moved each default one size down, or removed the old name). Applied only to class
// tokens inside className / class attribute strings. Not touched: bare "outline" (its meaning changed), *-opacity-*
// utilities and anything built at runtime; those stay manual.
const R4_CLASS_RENAMES = {
  "shadow": "shadow-sm", "shadow-sm": "shadow-xs",
  "rounded": "rounded-sm", "rounded-sm": "rounded-xs",
  "blur": "blur-sm", "blur-sm": "blur-xs",
  "drop-shadow": "drop-shadow-sm", "drop-shadow-sm": "drop-shadow-xs",
  "backdrop-blur": "backdrop-blur-sm", "backdrop-blur-sm": "backdrop-blur-xs",
  "ring": "ring-3",
  "outline-none": "outline-hidden",
  "flex-shrink": "shrink", "flex-shrink-0": "shrink-0", "flex-grow": "grow", "flex-grow-0": "grow-0",
  "overflow-ellipsis": "text-ellipsis",
  "decoration-slice": "box-decoration-slice", "decoration-clone": "box-decoration-clone",
};
const CLASS_TOKEN = /^((?:[^\s:[\]]+:|\[[^\]\s]+\]:)*)(!?)([a-z][a-z0-9-]*)$/;
function renameClassTokens(text) {
  let n = 0;
  const out = text.split(/(\s+)/).map((tok) => {
    const m = tok.match(CLASS_TOKEN);
    if (!m || !Object.hasOwn(R4_CLASS_RENAMES, m[3])) return tok;
    n++;
    return `${m[1]}${m[2]}${R4_CLASS_RENAMES[m[3]]}`;
  });
  return { text: out.join(""), n };
}

// Rename inside every className="..." / className='...' / className={"..."} / className={`...`} / class="..." in one
// source file. Template literals: only the text outside ${...} is touched. -> { text, n }
function renameClassesInSource(src) {
  let out = "", i = 0, total = 0;
  const attr = /\b(?:className|class)\s*=\s*(\{\s*)?(["'`])/g;
  for (let m; (m = attr.exec(src)); ) {
    const q = m[2], start = m.index + m[0].length;
    let j = start, depth = 0;
    const parts = []; // [text, rename?]
    let seg = start;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === "\\") { j++; continue; }
      if (q === "`" && c === "$" && src[j + 1] === "{" && depth === 0) { parts.push([src.slice(seg, j), true]); depth = 1; seg = j; j++; continue; }
      if (depth > 0) {
        if (c === "{") depth++;
        else if (c === "}") { depth--; if (depth === 0) { parts.push([src.slice(seg, j + 1), false]); seg = j + 1; } }
        continue;
      }
      if (c === q) break;
    }
    if (j >= src.length) break;
    parts.push([src.slice(seg, j), true]);
    out += src.slice(i, start);
    for (const [t, rn] of parts) { if (rn) { const r = renameClassTokens(t); out += r.text; total += r.n; } else out += t; }
    i = j;
    attr.lastIndex = j;
  }
  return { text: out + src.slice(i), n: total };
}

// Read `colors: { a: "x", ... }` or `screens: { ... }` from a tailwind.config as a flat name -> string map.
// -> Map, or null when the object holds anything but plain string values (nested objects, functions, spreads).
function readFlatMap(text, key) {
  const m = new RegExp(`\\b${key}\\s*:\\s*\\{`).exec(text);
  if (!m) return new Map();
  let i = m.index + m[0].length;
  const map = new Map();
  const skip = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  for (;;) {
    skip();
    if (text[i] === "}") return map;
    const k = text.slice(i).match(/^(?:([A-Za-z_$][\w$-]*)|"([^"]+)"|'([^']+)')\s*:\s*/);
    if (!k) return null;
    const name = k[1] ?? k[2] ?? k[3];
    if (!/^[\w-]+$/.test(name)) return null;
    i += k[0].length;
    const q = text[i];
    if (q !== '"' && q !== "'" && q !== "`") return null;
    let j = i + 1;
    while (j < text.length && text[j] !== q) { if (text[j] === "\\") j++; j++; }
    const val = text.slice(i + 1, j);
    if (q === "`" && val.includes("${")) return null;
    map.set(name, val);
    i = j + 1;
    skip();
    if (text[i] === ",") i++;
  }
}

// Can apply move this tailwind.config into CSS? Only a config with content, corePlugins.preflight false and
// theme.extend.colors / screens made of plain strings. -> { ok, why?, css? } where css is the @theme inline body.
function tailwindConfigToTheme(configText) {
  const shape = tailwindConfigShape(configText);
  if (!shape) return { ok: false, why: "it cannot be read as an object literal" };
  const extra = [
    ...shape.top.filter((k) => !["content", "corePlugins", "theme", "plugins"].includes(k)),
    ...shape.theme.filter((k) => k !== "extend").map((k) => `theme.${k}`),
    ...shape.extend.filter((k) => !["colors", "screens"].includes(k)).map((k) => `theme.extend.${k}`),
    ...(shape.pluginsUsed ? ["plugins"] : []),
  ];
  if (extra.length) return { ok: false, why: `it has ${extra.join(", ")} beyond colors and screens` };
  if (!/\bpreflight\s*:\s*false\b/.test(stripJsComments(configText))) return { ok: false, why: "preflight is not set to false (the plan keeps it off)" };
  const t = stripJsComments(configText);
  const colors = readFlatMap(t, "colors"), screens = readFlatMap(t, "screens");
  if (!colors || !screens) return { ok: false, why: "its colors or screens are not plain strings" };
  const lines = [];
  for (const [k, v] of colors) lines.push(`  --color-${k}: ${v};`);
  for (const [k, v] of screens) lines.push(`  --breakpoint-${k}: ${v};`);
  return { ok: true, css: lines.join("\n") };
}
const r4CssBlockFor = (themeBody) =>
  `@layer theme, base, components, utilities;\n@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css";\n` +
  (themeBody ? `@theme inline {\n${themeBody}\n}` : "");

// What apply does for Tailwind 4 besides package.json: [{ text, file?, next?, del?, note? }] and the manual leftovers [text].
// Nothing is written here.
// True while the app still declares tailwindcss 3 (the class renames are only right for a Tailwind 3 app).
const onTailwind3 = (pkg) => /^[\^~>=\s]*3(\.|$)/.test(String(pkg.devDependencies?.tailwindcss ?? pkg.dependencies?.tailwindcss ?? ""));

function tailwind4Plan(appDir) {
  const actions = [], manual = [];
  // postcss.config.*
  const postcss = fs.readdirSync(appDir).find((n) => /^postcss\.config\.[cm]?[jt]s$/.test(n) || n === ".postcssrc" || /^\.postcssrc\./.test(n));
  if (postcss) {
    const text = fs.readFileSync(path.join(appDir, postcss), "utf8");
    if (!text.includes("@tailwindcss/postcss")) {
      const body = stripJsComments(text);
      const plugins = [...(body.match(/plugins\s*:\s*\{([\s\S]*?)\}\s*,?\s*\}/)?.[1] ?? "").matchAll(/["']?([\w@/.-]+)["']?\s*:\s*\{[^}]*\}/g)].map((m) => m[1]);
      const known = ["tailwindcss", "autoprefixer"];
      if (/^\.postcssrc(\.|$)/.test(postcss) || !plugins.length || plugins.some((p) => !known.includes(p)) || !/^\s*(export\s+default|module\.exports\s*=)/m.test(body)) {
        manual.push(`replace ${postcss} with ${JSON.stringify({ plugins: { "@tailwindcss/postcss": {} } })}: baseline apply leaves it because it is not just tailwindcss and autoprefixer`);
      } else {
        const cjs = /module\.exports\s*=/.test(body);
        actions.push({ text: `replace ${postcss} with the @tailwindcss/postcss config`, file: postcss, next: cjs ? R4_POSTCSS_CONFIG.replace("export default", "module.exports =") + "\n" : R4_POSTCSS_CONFIG + "\n" });
      }
    }
  }
  // CSS entry and tailwind.config.*
  const cfgName = fs.readdirSync(appDir).find((n) => /^tailwind\.config\.[cm]?[jt]s$/.test(n));
  const cfg = cfgName ? tailwindConfigToTheme(fs.readFileSync(path.join(appDir, cfgName), "utf8")) : null;
  const old = appCssFiles(appDir).filter((f) => /^\s*@tailwind\s+(base|components|utilities)\b/m.test(fs.readFileSync(f, "utf8")));
  let cssDone = old.length === 0;
  if (old.length === 1 && (!cfgName || cfg.ok)) {
    const f = old[0], text = fs.readFileSync(f, "utf8");
    let first = true;
    const next = text.replace(/^[ \t]*@tailwind[ \t]+(?:base|components|utilities)[ \t]*;?[ \t]*\r?\n?/gm, () => {
      if (!first) return "";
      first = false;
      return r4CssBlockFor(cfg ? cfg.css : R4_CSS_BLOCK.split("\n").slice(4, -1).join("\n")) + "\n";
    });
    actions.push({ text: `in ${path.relative(appDir, f)} replace the @tailwind lines with ${cfg ? "the layers, imports and an @theme inline block built from tailwind.config" : "the layers and imports"}`, file: path.relative(appDir, f), next });
    cssDone = true;
  } else if (old.length) {
    manual.push(`in ${old.map((f) => path.relative(appDir, f)).join(", ")} replace the @tailwind lines with the printed block: baseline apply leaves ${old.length > 1 ? "it because more than one file has them" : `it because ${cfg.why}`}`);
  }
  if (cfgName) {
    if (cfg.ok && cssDone) actions.push({ text: `delete ${cfgName} (its colors and screens are now in @theme)`, file: cfgName, del: true });
    else if (!cfg.ok) manual.push(`move ${cfgName} to CSS by hand and delete it: baseline apply leaves it because ${cfg.why}`);
  }
  return { actions, manual };
}

// Run the plan: write each file. dryRun prints and writes nothing.
function fixTailwind4(appDir, dryRun, renameClasses) {
  const { actions, manual } = tailwind4Plan(appDir);
  for (const a of actions) {
    const file = path.join(appDir, a.file);
    const text = fs.readFileSync(file, "utf8");
    if (dryRun) {
      log(`  would ${a.text}`);
      if (a.next != null) printDiff(text, a.next);
      continue;
    }
    if (a.del) fs.rmSync(file); else fs.writeFileSync(file, a.next);
    log(`  done      ${a.text}`);
  }
  // class renames in src, only while the app is still on Tailwind 3: the renames shift every size, so a second run would shift them again
  let files = 0, total = 0;
  if (!renameClasses) log(`  skipped   class renames: the app already has tailwindcss 4 (running them again would shift every size twice)`);
  else for (const file of sourceFiles(appDir).filter((f) => /\.(jsx|tsx|js|ts|html)$/.test(f))) {
    const text = fs.readFileSync(file, "utf8");
    if (!/\b(className|class)\s*=/.test(text)) continue;
    const r = renameClassesInSource(text);
    if (!r.n) continue;
    files++; total += r.n;
    if (!dryRun) fs.writeFileSync(file, r.text);
    log(`  ${dryRun ? "would rename" : "renamed  "}  ${r.n} class(es) in ${path.relative(appDir, file)}`);
  }
  if (total) log(`  ${total} class rename(s) in ${files} file(s) (shadow -> shadow-sm, rounded -> rounded-sm, outline-none -> outline-hidden, ...). Source files are edited in place: review with git diff.`);
  if (renameClasses) log(`  not renamed: class names built at runtime, in strings outside className, bare "outline", and *-opacity-* (search for them by hand)`);
  if (manual.length) {
    log(`\nManual steps left (baseline apply did not do these):`);
    for (const m of manual) log(`  manual step: ${m}`);
  }
  log("");
}

// ---------------------------------------------------------------------------------------------- tsconfig baseUrl

// TypeScript 6 rejects "baseUrl" (TS5101). Only the exact value "." is removed automatically, and only when no
// source import relies on it: a non-relative import whose first segment is a folder under the project root.
function tsconfigFiles(appDir) {
  return fs.readdirSync(appDir).filter((f) => /^tsconfig.*\.json$/.test(f)).sort();
}
const BASE_URL_LINE = /^[ \t]*"baseUrl"[ \t]*:[ \t]*"([^"]*)"[ \t]*,?[ \t]*(?:\/\/.*)?\r?\n/m;
function baseUrlReliance(appDir) {
  const out = new Map(); // folder -> [files]
  const re = /(?:from\s+|import\s*\(\s*|require\(\s*|import\s+)["']([^"']+)["']/g;
  for (const file of sourceFiles(appDir)) {
    for (const m of fs.readFileSync(file, "utf8").matchAll(re)) {
      const spec = m[1];
      if (/^[./]/.test(spec)) continue;
      const seg = spec.startsWith("@") ? null : spec.split("/")[0];
      if (!seg || seg === "node_modules") continue;
      const dir = path.join(appDir, seg);
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        if (!out.has(seg)) out.set(seg, []);
        out.get(seg).push(path.relative(appDir, file));
      }
    }
  }
  return out;
}
// -> [{ file, value, safe, why }] for every tsconfig*.json that sets baseUrl.
function baseUrlFindings(appDir) {
  const found = tsconfigFiles(appDir).filter((f) => BASE_URL_LINE.test(fs.readFileSync(path.join(appDir, f), "utf8")));
  if (!found.length) return [];
  const reliance = baseUrlReliance(appDir);
  return found.map((file) => {
    const value = fs.readFileSync(path.join(appDir, file), "utf8").match(BASE_URL_LINE)[1];
    if (value !== ".") return { file, value, safe: false, why: `its value is "${value}", not "."` };
    if (reliance.size) {
      const names = [...reliance].map(([d, fl]) => `"${d}/..." in ${sample(fl)}`).join("; ");
      return { file, value, safe: false, why: `source imports resolve through it: ${names}` };
    }
    return { file, value, safe: true };
  });
}
// apply for Release 3: text-edit the safe ones; print the others as manual steps.
function fixBaseUrl(appDir, dryRun) {
  for (const f of baseUrlFindings(appDir)) {
    if (!f.safe) {
      log(`  manual   remove "baseUrl" from ${f.file}: not done automatically, ${f.why}`);
      continue;
    }
    const file = path.join(appDir, f.file);
    const text = fs.readFileSync(file, "utf8");
    const next = text.replace(BASE_URL_LINE, "");
    if (dryRun) {
      log(`  would change  ${f.file}: remove "baseUrl": "."`);
      printDiff(text, next);
      continue;
    }
    fs.writeFileSync(file, next);
    log(`  changed   ${f.file}: removed "baseUrl": "."`);
  }
}

// Line diff, as in verify-core-security-release.mjs.
// ---------------------------------------------------------------------------------------------- Node floor

// Node versions a release needs. R3: ESLint 10 and @eslint/js 10 declare engines "^20.19.0 || ^22.13.0 || >=24".
// Minimum @solidxai/core-ui per release: the first published beta whose package.json carries that release's changes.
const CORE_UI_FLOOR_BY_RELEASE = {
  1: "0.1.24-beta.3", 2: "0.1.24-beta.4", 3: "0.1.24-beta.5", 6: "0.1.24-beta.7", 7: "0.1.24-beta.9", 8: "0.1.24-beta.10", 9: "0.1.24-beta.11",
};
const coreUiFloorFor = (target) => {
  let out = null;
  for (const [rel, v] of Object.entries(CORE_UI_FLOOR_BY_RELEASE)) if (Number(rel) <= target) out = v;
  return out;
};
// Semver precedence including pre-release tags: 0.1.24-beta.4 < 0.1.24-beta.5 < 0.1.24. Returns -1, 0 or 1.
function cmpSemver(a, b) {
  const split = (v) => {
    const m = String(v).trim().replace(/^v/, "").match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
    return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split(".") : [] } : null;
  };
  const x = split(a), y = split(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1; // a release beats its pre-releases
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const [pn, qn] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (pn && qn) return Number(p) < Number(q) ? -1 : 1;
    if (pn !== qn) return pn ? -1 : 1; // numeric identifiers rank below alphanumeric ones
    return p < q ? -1 : 1;
  }
  return 0;
}
// The core-ui version the app has installed: node_modules first, then the lockfile. null when neither is there.
function installedCoreUi(appDir) {
  const nm = path.join(appDir, "node_modules", "@solidxai", "core-ui", "package.json");
  if (fs.existsSync(nm)) return readJson(nm).version ?? null;
  const lock = path.join(appDir, "package-lock.json");
  if (fs.existsSync(lock)) return readJson(lock).packages?.["node_modules/@solidxai/core-ui"]?.version ?? null;
  return null;
}

// R5 (Vite 8 needs 20.19+ / 22.12+) is already met by the R3 floor, so the range stays; only the reason grows.
const NODE_FLOOR_BY_RELEASE = {
  3: { range: "^20.19.0 || ^22.13.0 || >=24", why: "ESLint 10 engines" },
  5: { range: "^20.19.0 || ^22.13.0 || >=24", why: "ESLint 10 and Vite 8 engines" },
  6: { range: "^22.13.0 || >=24", why: "ESLint 10 engines and react-dropzone 20, which needs Node 22" }, // 4a-2: Node 20 is out
  9: { range: ">=22.22.0", why: "react-router 8 engines (also meets ESLint 10 and react-dropzone 20)" }, // 4d
};
const nodeFloorFor = (target) => {
  let out = null;
  for (const [rel, floor] of Object.entries(NODE_FLOOR_BY_RELEASE)) if (Number(rel) <= target) out = floor;
  return out;
};
// The hidden --node-version <v> flag stands in for the running Node (script tests use it).
let NODE_VERSION = process.version;

// Does a Node version spec meet the floor? A bare major ("20", node:20-alpine) means that line's newest release,
// so only the major is checked; with a minor, the spec is read as the lowest version it allows.
function nodeSpecMeets(spec, range) {
  const m = String(spec).trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null; // lts/iron, "node", ... : cannot tell
  if (m[2] == null) return satisfiesRange(`${m[1]}.999.999`, range);
  return satisfiesRange(`${m[1]}.${m[2]}.${m[3] ?? 0}`, range);
}

// -> [{ source, spec, ok }] for every place the app's Node version is set: the running Node, engines.node,
//    .nvmrc, .node-version and Dockerfile FROM node:<tag>. ok is null when the value cannot be read as a version.
function nodeVersionFindings(appDir, target) {
  const floor = nodeFloorFor(target);
  if (!floor) return [];
  const out = [{ source: "running Node", spec: NODE_VERSION, ok: nodeSpecMeets(NODE_VERSION, floor.range) }];
  const pkgPath = path.join(appDir, "package.json");
  const engines = fs.existsSync(pkgPath) ? readJson(pkgPath).engines?.node : null;
  if (engines) {
    // Every alternative of the range must start at or above the floor, otherwise the app claims a Node it cannot run on.
    const parts = String(engines).split("||").map((p) => p.trim().match(/\d+(?:\.\d+){0,2}/)?.[0]).filter(Boolean);
    const ok = parts.length ? parts.every((p) => satisfiesRange(p.split(".").length === 1 ? `${p}.0.0` : p, floor.range)) : null;
    out.push({ source: "package.json engines.node", spec: engines, ok });
  }
  for (const f of [".nvmrc", ".node-version"]) {
    const file = path.join(appDir, f);
    if (!fs.existsSync(file)) continue;
    const spec = fs.readFileSync(file, "utf8").trim().split(/\s+/)[0] ?? "";
    out.push({ source: f, spec, ok: nodeSpecMeets(spec, floor.range) });
  }
  for (const f of fs.readdirSync(appDir).filter((n) => /^Dockerfile(\..+)?$/.test(n))) {
    for (const m of fs.readFileSync(path.join(appDir, f), "utf8").matchAll(/^\s*FROM\s+(?:--\S+\s+)*(?:\S+\/)?node:(\S+)/gim)) {
      out.push({ source: `${f} FROM node:${m[1]}`, spec: m[1], ok: nodeSpecMeets(m[1], floor.range) });
    }
  }
  return out;
}

function printDiff(a, b) {
  const x = a.split("\n");
  const y = b.split("\n");
  const t = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; }
    else if (j < y.length && (i === x.length || t[i][j + 1] >= t[i + 1][j])) log(`  + ${y[j++]}`);
    else log(`  - ${x[i++]}`);
  }
}

function fix(appDir, target, dryRun = false) {
  const pkgPath = path.join(appDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`No package.json in ${appDir}`);
  }
  log(`\n${dryRun ? "Dry run: would fix" : "Fixing"} ${pkgPath} for baseline ${target}\n`);
  if (target < 2) {
    log("Release 1 needs no package.json changes. If check 5 of the verify run listed imports of removed");
    log("packages, add those packages to the app's package.json yourself: only you know if the app still needs them.\n");
    return 0;
  }
  if (target >= 3) fixBaseUrl(appDir, dryRun);
  if (target >= 8) fixReact19Types(appDir, dryRun);
  if (target >= 9) fixReactRouter8Imports(appDir, dryRun);
  const text = fs.readFileSync(pkgPath, "utf8");
  const pkg = JSON.parse(text);
  if (target >= 4) fixTailwind4(appDir, dryRun, onTailwind3(pkg));
  const changes = templateChanges(pkg, target, appDir);
  if (!changes.length) {
    log(`Nothing to change: package.json already has the baseline ${target} template changes.\n`);
    return 0;
  }
  for (const c of changes) {
    c.apply(pkg);
    log(`  ${dryRun ? "would change" : "changed "}  ${c.text}`);
  }
  const indent = text.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  const next = JSON.stringify(pkg, null, indent) + (text.endsWith("\n") ? "\n" : "");
  if (dryRun) {
    log("\nDiff (nothing written):");
    printDiff(text, next);
    log(`\n${changes.length} change(s) would be written.\n`);
    return 0;
  }
  fs.writeFileSync(pkgPath, next);
  log(`\n${changes.length} change(s) written.\n`);
  return 0;
}

// ---------------------------------------------------------------------------------------------- pre-check

function precheck(appDir, target) {
  const pkgPath = path.join(appDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`No package.json in ${appDir}`);
  }
  const pkg = readJson(pkgPath);
  const declared = { ...pkg.peerDependencies, ...pkg.devDependencies, ...pkg.dependencies };
  const coreUiRange = declared["@solidxai/core-ui"];
  const files = sourceFiles(appDir);
  const blockers = [];
  const actions = [];
  // The lockfile's dependency tree, read once: section A (R9 router copies) and section B use it.
  const occ = fs.existsSync(path.join(appDir, "package-lock.json")) ? dependencyOccurrences(appDir) : null;

  log(`\nPre-check: upgrading ${pkg.name ?? appDir} to SBOM security baseline ${target}${target === 2 ? " (includes Release 1)" : target === 3 ? " (includes Releases 1-2)" : target > 3 ? ` (includes Releases 1-${target - 1})` : ""}`);
  log(`App: ${appDir}`);
  log(`Current @solidxai/core-ui: ${coreUiRange ?? "NOT DECLARED (is this a SolidX UI app?)"}`);
  log(`Source files scanned: ${files.length} under src/\n`);

  // A. Blockers
  log("A. Blockers (install or build would fail after the upgrade)");
  const removedImports = findImports(files, appDir, removedFromCoreUi(target).filter((p) => !(p in declared)));
  for (const [p, where] of removedImports) {
    blockers.push(`Add "${p}" to the app's package.json (or remove its use): core-ui no longer provides it. Imported in ${sample(where)}`);
  }
  if (target >= 2) {
    for (const [peer, min] of Object.entries(R2_PEERS)) {
      if (isMovedPeer(peer, target)) continue; // R6 raised this peer again; C lists it and apply sets it
      if (peer in declared && rangeReaches(declared[peer], min) === false) {
        blockers.push(`"${peer}": "${declared[peer]}" conflicts with core-ui's new peer range (needs >= ${min}): npm install fails with ERESOLVE. Change it to "^${min}"`);
      }
    }
    const rr = declared["react-router-dom"];
    if (target < 9 && rr && rangeReaches(rr, "7.18.7") === false) {
      blockers.push(`"react-router-dom": "${rr}" cannot reach core-ui's ^7.18.7: the app and core-ui would load two router copies (blank pages, "useNavigate() may be used only in the context of a <Router>"). Change it to "^7.18.7"`);
    }
  }
  if (target >= 3) {
    // devDeps the template bumps (and apply updates) are skipped: their new versions support eslint 10 and TypeScript 6.
    const managed = templateDepsFor(target);
    for (const dep of Object.keys({ ...pkg.devDependencies, ...pkg.dependencies })) {
      if (dep in managed) continue;
      const depPkgPath = path.join(appDir, "node_modules", dep, "package.json");
      if (!fs.existsSync(depPkgPath)) continue;
      const depPkg = readJson(depPkgPath);
      const peers = depPkg.peerDependencies ?? {};
      // Test each peer range against the version the template installs (its pin), not X.0.0: a peer like "^8.1.0" accepts Vite 8.4.2.
      const tools = [["eslint", "10.17.0", "ESLint 10"], ["typescript", "6.0.3", "TypeScript 6.0"], ...(target >= 5 ? [["vite", "8.4.2", "Vite 8"]] : []),
        ...(target >= 7 && dep !== "@solidxai/core-ui" ? [["react-redux", "9.3.1", "react-redux 9"], ["@reduxjs/toolkit", "2.16.0", "Redux Toolkit 2"], ["redux", "5.0.1", "Redux 5"]] : []),
        ...(target >= 8 && dep !== "@solidxai/core-ui" ? [["react", "19.2.7", "React 19"], ["react-dom", "19.2.7", "React 19"], ["@types/react", "19.2.0", "@types/react 19"], ["@types/react-dom", "19.2.0", "@types/react-dom 19"]] : []),
        ...(target >= 9 && dep !== "@solidxai/core-ui" ? [["react-router", "8.5.4", "react-router 8"]] : [])];
      if (target >= 9 && dep !== "@solidxai/core-ui" && peers["react-router-dom"] != null && !depPkg.peerDependenciesMeta?.["react-router-dom"]?.optional) {
        blockers.push(`devDependency "${dep}" has peer react-router-dom "${peers["react-router-dom"]}": react-router 8 removed that package, so npm would install a second router next to core-ui's. Upgrade or replace it with a version that peers on react-router 8 (read from node_modules/${dep}/package.json)`);
      }
      for (const [tool, version, label] of tools) {
        if (peers[tool] != null && !satisfiesRange(version, peers[tool])) {
          blockers.push(`devDependency "${dep}" has peer ${tool} "${peers[tool]}", which excludes ${label}: upgrade or replace it before the template bump (read from node_modules/${dep}/package.json)`);
        }
      }
    }
  }
  for (const n of nodeVersionFindings(appDir, target)) {
    const floor = nodeFloorFor(target);
    if (n.ok === false) blockers.push(`Node: ${n.source} is "${n.spec}", but baseline ${target} needs ${floor.range} (${floor.why}). Upgrade Node, or pass --node-version if the project runs on another one`);
    else if (n.ok === null) actions.push(`Node: ${n.source} is "${n.spec}", which cannot be read as a version: check it meets ${floor.range}`);
  }
  const coreUiFloor = coreUiFloorFor(target);
  let coreUiBump = null; // required action, printed in C
  if (coreUiFloor) {
    const inst = installedCoreUi(appDir);
    if (inst && cmpSemver(inst, coreUiFloor) < 0) coreUiBump = `bump @solidxai/core-ui (required): core-ui ${inst} installed; R${target} needs >= ${coreUiFloor}`;
    else if (!inst) coreUiBump = `bump @solidxai/core-ui to >= ${coreUiFloor} (required, R${target} floor; no installed copy found to compare)`;
    if (coreUiBump) actions.push(coreUiBump);
  }
  // R7: app code that RTK 2 / Redux 5 removed. The blockers fail at build or at runtime; the warnings still work but are deprecated.
  const rtk2 = target >= 7 ? rtk2Findings(files, appDir) : { blockers: [], warns: [] };
  rtk2.blockers.forEach((b) => blockers.push(b));
  // R8: app code that React 19 removed.
  const react19 = target >= 8 ? react19Findings(files, appDir) : { blockers: [], warns: [], fixable: [] };
  react19.blockers.forEach((b) => blockers.push(b));
  react19.fixable.forEach((x) => actions.push(`baseline apply will fix this (type-only edit): ${x}`));
  // R9: react-router-dom imports (apply rewrites them) and what react-router 8 removed.
  const rr8 = target >= 9 ? reactRouter8Findings(files, appDir) : { blockers: [], warns: [], fixable: [] };
  rr8.blockers.forEach((b) => blockers.push(b));
  rr8.fixable.forEach((x) => actions.push(`baseline apply will fix this (import path edit): ${x}`));
  const tw4 = target >= 4 ? tailwind4Warnings(appDir) : [];
  for (const w of tw4) actions.push(`WARN ${w.text}`);
  rtk2.warns.forEach((w) => actions.push(w));
  rr8.warns.forEach((w) => actions.push(w));
  react19.warns.forEach((w) => actions.push(w));
  const vite8 = target >= 5 ? viteConfigWarnings(appDir) : [];
  for (const w of vite8) actions.push(`WARN ${w.text}`);
  // R6: date-fns-tz 3 (core-ui's new peer) has peer date-fns ^3 || ^4, so an app pinned to date-fns 2 gets ERESOLVE. baseline apply will not
  // move the app's own date-fns across majors (its date code needs a review), so this one is a blocker.
  if (target >= 6 && "date-fns" in declared && rangeReaches(declared["date-fns"], "3.0.0") === false) {
    blockers.push(`"date-fns": "${declared["date-fns"]}" conflicts with date-fns-tz 3 (core-ui's new peer needs date-fns ^3 || ^4): npm install fails with ERESOLVE. Move the app to date-fns ^4.0.0 (or ^3) and retest its date code`);
  }
  // R6: an app-declared older major of a 4a package would be installed next to the new one core-ui brings (two copies, not an install failure).
  // Core-ui peers (R6_PEERS) are left to C and apply; date-fns below 3 is the blocker above.
  const foura = target >= 6 ? Object.entries(FOURA_MAJORS).filter(([n, m]) => n in declared && !(n in R6_PEERS) && rangeReaches(declared[n], `${m}.0.0`) === false
    && !(n === "date-fns" && rangeReaches(declared[n], "3.0.0") === false)) : [];
  for (const [n, m] of foura) actions.push(`WARN "${n}": "${declared[n]}" is below ${n} ${m}, which core-ui now brings: the app would load a second copy next to core-ui's. Move it to "^${m}.0.0" or drop it if the app only gets it through core-ui`);
  if (target < 9 && !["18.2.0", "^18.2.0"].includes(declared.react ?? "18.2.0")) { // R9: core-ui's peer is ^19.2.7 and C sets the app's react
    actions.push(`react is "${declared.react}"; core-ui's peer is react 18.2.0 (unchanged by these releases, but check it before upgrading)`);
  }
  // R9: a react-router / react-router-dom copy below 8 that a third-party package brings in (as a dependency, not a peer) stays after
  // the upgrade: C and apply only change the app's own declarations, so verify check 2 would fail on it. Peers are reported above.
  if (target >= 9 && occ) {
    const owners = new Map();
    for (const o of occ) {
      if ((o.name !== "react-router" && o.name !== "react-router-dom") || majorOf(o.version) >= 8 || R9_ROUTER_OWNERS_FIXED.includes(o.top)) continue;
      if (!owners.has(o.top)) owners.set(o.top, new Set());
      owners.get(o.top).add(`${o.name}@${o.version}`);
    }
    for (const [top, copies] of owners) {
      if (blockers.some((b) => b.startsWith(`devDependency "${top}" has peer react-`))) continue; // already blocked by its peer
      blockers.push(`app dependency "${top}" brings ${[...copies].join(", ")}: react-router 8 replaces these, and baseline apply cannot remove a copy another package depends on, so the app would load a second router (verify check 2 fails). Upgrade "${top}" to a version on react-router 8, or replace it`);
    }
  }
  if (blockers.length === 0) log("  none");
  blockers.forEach((b) => log(`  BLOCKER  ${b}`));
  tw4.forEach((w) => log(`  WARN     ${w.text}`));
  rtk2.warns.forEach((w) => log(`  WARN     ${w.replace(/^WARN /, "")}`));
  react19.warns.forEach((w) => log(`  WARN     ${w.replace(/^WARN /, "")}`));
  rr8.warns.forEach((w) => log(`  WARN     ${w.replace(/^WARN /, "")}`));
  vite8.forEach((w) => log(`  WARN     ${w.text}`));
  foura.forEach(([n, m]) => log(`  WARN     "${n}": "${declared[n]}" is below ${n} ${m}, which core-ui now brings: the app would load a second copy next to core-ui's. Move it to "^${m}.0.0" or drop it if the app only gets it through core-ui`));

  // B. What the upgrade fixes, and what stays flagged
  log(`\nB. Flagged packages in the app's current dependency tree (from its lockfile)`);
  if (!occ) {
    log("  skipped: no package-lock.json (run npm install once, or rely on the post-upgrade verify run)");
  } else {
    const groups = { core: new Map(), template: new Map(), later: new Map(), app: new Map(), review: new Map() };
    for (const o of occ) {
      const f = findFlagged(o.name, o.version) ?? (BANNED.includes(o.name) ? { why: "removed in Release 1" } : null);
      if (!f) continue;
      const label = `${o.name}@${o.version}`;
      const add = (g, owner) => {
        if (!groups[g].has(label)) groups[g].set(label, new Set());
        groups[g].get(label).add(owner);
      };
      const moved = coreUiMajorRelease(o.name, target); // [release, new major] when core-ui moved this package to a new major
      if (target >= 9 && (o.name === "react-router" || o.name === "react-router-dom") && majorOf(o.version) < 8) {
        if (o.top === "@solidxai/core-ui") add("core", "core-ui Release 9: react-router 8 replaces it");
        else if (R9_ROUTER_OWNERS_FIXED.includes(o.top)) add("template", "R9: react-router 8 replaces it, see section C");
        else add("app", `via the app's dependency ${o.top}: see the blocker in A`);
        continue;
      }
      if (f.review && moved && majorOf(o.version) < moved[1] && o.top === "@solidxai/core-ui") { add("core", `core-ui Release ${moved[0]}`); continue; } // 4a/4b: core-ui brings the new major
      if (f.review && moved && majorOf(o.version) < moved[1] && o.top !== o.name && o.top in R7_PEERS && isMovedPeer(o.top, target)) { add("template", `core-ui's R${moved[0]} peer range "${o.top}" (brings ${o.name})`); continue; } // reached through the app's own RTK / react-redux
      if (f.review && moved && majorOf(o.version) < moved[1] && o.top === o.name && isMovedPeer(o.name, target)) { add("template", `core-ui's R${moved[0]} peer range "${o.name}"`); continue; } // C and apply set it
      if (f.review) { add("review", o.top); continue; }
      const overrideRel = overrideReleaseFor(o.name, target);
      if (overrideRel) {
        // A top-level override from Release 3 on forces every copy up, whoever brings it in.
        add("template", `fixed by the R${overrideRel} override "${o.name}"`);
      } else if (o.top === "@solidxai/core-ui") {
        const rel = fixedByCoreUiRelease(o.name, o.version);
        add(rel <= target ? "core" : "later", `core-ui Release ${rel}`);
      } else if (o.top in templateDepsFor(target)) {
        add(target >= 2 ? "template" : "later", target >= 2 ? `template change: ${o.top}` : `Release 2 template change: ${o.top}`);
      } else {
        add("app", o.top === o.name ? "declared by the app itself" : `via the app's dependency ${o.top}`);
      }
    }
    const show = (g, title, prefix) => {
      if (!groups[g].size) return;
      log(`  ${title}`);
      for (const [label, owners] of groups[g]) log(`    ${prefix}  ${label}  (${[...owners].join("; ")})`);
    };
    show("core", `Fixed by upgrading @solidxai/core-ui to baseline ${target}:`, "fixed  ");
    show("template", "Fixed by applying the package.json changes in section C:", "fixed  ");
    show("later", "Still flagged after this target (fixed by Release 2):", "later  ");
    show("app", "STILL FLAGGED after the upgrade: the app brings these in itself, so it must remove, bump or override them:", "ACTION ");
    show("review", "Major version with no rule, review manually:", "review ");
    for (const [label, owners] of groups.app) actions.push(`${label} stays flagged (${[...owners].join("; ")}): remove it, bump it, or add an override`);
    if (![...Object.values(groups)].some((m) => m.size)) log("  none found");
  }

  // C. package.json changes
  log(`\nC. package.json changes to apply`);
  log(`  set "@solidxai/core-ui" to the baseline ${target} version`);
  if (coreUiBump) log(`  ${coreUiBump}`);
  if (target >= 2) {
    for (const [dep, range] of Object.entries(templateDepsFor(target))) {
      const cur = declared[dep];
      if (cur == null || templateRemovalsFor(target).deps.includes(dep)) continue; // not declared, or deleted by a later release
      if (isMovedPeer(dep, target)) continue; // a core-ui peer: the templateChanges list below prints it (once)
      if (rangeReaches(cur, range.replace(/^[\^~]/, "")) === false) {
        if (target >= 8 && dep in TEMPLATE_DEPS[8] && pkg.dependencies?.[dep] != null) continue; // R8: the templateChanges list below prints a dependencies entry (once)
        const msg = `"${dep}": "${cur}" -> "${range}"`;
        log(`  ${msg}`);
        actions.push(msg);
      } else if (cur !== range) {
        log(`  "${dep}": "${cur}" already reaches ${range} on a fresh install (optional: set "${range}")`);
      }
    }
    // Overrides and removals come from the same list apply uses, so the two cannot disagree.
    for (const c of templateChanges(pkg, target, appDir).filter((c) => c.r6peer || /^(overrides|dependencies\."|devDependencies\."[^"]+": missing|devDependencies\."[^"]+" removed)/.test(c.text))) {
      const msg = c.text.startsWith("overrides") && !/removed/.test(c.text) ? `add ${c.text}` : c.text;
      log(`  ${msg}`);
      actions.push(msg);
    }
    const sync = pkg.scripts?.["sync-themes"];
    if (sync && /copyfiles/.test(sync)) {
      const msg = `"sync-themes" uses copyfiles (brings in flagged glob 7): replace it with the template's node script and drop copyfiles`;
      log(`  ${msg}`);
      log(`      "sync-themes": ${JSON.stringify(NEW_SYNC_THEMES)}`);
      actions.push(msg);
    }
    for (const [dep, major] of Object.entries(R2_MAJOR_BUMPS)) {
      const cur = declared[dep];
      if (cur && rangeReaches(cur, `${major}.0.0`) === false && !(dep in R2_PEERS)) {
        const msg = `"${dep}": "${cur}" keeps the app's own pre-${major} copy (still flagged): bump it to ^${MIN[dep]?.[major] ?? major + ".0.0"} or drop it and use core-ui's`;
        log(`  ${msg}`);
        actions.push(msg);
      }
    }
  }
  if (target >= 3) {
    // TypeScript 6 rejects baseUrl (TS5101) and `npm run build` fails.
    for (const f of baseUrlFindings(appDir)) {
      const msg = f.safe
        ? `baseline apply removes "baseUrl": "." from ${f.file} (TypeScript 6 rejects it; no source import relies on it)`
        : `manual step: remove "baseUrl" from ${f.file} (TypeScript 6 rejects it). baseline apply will not do it: ${f.why}`;
      log(`  ${msg}`);
      actions.push(msg);
    }
  }
  if (target >= 8) {
    for (const x of react19Findings(files, appDir).fixable) log(`  baseline apply will fix: ${x}`);
  }
  if (target >= 9) {
    for (const x of rr8.fixable) log(`  baseline apply will fix: ${x}`);
  }
  if (target >= 4) {
    const plan = tailwind4Plan(appDir);
    for (const a of plan.actions) { const msg = `baseline apply will ${a.text}`; log(`  ${msg}`); actions.push(msg); }
    for (const m of plan.manual) { const msg = `manual step: ${m}`; log(`  ${msg}`); actions.push(msg); }
    const ppkg = readJson(pkgPath);
    if (onTailwind3(ppkg)) log(`  baseline apply will also rename the Tailwind 4 changed class names inside className strings (shadow -> shadow-sm, rounded -> rounded-sm, ...)`);
  }
  log("  then: rm -rf node_modules package-lock.json && npm install   (an old lockfile keeps old copies and can split react-router)");

  // D. Retest
  log(`\nD. Retest after the upgrade`);
  // "imports" entries are package names, except camelCase entries, which are core-ui exports looked up by name.
  const isExportName = (i) => /^[a-z]+[A-Z]/.test(i);
  const used = findImports(files, appDir, [...new Set(RETEST.flatMap((r) => r.imports ?? []).filter((i) => !isExportName(i)))]);
  const usesNamed = (name) => files.some((f) => fs.readFileSync(f, "utf8").includes(name));
  for (const r of RETEST.filter((r) => r.release <= target)) {
    if (r.when === "always") log(`  - ${r.text}`);
    else if (r.imports.some((i) => (isExportName(i) ? usesNamed(i) : used.has(i)))) log(`  - ${r.text}`);
  }
  for (const [dep, major] of Object.entries(R2_MAJOR_BUMPS)) {
    if (target >= 2 && used.has(dep) && !(dep in declared)) {
      log(`  - app imports ${dep} without declaring it: after Release 2 it gets ${dep} ${major} through core-ui. Declare it, and check ${sample(used.get(dep))}`);
      actions.push(`declare "${dep}" in package.json (the app imports it but relies on core-ui's copy, which moves to v${major})`);
    }
  }

  // Verdict
  const verdict = blockers.length ? "BLOCKED" : actions.length ? "SAFE AFTER ACTIONS" : "SAFE";
  log(`\nVerdict for baseline ${target}: ${verdict}`);
  if (blockers.length) log(`  ${blockers.length} blocker(s) in A must be fixed first.`);
  if (actions.length) log(`  ${actions.length} action(s) in B/C/D.`);
  log("");
  return { verdict, blockers, actions };
}

// ---------------------------------------------------------------------------------------------- verify

function verify(appDir, allowed, target) {
  // npm audit also reports the parent of a vulnerable package; core-ui is reported because of quill.
  const auditParents = new Set(["@solidxai/core-ui"]);
  let failures = 0;
  let deferred = 0;
  const fail = (msg) => { failures++; log(`  FAIL  ${msg}`); };
  const ok = (msg) => log(`  ok    ${msg}`);
  const info = (msg) => log(`  info  ${msg}`);
  // With target 1, a finding outside Release 1's scope is reported, not failed: Release 2 fixes it.
  const later = (msg) => { deferred++; log(`  later ${msg}: left for Release 2`); };
  const failOrLater = (isR1, msg) => (target >= 2 || isR1 ? fail(msg) : later(msg));

  const lockPath = path.join(appDir, "package-lock.json");
  if (!fs.existsSync(lockPath)) {
    throw new Error(`No package-lock.json in ${appDir}. Run npm install there first.`);
  }
  const lock = readJson(lockPath);
  const installed = new Map();
  for (const [key, meta] of Object.entries(lock.packages ?? {})) {
    if (!key.includes("node_modules/") || !meta.version) continue;
    const name = meta.name ?? key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
    if (!installed.has(name)) installed.set(name, []);
    installed.get(name).push({ version: meta.version, where: key, inBundle: meta.inBundle === true });
  }

  log(`\nVerifying ${appDir} against baseline ${target}${target === 1 ? " only (Release 2 findings are listed as 'later')" : ` (${target === 2 ? "includes Release 1" : target === 3 ? "includes Releases 1-2" : `includes Releases 1-${target - 1}`})`}\n`);

  log("1. Release 1: legacy packages removed");
  for (const name of BANNED) {
    const hits = installed.get(name);
    if (hits) hits.forEach((h) => fail(`${name}@${h.version} still installed (${h.where})`));
    else ok(`${name} not installed`);
  }

  log("\n2. Flagged packages at or above fixed-in version");
  for (const [name, lines] of Object.entries(RULES)) { // RULES: MIN plus the floors of every release up to the target
    const hits = installed.get(name);
    if (!hits) { ok(`${name} not installed`); continue; }
    for (const h of hits) {
      const major = majorOf(h.version);
      if (!(major in lines)) { info(`${name}@${h.version}: major ${major} has no rule, review manually (${h.where})`); continue; }
      const min = lines[major];
      const isR1 = fixedByCoreUiRelease(name, h.version) === 1;
      // A copy bundled inside another package (lockfile inBundle) cannot be overridden by the app. If it misses only a
      // later release's outdated-package floor and still meets the base (security) floor in MIN, report it instead of failing.
      const baseMin = MIN[name]?.[major];
      if (h.inBundle && min !== null && !gte(h.version, min) && (baseMin === undefined || (baseMin !== null && gte(h.version, baseMin)))) {
        info(`${name}@${h.version} < ${min}, bundled inside its parent so overrides cannot reach it; not a security floor (${h.where})`);
        continue;
      }
      if (min === null) failOrLater(isR1, `${name}@${h.version}: major ${major} is not allowed (${h.where})`);
      else if (!gte(h.version, min)) failOrLater(isR1, `${name}@${h.version} < ${min} (${h.where})`);
      else ok(`${name}@${h.version} >= ${min}`);
    }
  }

  log("\n3. npm audit (dev deps included)");
  let audit;
  try {
    audit = JSON.parse(execSync("npm audit --json", { cwd: appDir, stdio: ["ignore", "pipe", "ignore"] }).toString());
  } catch (e) {
    audit = JSON.parse(e.stdout?.toString() || "{}"); // npm audit exits non-zero when it finds anything
  }
  const vulns = Object.entries(audit.vulnerabilities ?? {});
  if (!audit.vulnerabilities) fail("npm audit returned no JSON (offline or registry error?)");
  // A finding is in Release 1's scope when Release 1 removes or fixes an installed copy of that package.
  const inRelease1 = (name) => (installed.get(name) ?? []).some((h) => fixedByCoreUiRelease(name, h.version) === 1);
  const viaNames = (v) => v.via.map((x) => (typeof x === "string" ? x : x.name));
  for (const [name, v] of vulns) {
    const label = `${name} (${v.severity}) ${v.range}`;
    if (allowed.has(name)) info(`${label}: accepted risk, see exception register`);
    else if (auditParents.has(name) && viaNames(v).every((x) => allowed.has(x))) info(`${label}: reported only via ${viaNames(v).join(", ")}`);
    else failOrLater(inRelease1(name) || viaNames(v).some((x) => x !== name && inRelease1(x)), label);
  }
  if (audit.vulnerabilities && vulns.length === 0) ok("no vulnerabilities");

  log("\n4. Themes synced by postinstall");
  const themes = path.join(appDir, "public", "themes");
  if (fs.existsSync(themes) && fs.readdirSync(themes).length > 0) ok(`public/themes: ${fs.readdirSync(themes).join(", ")}`);
  else fail("public/themes missing or empty (postinstall sync-themes did not run or core-ui has no themes)");

  log("\n5. App source does not import packages core-ui stopped providing (Release 1 breaking change)");
  const appPkg = readJson(path.join(appDir, "package.json"));
  const declared = new Set(Object.keys({ ...appPkg.dependencies, ...appPkg.devDependencies, ...appPkg.peerDependencies }));
  const files = sourceFiles(appDir);
  const hits = findImports(files, appDir, removedFromCoreUi(target).filter((p) => !declared.has(p)));
  for (const [p, where] of hits) where.forEach((f) => fail(`${f} imports ${p}, which is not in the app's package.json`));
  if (!hits.size) ok(`${files.length} source files scanned, no undeclared imports of removed packages`);

  log(`\n6. package.json has the Release ${Math.max(target, 2)} ui-template changes (overrides, version floors, sync-themes${target >= 3 ? ", removals" : ""})`);
  const changes = templateChanges(appPkg, target);
  for (const c of changes) {
    if (c.required) failOrLater(false, c.text);
    else info(`${c.text}: a fresh install already reaches the fix; recommended so an old lockfile can't keep the old version`);
  }
  if (!changes.length) ok("matches the template");

  if (nodeFloorFor(target)) {
    const floor = nodeFloorFor(target);
    log(`\n7. Node version meets ${floor.range} (${floor.why})`);
    for (const n of nodeVersionFindings(appDir, target)) {
      if (n.ok === false) fail(`${n.source} is "${n.spec}"`);
      else if (n.ok === null) info(`${n.source} is "${n.spec}": cannot read it as a version, check it by hand`);
      else ok(`${n.source} is "${n.spec}"`);
    }
  }

  if (coreUiFloorFor(target)) {
    const floor = coreUiFloorFor(target);
    log(`\n8. @solidxai/core-ui is at least ${floor} (R${target} floor)`);
    const inst = installedCoreUi(appDir);
    if (!inst) fail(`@solidxai/core-ui is not installed (R${target} needs >= ${floor})`);
    else if (cmpSemver(inst, floor) < 0) fail(`core-ui ${inst} installed; R${target} needs >= ${floor}`);
    else ok(`core-ui ${inst} >= ${floor}`);
  }

  if (target >= 4) {
    log("\n9. Tailwind 4 migration (solidctl baseline apply does the PostCSS config, CSS entry and tailwind.config steps)");
    const steps = tailwind4ManualSteps(appDir).filter((st) => !/delete tailwind\.config/.test(st.text));
    for (const st of steps) fail(st.text.replace(/^manual step: /, "").replace(/ with \(.*$/, ""));
    if (!steps.length) ok("postcss config uses @tailwindcss/postcss and no @tailwind directives are left");
    for (const n of fs.readdirSync(appDir).filter((n) => /^tailwind\.config\.[cm]?[jt]s$/.test(n))) info(`${n} is still present: Tailwind 4 ignores it unless the CSS has @config; move its theme to @theme and delete it`);
    for (const w of tailwind4Warnings(appDir)) info(w.text);
  }

  if (target >= 7) {
    log("\n10. App code works with Redux Toolkit 2 (object-notation reducers, middleware arrays and dist imports are gone; AnyAction and createStore are deprecated)");
    const found = rtk2Findings(files, appDir);
    found.blockers.forEach((b) => fail(b));
    found.warns.forEach((w) => info(w.replace(/^WARN /, "")));
    if (!found.blockers.length) ok(`${files.length} source files scanned, no RTK 2 breaking patterns`);
  }

  if (target >= 8) {
    log("\n11. App code works with React 19 (ReactDOM.render, test-utils, legacy context, string refs, useRef() without an argument and the global JSX namespace are gone; defaultProps on function components is ignored)");
    const found = react19Findings(files, appDir);
    found.blockers.forEach((b) => fail(b));
    found.fixable.forEach((x) => fail(`${x}. Run solidctl baseline apply to correct them`));
    found.warns.forEach((w) => info(w.replace(/^WARN /, "")));
    if (!found.blockers.length && !found.fixable.length) ok(`${files.length} source files scanned, no React 19 breaking patterns`);
  }

  if (target >= 9) {
    log("\n12. App code works with react-router 8 (react-router-dom is gone: imports move to react-router, RouterProvider and HydratedRouter to react-router/dom)");
    const found = reactRouter8Findings(files, appDir);
    found.blockers.forEach((b) => fail(b));
    found.fixable.forEach((x) => fail(`${x}. Run solidctl baseline apply to correct them`));
    found.warns.forEach((w) => info(w.replace(/^WARN /, "")));
    for (const h of installed.get("react-router-dom") ?? []) info(`react-router-dom@${h.version} is installed (${h.where}): react-router 8 removed it. Whatever brings it in (an app dependency or a library peer) must move to react-router, or the app loads two routers`);
    if (!found.blockers.length && !found.fixable.length) ok(`${files.length} source files scanned, no react-router-dom imports`);
  }

  log(failures ? `\n${failures} check(s) FAILED` : `\nAll baseline ${target} checks passed`);
  if (deferred) log(`${deferred} finding(s) left for Release 2 (not failures for target 1)`);
  if (changes.length && target >= 2) {
    log(`Check 6 can be fixed with: solidctl baseline apply`);
  }
  log("");
  return failures ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------- baseline surface

// What release `target` still has to change in the app. fixable: apply does it. manual: a person must.
function pendingChanges(appDir, target) {
  const pkg = readJson(path.join(appDir, "package.json"));
  const files = sourceFiles(appDir);
  const fixable = [];
  const manual = [];
  const declared = { ...pkg.peerDependencies, ...pkg.devDependencies, ...pkg.dependencies };
  // Release 3's own removals are declared by templateChanges, so only Release 1's are manual.
  for (const [name, where] of findImports(files, appDir, removedFromCoreUi(1).filter((p) => !(p in declared)))) {
    manual.push(`add "${name}" to package.json or remove its use: core-ui no longer provides it. Imported in ${sample(where)}`);
  }
  if (target >= 2) fixable.push(...templateChanges(pkg, target, appDir).filter((c) => c.required).map((c) => c.text));
  if (target >= 3) for (const f of baseUrlFindings(appDir)) (f.safe ? fixable : manual).push(`remove "baseUrl" from ${f.file}${f.safe ? "" : `: ${f.why}`}`);
  if (target >= 4) {
    const plan = tailwind4Plan(appDir);
    fixable.push(...plan.actions.map((a) => a.text));
    manual.push(...plan.manual.filter((m) => !/^move tailwind\.config/.test(m)));
  }
  if (target >= 7) manual.push(...rtk2Findings(files, appDir).blockers);
  if (target >= 8) { const r = react19Findings(files, appDir); fixable.push(...r.fixable); manual.push(...r.blockers); }
  if (target >= 9) { const r = reactRouter8Findings(files, appDir); fixable.push(...r.fixable); manual.push(...r.blockers); }
  return { fixable, manual };
}

// Runs one engine call with its own rules, Node version and log, then puts the defaults back.
function withSettings(target, { nodeVersion, log: sink } = {}, run) {
  const before = [RULES, NODE_VERSION, log];
  RULES = rulesFor(target);
  if (nodeVersion) NODE_VERSION = nodeVersion;
  if (sink) log = sink;
  try { return run(); } finally { [RULES, NODE_VERSION, log] = before; }
}

export type EngineSettings = { nodeVersion?: string; log?: (line: string) => void };

export const uiSecurityEngine: {
  coreUiFloor(target: number): string | null;
  pending(appDir: string, target: number): { fixable: string[]; manual: string[] };
  precheck(appDir: string, target: number, settings?: EngineSettings): { verdict: string; blockers: string[]; actions: string[] };
  apply(appDir: string, target: number, dryRun: boolean, settings?: EngineSettings): void;
  /** 0 when every check passed, otherwise 1. */
  verify(appDir: string, target: number, settings?: EngineSettings): number;
  printDiff(before: string, after: string, settings?: EngineSettings): void;
  meetsNode(version: string, range: string): boolean;
} = {
  coreUiFloor: (target) => coreUiFloorFor(target),
  pending: (appDir, target) => withSettings(target, {}, () => pendingChanges(appDir, target)),
  precheck: (appDir, target, settings) => withSettings(target, settings, () => precheck(appDir, target)),
  apply: (appDir, target, dryRun, settings) => withSettings(target, settings, () => fix(appDir, target, dryRun)),
  verify: (appDir, target, settings) => withSettings(target, settings, () => verify(appDir, new Set(["quill"]), target)),
  printDiff: (before, after, settings) => withSettings(9, settings, () => printDiff(before, after)),
  meetsNode: (version, range) => satisfiesRange(version, range),
};
