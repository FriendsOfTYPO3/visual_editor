import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Renders ve-editable-text in a real browser, because the custom element lifecycle
 * (attributeChangedCallback before connectedCallback) can not be reproduced without a DOM.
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

const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <script>window.veInfo = {languageId: 0, allowedOrigins: []};</script>
  <script type="importmap">${JSON.stringify(importMap)}</script>
</head>
<body></body>
</html>`;

// the labels are not part of the test, so lll() returns the label key
const litHelperSource = 'export const lll = (key) => key;';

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
  if (path === '/lit-helper.js') {
    return {type: 'text/javascript', body: litHelperSource};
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
 * @param {string} id
 * @param {string} value
 * @param {Record<string, any>} validation
 * @returns {string}
 */
function editableText(id, value, validation) {
  return `<p><ve-editable-text id="${id}" table="tt_content" uid="1" field="${id}" name="${id}" value="${value}"`
    + ` validation='${JSON.stringify(validation)}'>${value}</ve-editable-text></p>`;
}

const requiredAndEmpty = editableText('required', '', {required: true, allowNewlines: false});
const requiredAndFilled = editableText('filled', 'Header', {required: true, allowNewlines: false});

/**
 * @returns {Promise<{page: import('playwright').Page, pageErrors: Error[]}>}
 */
async function openPage() {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error));
  await page.goto(baseUrl);
  return {page, pageErrors};
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<void>}
 */
async function defineEditableText(page) {
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-editable-text'));
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<Array<{id: string, validationType: string, invalid: boolean, validationErrors: string[]}>>}
 */
async function getEditableTextStates(page) {
  return page.evaluate(async () => {
    const elements = [...document.querySelectorAll('ve-editable-text')];
    await Promise.all(elements.map(element => element.updateComplete));
    return elements.map(element => ({
      id: element.id,
      validationType: typeof element.validation,
      invalid: element.invalid,
      validationErrors: element.validationErrors,
    }));
  });
}

const expectedStates = [
  {id: 'required', validationType: 'object', invalid: true, validationErrors: ['validation.required']},
  {id: 'filled', validationType: 'object', invalid: false, validationErrors: []},
];

test('ve-editable-text parses the validation attribute of upgraded elements', async () => {
  const {page, pageErrors} = await openPage();
  // the elements exist before the module is loaded, like in the frontend of TYPO3
  await page.evaluate(html => document.body.innerHTML = html, requiredAndEmpty + requiredAndFilled);
  await defineEditableText(page);

  assert.deepEqual(await getEditableTextStates(page), expectedStates);
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text parses the validation attribute of elements inserted after the definition', async () => {
  const {page, pageErrors} = await openPage();
  await defineEditableText(page);
  await page.evaluate(html => document.body.innerHTML = html, requiredAndEmpty + requiredAndFilled);

  assert.deepEqual(await getEditableTextStates(page), expectedStates);
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text parses the validation attribute of elements created with createElement', async () => {
  const {page, pageErrors} = await openPage();
  await defineEditableText(page);
  await page.evaluate(() => {
    for (const [id, value] of [['required', ''], ['filled', 'Header']]) {
      const element = document.createElement('ve-editable-text');
      element.id = id;
      element.setAttribute('table', 'tt_content');
      element.setAttribute('uid', '1');
      element.setAttribute('field', id);
      element.setAttribute('value', value);
      element.setAttribute('validation', JSON.stringify({required: true, allowNewlines: false}));
      const paragraph = document.createElement('p');
      paragraph.append(element);
      document.body.append(paragraph);
    }
  });

  assert.deepEqual(await getEditableTextStates(page), expectedStates);
  assert.deepEqual(pageErrors, []);
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<Record<string, any>>}
 */
async function getStoredData(page) {
  return page.evaluate(async () => {
    const {dataHandlerStore} = await import('@typo3/visual-editor/Frontend/stores/data-handler-store');
    return dataHandlerStore.data;
  });
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<Record<string, string>>}
 */
async function getSlotTexts(page) {
  return page.evaluate(() => Object.fromEntries(
    [...document.querySelectorAll('ve-editable-text')].map(element => [element.id, element.shadowRoot.querySelector('.slot').innerText]),
  ));
}

// values which violate the TCA, e.g. because the TCA became stricter after they were saved
const legacyValues = editableText('trim', ' Foo ', {eval: ['trim']})
  + editableText('min', 'ab', {min: 3})
  + editableText('upper', 'abc', {eval: ['upper']})
  + editableText('max', 'abcdefgh', {max: 5});

test('ve-editable-text keeps untouched values when the field loses focus', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, legacyValues);
  await defineEditableText(page);
  await getEditableTextStates(page);

  for (const id of ['trim', 'min', 'upper', 'max']) {
    await page.locator(`#${id} .slot`).focus();
    await page.locator(`#${id} .slot`).blur();
  }

  assert.deepEqual(await getStoredData(page), {});
  assert.deepEqual(await getSlotTexts(page), {trim: ' Foo ', min: 'ab', upper: 'abc', max: 'abcdefgh'});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text normalizes changed values when the field loses focus', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, legacyValues);
  await defineEditableText(page);
  await getEditableTextStates(page);

  await page.locator('#upper .slot').selectText();
  await page.keyboard.type('new');
  await page.locator('#upper .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {upper: 'NEW'}}});
  assert.equal((await getSlotTexts(page)).upper, 'NEW');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<void>}
 */
