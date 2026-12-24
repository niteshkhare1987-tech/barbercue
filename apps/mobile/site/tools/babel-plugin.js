/**
 * For the website's files only: names a browser would supply (`window`, `document`, `navigator`, …)
 * are read from site/browser.ts, and yes/no questions in `async` code are waited for.
 */
const NAMES = new Set([
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'history', 'self', 'URL', 'FormData', 'FileReader', 'confirm', 'prompt', 'alert',
  'IntersectionObserver', 'ResizeObserver', 'MutationObserver', 'HTMLElement', 'Element', 'Node', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLButtonElement', 'HTMLFormElement', 'HTMLTextAreaElement', 'HTMLVideoElement',
  'CustomEvent', 'Event', 'KeyboardEvent', 'matchMedia', 'getComputedStyle', 'requestIdleCallback', 'cancelIdleCallback', 'scrollTo', 'crypto', 'AbortSignal',
]);

module.exports = ({ types: t }) => {
  const browser = (state) => {
    if (!state.browserId) {
      state.browserId = state.file.path.scope.generateUidIdentifier('browser');
      state.file.path.unshiftContainer('body', t.importDeclaration([t.importNamespaceSpecifier(state.browserId)], t.stringLiteral('@site/browser')));
    }
    return t.cloneNode(state.browserId);
  };
  return {
    name: 'website-files-on-the-phone',
    visitor: {
      Identifier(path, state) {
        const { name } = path.node;
        if (!NAMES.has(name) || !path.isReferencedIdentifier() || path.scope.hasBinding(name, true)) return;
        if (path.findParent((p) => p.isTSType() || p.isTSTypeAnnotation())) return;
        if (path.parentPath.isObjectProperty({ shorthand: true })) path.parentPath.node.shorthand = false;
        path.replaceWith(t.memberExpression(browser(state), t.identifier(name)));
        path.skip();
      },
      MemberExpression(path, state) {
        // process.env.NEXT_PUBLIC_X
        const { object, property } = path.node;
        if (!t.isMemberExpression(object) || !t.isIdentifier(object.object, { name: 'process' }) || !t.isIdentifier(object.property, { name: 'env' }) || !t.isIdentifier(property)) return;
        if (property.name === 'NODE_ENV') return;
        path.replaceWith(t.memberExpression(t.memberExpression(browser(state), t.identifier('env')), t.identifier(property.name)));
        path.skip();
      },
      CallExpression(path, state) {
        const { callee } = path.node;
        if (!t.isMemberExpression(callee) || !t.isIdentifier(callee.object, { name: 'window' }) || !t.isIdentifier(callee.property)) return;
        const kind = callee.property.name;
        if (kind !== 'confirm' && kind !== 'prompt') return;
        const inside = path.getFunctionParent();
        if (!inside?.node.async) return;
        path.replaceWith(t.awaitExpression(t.callExpression(t.memberExpression(browser(state), t.identifier('askLater')), [t.stringLiteral(kind), ...path.node.arguments])));
      },
    },
  };
};
