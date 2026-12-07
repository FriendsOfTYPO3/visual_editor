import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Checks the public custom properties of editable.css in Chromium: the defaults, the colors of the backend theme,
 * and the CSS of a site, which wins over both.
 */

const javaScriptRoot = fileURLToPath(new URL('../', import.meta.url));
const editableCss = await readFile(new URL('../../Css/editable.css', import.meta.url), 'utf8');

const importMap = {
  imports: {
    '@typo3/visual-editor/': '/visual-editor/',
  },
};

// like the backend of TYPO3, which shows the page in an iframe of the same origin
const backendHtml = `<!doctype html>
<html lang="en">
<head>
  <style>:root {--typo3-state-primary-bg: rgb(0, 0, 200); --typo3-state-success-bg: rgb(0, 100, 0); --typo3-state-default-border-color: rgb(0, 0, 100);}</style>
</head>
<body><iframe src="/page" width="600" height="400"></iframe></body>
</html>`;

/**
 * @param {string} siteCss
 * @returns {string}
 */
function pageHtml(siteCss) {
  // the CSS of the site comes before editable.css, so the order in the page does not decide
  return `<!doctype html>
<html lang="en">
<head>
  <script type="importmap">${JSON.stringify(importMap)}</script>
  <style>${siteCss}</style>
  <style>${editableCss}</style>
</head>
<body>
  <p id="probe">Page</p>
  <section class="dark"><ve-editable-text id="text">Text</ve-editable-text></section>
</body>
</html>`;
}

let browser;

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
});

/**
 * @param {string} path
 * @param {string} siteCss
 * @returns {Promise<{contentType: string, body: string}|null>}
 */
async function resolvePath(path, siteCss) {
  if (path === '/') {
    return {contentType: 'text/html', body: backendHtml};
  }
  if (path === '/page') {
    return {contentType: 'text/html', body: pageHtml(siteCss)};
  }
  if (!path.startsWith('/visual-editor/')) {
    return null;
  }
  if (path.includes('..')) {
    return null;
  }

  // modules of this extension are imported without file extension
  const body = await readFile(javaScriptRoot + path.slice('/visual-editor/'.length) + '.js', 'utf8');
  return {contentType: 'text/javascript', body};
}

/**
 * Opens the page in the backend, or alone, and mirrors the backend theme like the visual editor does.
 *
 * @param {{siteCss?: string, inBackend?: boolean}} options
 * @returns {Promise<{page: import('playwright').Page, frame: import('playwright').Frame}>}
 */
async function openPage({siteCss = '', inBackend = true} = {}) {
  const page = await browser.newPage();
  await page.route('http://theme.test/**', async (route) => {
    const resource = await resolvePath(new URL(route.request().url()).pathname, siteCss);
    if (resource === null) {
      return route.fulfill({status: 404});
    }
    return route.fulfill(resource);
  });
  await page.goto(inBackend ? 'http://theme.test/' : 'http://theme.test/page');
  const frame = inBackend ? page.frames()[1] : page.mainFrame();
  await frame.waitForSelector('#probe');
  await frame.evaluate(async () => {
    const {initializeThemeSync} = await import('@typo3/visual-editor/Frontend/initialize-theme-sync');
    initializeThemeSync();
  });
  return {page, frame};
}

/**
 * @param {import('playwright').Frame} frame
 * @param {string} id
 * @param {string} property
 * @returns {Promise<string>}
 */
async function getProperty(frame, id, property) {
  return frame.evaluate(({id, property}) => getComputedStyle(document.getElementById(id)).getPropertyValue(property).trim(), {id, property});
}

test('the edit cues use the default accent color without a backend', async () => {
  const {page, frame} = await openPage({inBackend: false});

  assert.equal(await getProperty(frame, 'probe', '--ve-accent'), '#5432fe');
  await page.close();
});

test('the edit cues use the accent color of the backend theme', async () => {
  const {page, frame} = await openPage();

  assert.equal(await getProperty(frame, 'probe', '--ve-accent'), 'rgb(0, 0, 200)');
  assert.equal(await getProperty(frame, 'probe', '--ve-success'), 'rgb(0, 100, 0)');
  await page.close();
});

test('containers keep their own default color in the backend, as the backend theme has no color for them', async () => {
  const {page, frame} = await openPage();

  assert.equal(await getProperty(frame, 'probe', '--ve-container-accent'), '#c2410c');
  await page.close();
});

test('the button to create new content takes the border of the default button of the backend', async () => {
  const withoutBackend = await openPage({inBackend: false});
  const inBackend = await openPage();

  assert.deepEqual(
    [await getProperty(withoutBackend.frame, 'probe', '--ve-button-border-color'), await getProperty(inBackend.frame, 'probe', '--ve-button-border-color')],
    ['#afadb8', 'rgb(0, 0, 100)'],
  );
  await withoutBackend.page.close();
  await inBackend.page.close();
});

test('a site changes the accent color with its own CSS, also when the backend theme sets it', async () => {
  const {page, frame} = await openPage({siteCss: ':root {--ve-accent: rgb(200, 0, 0);}'});

  assert.equal(await getProperty(frame, 'probe', '--ve-accent'), 'rgb(200, 0, 0)');
  // the backend theme still gives the properties that the site does not change
  assert.equal(await getProperty(frame, 'probe', '--ve-success'), 'rgb(0, 100, 0)');
  await page.close();
});

test('a site changes the light color for a part of the page only', async () => {
  const {page, frame} = await openPage({siteCss: '.dark {--ve-halo: rgb(0, 0, 0);}'});

  // the light line of the hover ring is derived from --ve-halo on the field
  assert.match(await getProperty(frame, 'text', '--_ve-ring-light'), /rgb\(0, 0, 0\)/);
  assert.equal(await getProperty(frame, 'probe', '--ve-halo'), '#fff');
  await page.close();
});