async function renderMovableLegacyValues(page) {
  await page.evaluate(html => document.body.innerHTML = `<div id="source">${html}</div><div id="target"></div>`, legacyValues);
  await defineEditableText(page);
  await getEditableTextStates(page);
}

/**
 * Moving a content element (drag and drop) disconnects and reconnects the editable texts inside.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<void>}
 */
async function moveEditableTexts(page) {
  await page.evaluate(() => {
    const target = document.getElementById('target');
    for (const paragraph of [...document.getElementById('source').children]) {
      target.insertBefore(paragraph, null);
    }
  });
}

test('ve-editable-text keeps untouched values when the element is moved in the DOM', async () => {
  const {page, pageErrors} = await openPage();
  await renderMovableLegacyValues(page);

  await moveEditableTexts(page);
  const states = await getEditableTextStates(page);

  assert.deepEqual(await getStoredData(page), {});
  assert.deepEqual(await getSlotTexts(page), {trim: ' Foo ', min: 'ab', upper: 'abc', max: 'abcdefgh'});
  assert.deepEqual(states.map(state => state.validationType), ['object', 'object', 'object', 'object']);
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text keeps unsaved changes when the element is moved in the DOM', async () => {
  const {page, pageErrors} = await openPage();
  await renderMovableLegacyValues(page);

  await page.locator('#upper .slot').selectText();
  await page.keyboard.type('new');
  await page.locator('#upper .slot').blur();
  await moveEditableTexts(page);
  await getEditableTextStates(page);

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {upper: 'NEW'}}});
  assert.deepEqual(await getSlotTexts(page), {trim: ' Foo ', min: 'ab', upper: 'NEW', max: 'abcdefgh'});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text resets to the initial value after the element is moved in the DOM', async () => {
  const {page, pageErrors} = await openPage();
  await renderMovableLegacyValues(page);

  await page.locator('#upper .slot').selectText();
  await page.keyboard.type('new');
  await page.locator('#upper .slot').blur();
  await moveEditableTexts(page);
  await getEditableTextStates(page);
  // ve-reset-button is not defined on this page, so it has no size to click on
  await page.evaluate(() => document.getElementById('upper').shadowRoot.querySelector('ve-reset-button').click());
  await getEditableTextStates(page);

  assert.deepEqual(await getStoredData(page), {});
  assert.deepEqual(await getSlotTexts(page), {trim: ' Foo ', min: 'ab', upper: 'abc', max: 'abcdefgh'});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

/**
 * @returns {Promise<{page: import('playwright').Page, pageErrors: Error[]}>}
 */
async function openLinkedText() {
  const {page, pageErrors} = await openPage();
  await page.evaluate(() => {
    document.body.innerHTML = '<div><a id="link" href="#followed">'
      + '<ve-editable-text id="linked" table="tt_content" uid="1" field="header" name="header" value="Link text"'
      + ` validation='{"required":false,"allowNewlines":false}'>Link text</ve-editable-text>`
      + '</a></div><div id="elsewhere">Elsewhere</div>';
  });
  await defineEditableText(page);
  await page.evaluate(() => document.querySelector('ve-editable-text').updateComplete);
  return {page, pageErrors};
}

