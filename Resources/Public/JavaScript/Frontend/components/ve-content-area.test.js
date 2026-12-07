import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Renders ve-content-area in Chromium, alone and in an iframe of a backend page, like the visual editor shows it.
 */

const javaScriptRoot = fileURLToPath(new URL('../../', import.meta.url));
// the defaults of the colors of the button
const editableCss = await readFile(new URL('../../../Css/editable.css', import.meta.url), 'utf8');
const nodeModulesRoot = fileURLToPath(new URL('../../../../../node_modules/', import.meta.url));

const importMap = {
  imports: {
    'lit': '/node_modules/lit/index.js',
    'lit/': '/node_modules/lit/',
    'lit-html': '/node_modules/lit-html/lit-html.js',
    'lit-html/': '/node_modules/lit-html/',
    'lit-element/': '/node_modules/lit-element/',
    '@lit/reactive-element': '/node_modules/@lit/reactive-element/reactive-element.js',
    '@lit/reactive-element/': '/node_modules/@lit/reactive-element/',
    '@typo3/core/lit-helper.js': '/lit-helper.js',
    '@typo3/visual-editor/': '/visual-editor/',
  },
};

// the labels are not part of the test, so lll() returns the label key
const litHelperSource = 'export const lll = (key) => key;';

// a column without content elements, where the editor creates the first one
const emptyColumn = `
  <div style="margin: 50px; width: 400px;">
    <ve-content-area id="area" colPos="0" columnName="Main" target="1"></ve-content-area>
  </div>`;

const columnWithContent = `
  <div style="margin: 50px; width: 400px;">
    <ve-content-area id="area" colPos="0" columnName="Main" target="1"><p id="content">Text</p></ve-content-area>
  </div>`;

// like the default button of the TYPO3 backend
const backendCss = `:root {
  --typo3-state-default-bg: rgb(0, 0, 10);
  --typo3-state-default-color: rgb(0, 0, 20);
  --typo3-state-default-hover-bg: rgb(0, 0, 30);
  --typo3-state-default-border-color: rgb(0, 0, 40);
}
.btn-sm {border-radius: 7px;}`;

/**
 * @param {{body: string, siteCss: string, allowNewContent: boolean}} options
 * @returns {string}
 */
function pageHtml({body, siteCss, allowNewContent}) {
  const veInfo = {languageId: 0, allowedOrigins: [], allowNewContent, newContentUrl: '/new/__COL_POS__/__UID_PID__'};
  return `<!doctype html>
<html lang="en">
<head>
  <script>window.veInfo = ${JSON.stringify(veInfo)};</script>
  <script type="importmap">${JSON.stringify(importMap)}</script>
  <style>${siteCss}</style>
  <style>${editableCss}</style>
  <style>body {margin: 0;}</style>
</head>
<body>${body}</body>
</html>`;
}

const backendHtml = `<!doctype html>
<html lang="en">
<head><style>${backendCss}</style></head>
<body><iframe src="/page" width="600" height="400"></iframe></body>
</html>`;

let browser;

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
});

/**
 * @param {string} root
 * @param {string} path
 * @returns {Promise<string|null>}
 */
