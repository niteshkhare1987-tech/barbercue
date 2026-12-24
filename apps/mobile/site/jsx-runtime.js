/**
 * JSX of the website's files ends here (site/tools/babel-plugin.js): `<div …>` becomes our <El>,
 * components are called through `Component`, which also allows the website's `async` pages.
 */
const React = require('react');
const base = require('react/jsx-runtime');
const { El } = require('./element');
const { wrap } = require('./component');

const make = (type, props, key, fixed) => {
  if (type === undefined || type === null) throw new Error('The website uses a part the app does not have (undefined component).');
  if (typeof type === 'string') return base.jsx(El, { t: type, p: props }, key);
  // <Link href> is a plain <a>, <Image> a plain <img>.
  if (type.asTag) return base.jsx(El, { t: type.asTag, p: type.toProps ? type.toProps(props) : props }, key);
  return (fixed ? base.jsxs : base.jsx)(wrap(type), props, key);
};
exports.Fragment = React.Fragment;
exports.jsx = (type, props, key) => make(type, props, key, false);
exports.jsxs = (type, props, key) => make(type, props, key, true);
exports.jsxDEV = make;
/** `<div {...props} key="a">` is compiled to this older form. */
exports.createElement = (type, props, ...children) => {
  const { key, ...rest } = props ?? {};
  if (children.length) rest.children = children.length === 1 ? children[0] : children;
  return make(type, rest, key, children.length > 1);
};
