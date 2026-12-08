/* Loaded with `node -r` before the browser harness: English (day-month, 24 hour) browser and double pixel density. */
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(__dirname, '..', '..', 'node_modules', 'playwright-core'));
const launch = chromium.launch.bind(chromium);
chromium.launch = async (options = {}) => {
  const browser = await launch({ ...options, args: [...(options.args || []), '--lang=en-GB'] });
  const newPage = browser.newPage.bind(browser);
  browser.newPage = (page = {}) => newPage({ ...page, deviceScaleFactor: 2, locale: 'en-GB' });
  return browser;
};