async function readFileBelow(root, path) {
  const file = normalize(join(root, path));
  if (!file.startsWith(root)) {
    return null;
  }

  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

/**
 * @param {string} path
 * @param {{body: string, siteCss: string, allowNewContent: boolean}} options
 * @returns {Promise<{contentType: string, body: string}|null>}
 */
async function resolvePath(path, options) {
  if (path === '/') {
    return {contentType: 'text/html', body: backendHtml};
  }
  if (path === '/page') {
    return {contentType: 'text/html', body: pageHtml(options)};
  }
  if (path === '/lit-helper.js') {
    return {contentType: 'text/javascript', body: litHelperSource};
  }
  if (path.startsWith('/visual-editor/')) {
    // modules of this extension are imported without file extension
    const modulePath = path.slice('/visual-editor/'.length);
    const body = await readFileBelow(javaScriptRoot, extname(modulePath) === '' ? modulePath + '.js' : modulePath);
    return body === null ? null : {contentType: 'text/javascript', body};
  }
  if (path.startsWith('/node_modules/')) {
    const body = await readFileBelow(nodeModulesRoot, path.slice('/node_modules/'.length));
    return body === null ? null : {contentType: 'text/javascript', body};
  }

  return null;
}

/**
 * Opens the page alone, or in the backend with the theme sync of the visual editor.
 *
 * @param {{body?: string, siteCss?: string, allowNewContent?: boolean, inBackend?: boolean}} options
 * @returns {Promise<{page: import('playwright').Page, frame: import('playwright').Frame}>}
 */
async function openPage({body = emptyColumn, siteCss = '', allowNewContent = true, inBackend = false} = {}) {
  const page = await browser.newPage({viewport: {width: 800, height: 600}});
  await page.route('http://content-area.test/**', async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const resource = await resolvePath(path, {body, siteCss, allowNewContent});
    if (resource === null) {
      return route.fulfill({status: 404});
    }
    return route.fulfill(resource);
  });
  await page.goto(inBackend ? 'http://content-area.test/' : 'http://content-area.test/page');
  const frame = inBackend ? page.frames()[1] : page.mainFrame();
  await frame.waitForSelector('#area', {state: 'attached'});
  await frame.evaluate(async () => {
    const [{initializeThemeSync}] = await Promise.all([
      import('@typo3/visual-editor/Frontend/initialize-theme-sync'),
      import('@typo3/visual-editor/Frontend/components/ve-content-area'),
      import('@typo3/visual-editor/Frontend/components/ve-iframe-popup'),
      import('@typo3/visual-editor/Frontend/components/ve-icon'),
    ]);
    initializeThemeSync();
    await document.getElementById('area').updateComplete;
  });
  return {page, frame};
}

/**
 * @param {import('playwright').Frame} frame
 * @returns {import('playwright').Locator}
 */
function getCreateButton(frame) {
  return frame.getByRole('button', {name: 'frontend.addContentElement Main'});
}

/**
 * Ends the transition of the colors, so the test reads the final colors.
 *
 * @param {import('playwright').Locator} button
 * @returns {Promise<{background: string, color: string, border: string, radius: string}>}
 */
async function getLook(button) {
  return button.evaluate((element) => {
    for (const animation of element.getAnimations()) {
      animation.finish();
    }
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      color: style.color,
      border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
      radius: style.borderTopLeftRadius,
    };
  });
}

/**
 * Records the messages to the backend, the page has no backend parent and sends them to itself.
 *
 * @param {import('playwright').Frame} frame
 * @returns {Promise<void>}
 */
async function recordMessages(frame) {
  await frame.evaluate(() => {
    window.messages = [];
    window.addEventListener('message', event => window.messages.push(event.data));
  });
}

/**
 * @param {import('playwright').Frame} frame
 * @param {number} count
 * @returns {Promise<Array<{command: string, detail: Object}>>}
 */
async function getMessages(frame, count) {
  await frame.waitForFunction(count => window.messages.length >= count, count);
  return frame.evaluate(() => window.messages.map(({command, detail}) => ({command, detail})));
}

test('ve-content-area shows a button like the backend to create new content in an empty column', async () => {
  const {page, frame} = await openPage();

  // the column is in the name for screen readers and in the title of the wizard
  const button = getCreateButton(frame);
  const text = await button.evaluate(element => element.getRootNode().host.textContent.trim());

  assert.equal(text, 'frontend.createNewContent');
  assert.equal(await button.getAttribute('title'), 'frontend.addContentElement Main');
  // the colors of the default button of the backend, from editable.css
  assert.deepEqual(await getLook(button), {
    background: 'rgb(247, 247, 248)',
    color: 'rgb(24, 23, 24)',
    border: '1px solid rgb(175, 173, 184)',
    radius: '3px',
  });
  await page.close();
});

test('ve-content-area shows no button to create new content in a column with content', async () => {
  const {page, frame} = await openPage({body: columnWithContent});

  assert.equal(await frame.getByRole('button').count(), 0);
  await page.close();
});

