/**
 * Before the app is bundled: turns the website's style files into data (generated/css) and lists its
 * pages (generated/routes.js). Metro, Jest and `node site/tools/prepare.js` all come through here.
 */
const fs = require('fs');
const path = require('path');
const { cssModuleSource, scopeOf } = require('./css');
const { metrics } = require('./metrics');

const site = path.resolve(__dirname, '..');
const web = path.resolve(site, '../../web');
const generated = path.join(site, 'generated');
/** Never part of the app: FastQue's own staff area and what search engines read. */
const LEFT_OUT = /[\\/](admin|__tests__|node_modules|\.next|public)([\\/]|$)/;

const files = (dir, wanted, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (LEFT_OUT.test(full.slice(web.length))) continue;
    if (entry.isDirectory()) files(full, wanted, out);
    else if (wanted.test(entry.name)) out.push(full);
  }
  return out;
};
const slashed = (p) => p.replace(/\\/g, '/');
const cssOutput = (file) => path.join(generated, 'css', `${slashed(path.relative(web, file)).replace(/[/()[\]]+/g, '-')}.js`);
const write = (file, text) => {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** Only in the app: it has a bar of its own at the bottom (time/Nav.tsx), so the website's stays away with its room. */
const IN_APP = { 'dashboard-shell.module.css': '\n@media (max-width: 960px) { .bottomNav { display: none; } .frame { padding-bottom: 24px; } }\n@media (max-width: 640px) { .search.search { min-width: 180px; } }\n' };

function writeCss(file) {
  write(cssOutput(file), cssModuleSource(file, {
    scope: /\.module\.css$/.test(file) ? scopeOf(file, web) : null,
    more: IN_APP[path.basename(file)],
    imports: (from) => `./${path.basename(cssOutput(path.resolve(path.dirname(file), from)))}`,
  }));
}

/** app/(public)/[countryCode]/page.tsx -> /[countryCode], with the layouts around it. */
function routes() {
  const app = path.join(web, 'app');
  const pages = files(app, /^page\.tsx$/);
  const from = path.join(generated, 'routes.js');
  const load = (file) => `() => require(${JSON.stringify(slashed(path.relative(path.dirname(from), file)))})`;
  const near = (dir, name) => { const file = path.join(dir, name); return fs.existsSync(file) ? file : null; };
  const list = pages.map((page) => {
    const parts = path.relative(app, path.dirname(page)).split(/[\\/]/).filter(Boolean);
    const layouts = [];
    let loading = null;
    let dir = app;
    for (const part of parts) {
      dir = path.join(dir, part);
      const layout = near(dir, 'layout.tsx');
      if (layout) layouts.push(layout);
      loading = near(dir, 'loading.tsx') ?? loading;
    }
    const url = parts.filter((p) => !/^\(.*\)$/.test(p));
    return { url, page, layouts, loading };
  });
  // Fixed words before [placeholders], like the website's router.
  const rank = ({ url }) => url.map((p) => (p.startsWith('[') ? '~' : p)).join('/');
  list.sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
  write(from, [
    "// The website's pages, listed by site/tools/prepare.js",
    'module.exports = {',
    `  root: ${load(path.join(app, 'layout.tsx'))},`,
    `  notFound: ${load(path.join(app, 'not-found.tsx'))},`,
    `  error: ${load(path.join(app, 'error.tsx'))},`,
    '  pages: [',
    ...list.map((r) => `    { path: ${JSON.stringify(`/${r.url.join('/')}`)}, page: ${load(r.page)}, layouts: [${r.layouts.map(load).join(', ')}], loading: ${r.loading ? load(r.loading) : 'null'} },`),
    '  ],',
    '};',
    '',
  ].join('\n'));
}

function prepare({ watch = false } = {}) {
  const css = files(web, /\.css$/);
  css.forEach(writeCss);
  routes();
  write(path.join(generated, 'metrics.js'), metrics());
  if (watch) for (const dir of new Set(css.map((f) => path.dirname(f)))) {
    fs.watch(dir, (_, name) => { if (name && /\.css$/.test(name) && fs.existsSync(path.join(dir, name))) { try { writeCss(path.join(dir, name)); } catch (error) { console.warn(error.message); } } });
  }
}

module.exports = { prepare, cssOutput, web, site };
if (require.main === module) prepare();
