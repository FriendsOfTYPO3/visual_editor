import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Renders ve-editable-rich-text inside a link in a real browser, because following a link depends on browser events.
 * CKEditor itself is replaced by a minimal editor: the link handling does not depend on it,
 * and the CKEditor modules are only available through TYPO3.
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
    '@ckeditor/ckeditor5-editor-classic': '/ckeditor-editor-classic.js',
    '@typo3/rte-ckeditor/init-ckeditor-instance.js': '/init-ckeditor-instance.js',
    '@typo3/visual-editor/': '/visual-editor/',
  },
};

const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <script>window.veInfo = {languageId: 0, allowedOrigins: []};</script>
  <script type="importmap">${JSON.stringify(importMap)}</script>
</head>
<body></body>
</html>`;

const stubModules = {
  '/lit-helper.js': 'export const lll = (key) => key;',
  '/ckeditor-editor-classic.js': 'export class ClassicEditor {}',
  '/init-ckeditor-instance.js': `
    export async function initCKEditorInstance(options, element, wrapper) {
      wrapper.setAttribute('contenteditable', 'true');
      return {
        ui: {getEditableElement: () => wrapper},
        editing: {view: {document: {getRoot: () => ({})}}},
        model: {document: {on() {}}},
        getData: () => wrapper.innerHTML,
        setData() {},
      };
    }`,
};

let server;
let browser;
let baseUrl;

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
 * @param {string} url
 * @returns {Promise<{type: string, body: string}|null>}
 */
async function resolveRequest(url) {
  const path = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  if (path === '/') {
    return {type: 'text/html', body: pageHtml};
  }
  if (path in stubModules) {
    return {type: 'text/javascript', body: stubModules[path]};
  }
  if (path.startsWith('/visual-editor/')) {
    // modules of this extension are imported without file extension
    const modulePath = path.slice('/visual-editor/'.length);
    const body = await readFileBelow(javaScriptRoot, extname(modulePath) === '' ? modulePath + '.js' : modulePath);
    return body === null ? null : {type: 'text/javascript', body};
  }
  if (path.startsWith('/node_modules/')) {
    const body = await readFileBelow(nodeModulesRoot, path.slice('/node_modules/'.length));
    return body === null ? null : {type: 'text/javascript', body};
  }

  return null;
}

before(async () => {
  server = createServer(async (request, response) => {
    const resource = await resolveRequest(request.url);
    if (resource === null) {
      response.writeHead(404);
      response.end();
      return;
    }

    response.writeHead(200, {'Content-Type': resource.type});
    response.end(resource.body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
});

/**
 * @returns {Promise<{page: import('playwright').Page, pageErrors: Error[]}>}
 */
async function openLinkedRichText() {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error));
  await page.goto(baseUrl);
  await page.evaluate(() => {
    document.body.innerHTML = '<div><a id="link" href="#followed">'
      + '<ve-editable-rich-text table="tt_content" uid="1" field="bodytext" name="bodytext"><p>Link text</p></ve-editable-rich-text>'
      + '</a></div><div id="elsewhere">Elsewhere</div>';
  });
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-editable-rich-text'));
  await page.waitForFunction(() => document.querySelector('ve-editable-rich-text').editableElement);
  return {page, pageErrors};
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<string>}
 */
async function getLocationHash(page) {
  return page.evaluate(() => location.hash);
}

test('ve-editable-rich-text inside a link starts editing on left click instead of following the link', async () => {
  const {page, pageErrors} = await openLinkedRichText();

  await page.locator('ve-editable-rich-text p').click();

  assert.equal(await getLocationHash(page), '');
  assert.equal(await page.evaluate(() => document.activeElement.closest('ve-editable-rich-text') !== null), true);
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-rich-text inside a link follows the link on Ctrl click', async () => {
  const {page, pageErrors} = await openLinkedRichText();

  await page.locator('ve-editable-rich-text p').click({modifiers: ['Control']});

  assert.equal(await getLocationHash(page), '#followed');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-rich-text inside a link follows the link on Cmd click', async () => {
  const {page, pageErrors} = await openLinkedRichText();

  await page.locator('ve-editable-rich-text p').click({modifiers: ['Meta']});

  assert.equal(await getLocationHash(page), '#followed');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-rich-text inside a link follows the link on middle click', async () => {
  const {page, pageErrors} = await openLinkedRichText();

  await page.locator('ve-editable-rich-text p').click({button: 'middle'});

  assert.equal(await getLocationHash(page), '#followed');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-rich-text inside a link does not follow the link on Ctrl right click', async () => {
  const {page, pageErrors} = await openLinkedRichText();

  await page.locator('ve-editable-rich-text p').click({button: 'right', modifiers: ['Control']});

  assert.equal(await getLocationHash(page), '');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-rich-text restores the link when the pointer leaves the field', async () => {
  const {page, pageErrors} = await openLinkedRichText();

  await page.locator('ve-editable-rich-text p').hover();
  assert.equal(await page.locator('#link').getAttribute('href'), null);

  await page.locator('#elsewhere').hover();
  assert.equal(await page.locator('#link').getAttribute('href'), baseUrl + '#followed');
  assert.deepEqual(pageErrors, []);
  await page.close();
});