test('ve-content-area shows no button to create new content when the editor cannot create content', async () => {
  const {page, frame} = await openPage({allowNewContent: false});

  assert.equal(await frame.getByRole('button').count(), 0);
  await page.close();
});

test('ve-content-area shows the button to create new content when the last content element is removed', async () => {
  const {page, frame} = await openPage({body: columnWithContent});

  await frame.evaluate(() => document.getElementById('content').remove());

  await getCreateButton(frame).waitFor();
  await page.close();
});

test('the button to create new content opens the wizard with the column in its title', async () => {
  const {page, frame} = await openPage();
  await recordMessages(frame);

  await getCreateButton(frame).click();

  assert.deepEqual(await getMessages(frame, 1), [{
    command: 've_openModal',
    detail: {src: '/new/0/1%23ve-close', title: 'frontend.addContentElement Main', size: 'large', type: 'ajax'},
  }]);
  await page.close();
});

test('the button to create new content opens the wizard with the keyboard', async () => {
  const {page, frame} = await openPage();
  await recordMessages(frame);

  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');

  const messages = await getMessages(frame, 2);
  assert.deepEqual(messages.map(({command}) => command), ['ve_openModal', 've_openModal']);
  await page.close();
});

test('the button to create new content takes the colors and the corners of the default button of the backend', async () => {
  const {page, frame} = await openPage({inBackend: true});
  const button = getCreateButton(frame);

  const look = await getLook(button);
  await button.hover();
  const hoverLook = await getLook(button);

  assert.deepEqual(look, {
    background: 'rgb(0, 0, 10)',
    color: 'rgb(0, 0, 20)',
    border: '1px solid rgb(0, 0, 40)',
    radius: '7px',
  });
  assert.equal(hoverLook.background, 'rgb(0, 0, 30)');
  await page.close();
});

test('a site changes the border of the button to create new content, also when the backend theme sets it', async () => {
  const {page, frame} = await openPage({inBackend: true, siteCss: ':root {--ve-button-border-color: rgb(200, 0, 0);}'});

  const look = await getLook(getCreateButton(frame));

  assert.equal(look.border, '1px solid rgb(200, 0, 0)');
  // the backend theme still gives the properties that the site does not change
  assert.equal(look.background, 'rgb(0, 0, 10)');
  await page.close();
});

/**
 * @param {import('playwright').Frame} frame
 * @returns {Promise<{button: {width: number, height: number}, host: {width: number, height: number}}>}
 */
async function measureCreateButton(frame) {
  return getCreateButton(frame).evaluate((element) => {
    const measure = (box) => {
      const {width, height} = box.getBoundingClientRect();
      return {width, height};
    };
    return {button: measure(element), host: measure(element.getRootNode().host)};
  });
}

// the button inherits these text styles of the site through the shadow roots
const siteTextStyles = {
  // shows the line breaks of the templates
  'white-space: pre-line': 'white-space: pre-line;',
  // shows the line breaks and the spaces of the templates
  'white-space: pre': 'white-space: pre;',
  'a large line height': 'line-height: 3;',
  'other text styles': 'font-weight: 300; font-style: italic; letter-spacing: 3px; text-transform: uppercase;',
};

for (const [name, textStyles] of Object.entries(siteTextStyles)) {
  test(`the button to create new content keeps its size with ${name} of a site`, async () => {
    const plain = await openPage();
    const styled = await openPage({body: `<section style="${textStyles}">${emptyColumn}</section>`});

    assert.deepEqual(await measureCreateButton(styled.frame), await measureCreateButton(plain.frame));
    await plain.page.close();
    await styled.page.close();
  });
}

test('the button to create new content shows the focus ring in the accent color after the Tab key', async () => {
  const {page, frame} = await openPage({siteCss: ':root {--ve-accent: rgb(0, 120, 0);}'});
  const button = getCreateButton(frame);

  await page.keyboard.press('Tab');

  const ring = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      focusVisible: element.matches(':focus-visible'),
      outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
    };
  });
  assert.deepEqual(ring, {focusVisible: true, outline: '2px solid rgb(0, 120, 0)'});
  await page.close();
});
