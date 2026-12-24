const { createElement } = require('react');
const { UpContext } = require('../context');
const { Portal } = require('../portal');
const React = require('react');
/** createPortal(child, document.body): the child is drawn above the page. */
function Above({ children }) {
  const up = React.useContext(UpContext);
  return createElement(Portal, { page: up.page, z: 60 }, createElement(React.Fragment, null, children));
}
Above.native = true;
exports.createPortal = (children) => createElement(Above, null, children);
exports.flushSync = (fn) => fn();
exports.preload = () => {};
exports.preconnect = () => {};
