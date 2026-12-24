// next/link, next/image, next/navigation, next/dynamic, next/script, next/headers, next/web-vitals, next/font
const React = require('react');
const { UpContext } = require('../context');
const { here } = require('../here');

const address = (href) => (typeof href === 'string' ? href : `${href?.pathname ?? ''}${href?.query ? `?${new URLSearchParams(href.query)}` : ''}${href?.hash ?? ''}`);
const Link = () => null;
Link.asTag = 'a';
Link.toProps = ({ href, prefetch, scroll, shallow, legacyBehavior, passHref, ...rest }) => ({ ...rest, href: address(href) });
const Image = () => null;
Image.asTag = 'img';
Image.toProps = ({ src, fill, priority, quality, placeholder, blurDataURL, unoptimized, loader, sizes, style, ...rest }) => ({
  ...rest,
  src: typeof src === 'object' && src ? (src.src ?? src.default?.src ?? src) : src,
  style: fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...style } : style,
});

const usePage = () => React.useContext(UpContext)?.page ?? here.page;
function useRouter() {
  const page = usePage();
  return React.useMemo(() => ({
    push: (href) => page.go(address(href), 'push'),
    replace: (href) => page.go(address(href), 'replace'),
    back: () => page.back(),
    forward() {},
    refresh: () => page.refresh(),
    prefetch() {},
  }), [page]);
}
function useSearchParams() {
  const { href } = usePage();
  return React.useMemo(() => new URLSearchParams(href.split('#')[0].split('?')[1] ?? ''), [href]);
}
class NotFound extends Error { constructor() { super('NEXT_NOT_FOUND'); this.site = 'not-found'; } }
class Redirect extends Error { constructor(to) { super('NEXT_REDIRECT'); this.site = 'redirect'; this.to = to; } }

function dynamic(load, options) {
  let known = null;
  function Dynamic(props) {
    const [, again] = React.useReducer((n) => n + 1, 0);
    React.useEffect(() => {
      if (known) return;
      const task = typeof load === 'function' ? load() : load;
      Promise.resolve(task).then((m) => { known = m.default ?? m; again(); }, () => {});
    }, []);
    const { jsx } = require('../jsx-runtime');
    if (known) return jsx(known, props);
    return options?.loading ? jsx(options.loading, {}) : null;
  }
  return Dynamic;
}

module.exports = {
  __esModule: true,
  Link, Image, Nothing: Object.assign(() => null, { native: true }), dynamic,
  navigation: {
    __esModule: true,
    useRouter, useSearchParams,
    usePathname: () => usePage().pathname,
    useParams: () => usePage().params ?? {},
    useSelectedLayoutSegment: () => null,
    useSelectedLayoutSegments: () => [],
    notFound() { throw new NotFound(); },
    redirect(to) { throw new Redirect(to); },
    permanentRedirect(to) { throw new Redirect(to); },
    RedirectType: { push: 'push', replace: 'replace' },
  },
};
