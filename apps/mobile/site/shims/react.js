// React for the website's files: the same one, except that contexts are remembered (site/portal.tsx).
const React = require('react');
const { createContext } = require('../portal');
module.exports = { ...React, createContext, cache: (fn) => fn, default: { ...React, createContext } };
Object.defineProperty(module.exports, '__esModule', { value: true });