test('ve-editable-text inside a link starts editing on left click instead of following the link', async () => {
  const {page, pageErrors} = await openLinkedText();

  await page.locator('ve-editable-text').click();

  assert.equal(await page.evaluate(() => location.hash), '');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text inside a link follows the link on Ctrl click', async () => {
  const {page, pageErrors} = await openLinkedText();

  await page.locator('ve-editable-text').click({modifiers: ['Control']});

  assert.equal(await page.evaluate(() => location.hash), '#followed');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text inside a link follows the link on middle click', async () => {
  const {page, pageErrors} = await openLinkedText();

  await page.locator('ve-editable-text').click({button: 'middle'});

  assert.equal(await page.evaluate(() => location.hash), '#followed');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text inside a link does not follow the link on Ctrl right click', async () => {
  const {page, pageErrors} = await openLinkedText();

  await page.locator('ve-editable-text').click({button: 'right', modifiers: ['Control']});

  assert.equal(await page.evaluate(() => location.hash), '');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text restores the original href when the pointer leaves the field', async () => {
  const {page, pageErrors} = await openLinkedText();

  await page.locator('ve-editable-text').hover();
  assert.equal(await page.locator('#link').getAttribute('href'), null);

  await page.locator('#elsewhere').hover();
  assert.equal(await page.locator('#link').getAttribute('href'), '#followed');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

const transformedValues = `<div style="text-transform: uppercase">${editableText('upperCss', 'Straße', {max: 7})}</div>`
  + `<div style="text-transform: lowercase">${editableText('lowerCss', 'Main ROUTE', {})}</div>`;

/**
 * @returns {Promise<{page: import('playwright').Page, pageErrors: Error[]}>}
 */
async function openTransformedValues() {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, transformedValues);
  await defineEditableText(page);
  await getEditableTextStates(page);
  return {page, pageErrors};
}

/**
 * textContent ignores CSS text-transform, so it shows the text in the DOM
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<Record<string, string>>}
 */
async function getSlotTextContents(page) {
  return page.evaluate(() => Object.fromEntries(
    [...document.querySelectorAll('ve-editable-text')].map(element => [element.id, element.shadowRoot.querySelector('.slot').textContent]),
  ));
}

test('ve-editable-text keeps the original case of text with CSS text-transform when the field loses focus', async () => {
  const {page, pageErrors} = await openTransformedValues();

  for (const id of ['upperCss', 'lowerCss']) {
    await page.locator(`#${id} .slot`).focus();
    await page.locator(`#${id} .slot`).blur();
  }

  assert.deepEqual(await getStoredData(page), {});
  assert.deepEqual(await getSlotTextContents(page), {upperCss: 'Straße', lowerCss: 'Main ROUTE'});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text keeps the original case of text with CSS text-transform on synchronous focus and blur', async () => {
  const {page, pageErrors} = await openTransformedValues();

  await page.evaluate(() => {
    const slot = document.getElementById('upperCss').shadowRoot.querySelector('.slot');
    slot.focus();
    slot.blur();
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  assert.deepEqual(await getStoredData(page), {});
  assert.equal((await getSlotTextContents(page)).upperCss, 'Straße');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text stores typed text in the original case of text with CSS text-transform', async () => {
  const {page, pageErrors} = await openTransformedValues();

  await page.locator('#lowerCss .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.type(' A');
  await page.locator('#lowerCss .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {lowerCss: 'Main ROUTE A'}}});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text checks the maximum length against the original text, not the CSS text-transform', async () => {
  const {page, pageErrors} = await openTransformedValues();

  // "Straße" has 6 characters, with text-transform: uppercase the browser shows "STRASSE" with 7
  await page.locator('#upperCss .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.type('n');
  await page.locator('#upperCss .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {upperCss: 'Straßen'}}});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text shows the original case while editing and the CSS text-transform after editing', async () => {
  const {page, pageErrors} = await openTransformedValues();
  const getTextTransform = () => page.evaluate(
    () => getComputedStyle(document.getElementById('upperCss').shadowRoot.querySelector('.slot')).textTransform,
  );

  assert.equal(await getTextTransform(), 'uppercase');
  await page.locator('#upperCss .slot').focus();
  assert.equal(await getTextTransform(), 'none');
  await page.locator('#upperCss .slot').blur();
  assert.equal(await getTextTransform(), 'uppercase');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text keeps the original case of text with CSS text-transform: capitalize', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, `<div style="text-transform: capitalize">${editableText('capitalized', 'the main route', {})}</div>`);
  await defineEditableText(page);
  await getEditableTextStates(page);

  await page.locator('#capitalized .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.type(' north');
  await page.locator('#capitalized .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {capitalized: 'the main route north'}}});
  assert.equal((await getSlotTextContents(page)).capitalized, 'the main route north');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text inserts typed text at the caret position of the original text', async () => {
  const {page, pageErrors} = await openTransformedValues();

  // with text-transform: uppercase, "ß" is shown as "SS", so the caret offsets of the shown text are different
  await page.locator('#upperCss .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('x');
  await page.locator('#upperCss .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {upperCss: 'Straßxe'}}});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text stores line breaks of text with CSS text-transform', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, `<div style="text-transform: uppercase">${editableText('multiline', 'Straße', {allowNewlines: true}).replace('<ve-editable-text ', '<ve-editable-text allownewlines ')}</div>`);
  await defineEditableText(page);
  await getEditableTextStates(page);

  await page.locator('#multiline .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Weg');
  await page.locator('#multiline .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {multiline: 'Straße\nWeg'}}});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

/**
 * Holds the callbacks of requestAnimationFrame until releaseAnimationFrames() runs them,
 * like a browser that is too busy to render the next frame at once.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<void>}
 */
async function holdAnimationFrames(page) {
  await page.evaluate(() => {
    window.heldAnimationFrames = [];
    window.requestAnimationFrame = callback => window.heldAnimationFrames.push(callback);
  });
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<void>}
 */
async function releaseAnimationFrames(page) {
  await page.evaluate(() => {
    const callbacks = window.heldAnimationFrames.splice(0);
    for (const callback of callbacks) {
      callback(performance.now());
    }
  });
}

test('ve-editable-text keeps a line break that is typed before the next frame after the focus', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, editableText('multiline', 'Straße', {allowNewlines: true}).replace('<ve-editable-text ', '<ve-editable-text allownewlines '));
  await defineEditableText(page);
  await getEditableTextStates(page);
  await holdAnimationFrames(page);

  await page.locator('#multiline .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Enter');
  await releaseAnimationFrames(page);
  await page.keyboard.type('Weg');
  await page.locator('#multiline .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {multiline: 'Straße\nWeg'}}});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text keeps non-breaking spaces of text with CSS text-transform', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, `<div style="text-transform: uppercase">${editableText('nbsp', '10\u00a0km Weg', {})}</div>`);
  await defineEditableText(page);
  await getEditableTextStates(page);

  await page.locator('#nbsp .slot').focus();
  await page.locator('#nbsp .slot').blur();
  assert.deepEqual(await getStoredData(page), {});

  await page.locator('#nbsp .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.type('e');
  await page.locator('#nbsp .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {nbsp: '10\u00a0km Wege'}}});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text shows the original text of a change in another field of the same record field', async () => {
  const {page, pageErrors} = await openPage();
  const upperCopy = editableText('plain', 'Straße', {}).replace('id="plain"', 'id="upperCopy"');
  const markup = editableText('plain', 'Straße', {}) + `<div style="text-transform: uppercase">${upperCopy}</div>`;
  await page.evaluate(html => document.body.innerHTML = html, markup);
  await defineEditableText(page);
  await getEditableTextStates(page);

  await page.locator('#plain .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.type('n');
  await page.locator('#plain .slot').blur();
  await getEditableTextStates(page);

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {plain: 'Straßen'}}});
  assert.deepEqual(await getSlotTextContents(page), {plain: 'Straßen', upperCopy: 'Straßen'});
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text resets text with CSS text-transform to the original initial value', async () => {
  const {page, pageErrors} = await openTransformedValues();

  await page.locator('#upperCss .slot').selectText();
  await page.keyboard.type('Gasse');
  await page.locator('#upperCss .slot').blur();
  assert.deepEqual(await getStoredData(page), {tt_content: {1: {upperCss: 'Gasse'}}});

  // ve-reset-button is not defined on this page, so it has no size to click on
  await page.evaluate(() => document.getElementById('upperCss').shadowRoot.querySelector('ve-reset-button').click());
  await getEditableTextStates(page);

  assert.deepEqual(await getStoredData(page), {});
  assert.equal((await getSlotTextContents(page)).upperCss, 'Straße');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text does not accept typed characters beyond the maximum length', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, editableText('short', 'abc', {max: 5}));
  await defineEditableText(page);
  await getEditableTextStates(page);

  await page.locator('#short .slot').focus();
  await page.keyboard.press('End');
  await page.keyboard.type('defg');
  await page.locator('#short .slot').blur();

  assert.deepEqual(await getStoredData(page), {tt_content: {1: {short: 'abcde'}}});
  assert.equal((await getSlotTextContents(page)).short, 'abcde');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ve-editable-text shows the CSS text-transform again after the focused element is moved in the DOM', async () => {
  const {page, pageErrors} = await openPage();
  await page.evaluate(html => document.body.innerHTML = html, `<div id="source" style="text-transform: uppercase">${editableText('moved', 'Straße', {})}</div><div id="target" style="text-transform: uppercase"></div>`);
  await defineEditableText(page);
  await getEditableTextStates(page);

  await page.locator('#moved .slot').focus();
  await page.evaluate(() => document.getElementById('target').append(document.querySelector('#source > p')));
  await getEditableTextStates(page);

  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('moved').shadowRoot.querySelector('.slot')).textTransform), 'uppercase');
  assert.deepEqual(await getStoredData(page), {});
  assert.deepEqual(pageErrors, []);
  await page.close();
});
