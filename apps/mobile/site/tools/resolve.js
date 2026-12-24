/** Where the website's files find what they import when they are part of the app (Metro and Jest). */
const path = require('path');
const { cssOutput, site, web } = require('./prepare');

const at = (file) => path.join(site, file);
const OWN = {
  '@site/css': at('css.ts'),
  '@site/browser': at('browser.ts'),
  '@site/jsx': at('jsx-runtime.js'),
  '@site/jsx/jsx-runtime': at('jsx-runtime.js'),
  '@site/jsx/jsx-dev-runtime': at('jsx-runtime.js'),
};
/** Packages. */
const PACKAGES = {
  react: at('shims/react.js'),
  'react-dom': at('shims/react-dom.js'),
  'next/link': at('shims/next-link.js'),
  'next/image': at('shims/next-image.js'),
  'next/navigation': at('shims/next-navigation.js'),
  'next/dynamic': at('shims/next-dynamic.js'),
  'next/script': at('shims/next-script.js'),
  'next/headers': at('shims/next-headers.js'),
  'next/cache': at('shims/next-cache.js'),
  'next/web-vitals': at('shims/next-web-vitals.js'),
  'qrcode.react': at('shims/qrcode.tsx'),
  leaflet: at('shims/leaflet.js'),
  'pdfjs-dist': at('shims/browser-only.js'),
  'tesseract.js': at('shims/browser-only.js'),
  '@zxing/library': at('shims/browser-only.js'),
  '@zxing/browser': at('shims/browser-only.js'),
};
/** The website's own files that touch the browser itself; the app has its own version of each. */
const REPLACED = {
  'lib/api': at('adapters/api.ts'),
  'lib/auth-context': at('adapters/auth-context.tsx'),
  'lib/site-language/use-site-language': at('adapters/use-site-language.ts'),
  'components/auth/GoogleIdentityButton': at('adapters/google-button.tsx'),
  'components/assistant/ActionAssistant': at('adapters/nothing.tsx'),
  'components/language/SiteLanguage': at('adapters/nothing.tsx'),
  'components/layout/MaintenanceOverlay': at('adapters/nothing.tsx'),
  'components/legal/TermsGate': at('adapters/nothing.tsx'),
  'components/analytics/UniqueVisitorTracker': at('adapters/nothing.tsx'),
  'components/analytics/MetaPixel': at('adapters/nothing.tsx'),
};
const isWeb = (file) => file.startsWith(web + path.sep);

/** @returns {{ file?: string, name?: string } | null} an exact file, another name to look up, or null (nothing special) */
function redirect(origin, name) {
  if (OWN[name]) return { file: OWN[name] };
  if (!isWeb(origin)) return null;
  if (PACKAGES[name]) return { file: PACKAGES[name] };
  const full = name.startsWith('@/') ? path.join(web, name.slice(2)) : name.startsWith('.') ? path.resolve(path.dirname(origin), name) : null;
  if (!full) return null;
  if (/\.css$/.test(full)) return { file: cssOutput(full) };
  const inside = path.relative(web, full).replace(/\\/g, '/').replace(/\.tsx?$/, '');
  if (REPLACED[inside]) return { file: REPLACED[inside] };
  return name.startsWith('@/') ? { name: full } : null;
}

module.exports = { redirect };
