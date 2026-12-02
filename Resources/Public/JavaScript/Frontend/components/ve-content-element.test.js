import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Renders ve-content-element in Chromium, because only a browser knows which focus is visible.
 */

const javaScriptRoot = fileURLToPath(new URL('../../', import.meta.url));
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

const imageSource = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="gray"/></svg>',
);

const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <script>window.veInfo = {languageId: 0, allowedOrigins: [], editContentUrl: '/edit/__TABLE__/__UID__'};</script>
  <script type="importmap">${JSON.stringify(importMap)}</script>
</head>
<body>
  <button id="before">before</button>
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Text &amp; Images" canModifyRecord style="display: block; margin: 50px;">
    <p id="text" contenteditable="true">Text</p>
    <img id="image" data-veedit="1" role="button" tabindex="0" width="200" height="100" src="${imageSource}" alt="">
  </ve-content-element>
  <div id="outside" style="height: 200px;"></div>
</body>
</html>`;

// the labels are not part of the test, so lll() returns the label key
const litHelperSource = 'export const lll = (key) => key;';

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
 * @returns {Promise<{contentType: string, body: string}|null>}
 */
async function resolvePath(path) {
  if (path === '/') {
    return {contentType: 'text/html', body: pageHtml};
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
 * @returns {Promise<import('playwright').Page>}
 */
async function openPage() {
  const page = await browser.newPage({viewport: {width: 800, height: 600}});
  await page.route('http://content-element.test/**', async (route) => {
    const resource = await resolvePath(decodeURIComponent(new URL(route.request().url()).pathname));
    if (resource === null) {
      return route.fulfill({status: 404});
    }
    return route.fulfill(resource);
  });
  await page.goto('http://content-element.test/');
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-content-element'));
  return page;
}

/**
 * Moves the mouse away and waits until the frame and the action bar of the content element are gone.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<void>}
 */
async function leaveWithMouse(page) {
  await page.mouse.move(5, 590);
  await page.waitForTimeout(400);
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{focused: string, frame: boolean, actionBarOpacity: string}>}
 */
async function getHighlight(page) {
  return page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    return {
      focused: document.activeElement.id,
      frame: element.shadowRoot.querySelector('.frame') !== null,
      actionBarOpacity: getComputedStyle(element.shadowRoot.querySelector('.action-bar')).opacity,
    };
  });
}

test('ve-content-element hides its frame after a click on an editable image when the mouse leaves', async () => {
  const page = await openPage();

  await page.click('#image');
  await leaveWithMouse(page);

  assert.deepEqual(await getHighlight(page), {focused: 'image', frame: false, actionBarOpacity: '0'});
  await page.close();
});

test('ve-content-element hides its frame when a script gives the focus back to an editable image after a click', async () => {
  const page = await openPage();

  // like the edit sidebar of TYPO3, which gives the focus back to the image when it closes
  await page.click('#image');
  await page.click('#outside');
  await page.evaluate(() => document.getElementById('image').focus());
  await leaveWithMouse(page);

  assert.deepEqual(await getHighlight(page), {focused: 'image', frame: false, actionBarOpacity: '0'});
  await page.close();
});

test('ve-content-element hides its action bar after a click on its edit button when the mouse leaves', async () => {
  const page = await openPage();

  await page.hover('#text');
  await page.click('#element .action-bar .button');
  await leaveWithMouse(page);

  // the edit button in the shadow root has the focus
  assert.deepEqual(await getHighlight(page), {focused: 'element', frame: false, actionBarOpacity: '0'});
  await page.close();
});

test('ve-content-element shows its frame when the keyboard moves the focus to an editable image', async () => {
  const page = await openPage();

  await page.focus('#text');
  await page.keyboard.press('Tab');
  await leaveWithMouse(page);

  assert.deepEqual(await getHighlight(page), {focused: 'image', frame: true, actionBarOpacity: '1'});
  await page.close();
});

test('ve-content-element keeps its frame while a text field has the focus after a click', async () => {
  const page = await openPage();

  await page.click('#text');
  await leaveWithMouse(page);

  assert.deepEqual(await getHighlight(page), {focused: 'text', frame: true, actionBarOpacity: '1'});
  await page.close();
});

test('ve-content-element shows its action bar when the keyboard moves the focus to its edit button', async () => {
  const page = await openPage();

  await page.focus('#before');
  await page.keyboard.press('Tab');
  await leaveWithMouse(page);

  // the edit button in the shadow root has the focus
  assert.deepEqual(await getHighlight(page), {focused: 'element', frame: true, actionBarOpacity: '1'});
  await page.close();
});
