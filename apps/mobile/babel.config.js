// The app's own files use Expo's preset as before. The website's files (apps/web), which the app
// shows with the phone's own views, get their JSX and browser names from ./site.
const path = require('path');

const web = path.resolve(__dirname, '../web') + path.sep;
const isWebsite = (file) => Boolean(file) && path.resolve(file).startsWith(web);

module.exports = (api) => {
  api.cache(true);
  return {
    overrides: [
      { test: (file) => !isWebsite(file), presets: ['babel-preset-expo'] },
      { test: isWebsite, presets: [['babel-preset-expo', { jsxImportSource: '@site/jsx' }]], plugins: [require.resolve('./site/tools/babel-plugin.js')] },
    ],
  };
};
