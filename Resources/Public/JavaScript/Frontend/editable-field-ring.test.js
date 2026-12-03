import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Draws the hover ring of the editable fields in Chromium on a display with a scale of 125 %,
 * because only the browser knows how it rounds each edge to the pixels of the screen.
 */

const javaScriptRoot = fileURLToPath(new URL('../', import.meta.url));
const nodeModulesRoot = fileURLToPath(new URL('../../../../node_modules/', import.meta.url));
const editableCss = await readFile(new URL('../../Css/editable.css', import.meta.url), 'utf8');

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

// at a scale of 125 %, one CSS pixel covers 1.25 pixels of the screen, and 0.1px is not on a pixel of the screen
// the rich text field is static markup, because only editable.css draws its ring
const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <script>window.veInfo = {languageId: 0, allowedOrigins: []};</script>
  <script type="importmap">${JSON.stringify(importMap)}</script>
  <style>${editableCss}</style>
  <style>*, *::before, *::after {transition: none !important;} body {margin: 0; font: 16px/1.5 sans-serif;}</style>
</head>
<body>
  <div style="height: 73.1px;"></div>
  <div style="margin: 0 47.1px;">
    <h2 style="margin: 0 0 20px;"><ve-editable-text id="text" name="header" table="tt_content" uid="1" class="ve-block" value="Header">Header</ve-editable-text></h2>
    <p><ve-editable-text id="invalid" name="bodytext" table="tt_content" uid="1" field="bodytext" value="" validation='{"required": true}'></ve-editable-text></p>
    <ve-editable-rich-text id="richText" style="display: block;"><div class="ck-content" contenteditable="true" style="padding: 4px;"><p style="margin: 0;">Text</p></div></ve-editable-rich-text>
  </div>
</body>
</html>`;

// the labels are not part of the test, so lll() returns the label key
const litHelperSource = 'export const lll = (key) => key;';

let browser;

before(async () => {
  browser = await chromium.launch({args: ['--force-device-scale-factor=1.25', '--window-size=800,600']});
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
  // a viewport would replace the scale of the display
  const page = await browser.newPage({viewport: null});
  await page.route('http://field-ring.test/**', async (route) => {
    const resource = await resolvePath(decodeURIComponent(new URL(route.request().url()).pathname));
    if (resource === null) {
      return route.fulfill({status: 404});
    }
    return route.fulfill(resource);
  });
  await page.goto('http://field-ring.test/');
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-editable-text'));
  return page;
}

/**
 * Returns how many rows or columns of screen pixels the ring paints on each edge of the field.
 *
 * @param {import('playwright').Page} page
 * @param {string} id
 * @returns {Promise<{top: number, right: number, bottom: number, left: number}>}
 */
async function getEdgeWidthsOfRing(page, id) {
  const field = await page.evaluate(async (id) => {
    const element = document.getElementById(id);
    // the style above does not stop the transitions in the shadow DOM of ve-editable-text
    await Promise.all((element.shadowRoot?.getAnimations() ?? []).map(animation => animation.finished));
    const rect = (element.shadowRoot?.querySelector('.slot') ?? element.querySelector('.ck-content')).getBoundingClientRect();
    const scale = window.devicePixelRatio;
    return {
      top: Math.round(rect.top * scale),
      right: Math.round(rect.right * scale),
      bottom: Math.round(rect.bottom * scale),
      left: Math.round(rect.left * scale),
    };
  }, id);
  const screenshot = await page.screenshot({scale: 'device'});
  return page.evaluate(async ({source, field}) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;

    // the page and the tint of the field are light, the dashes of the ring have the accent color
    const isPainted = (x, y) => pixels[(y * image.width + x) * 4] < 200;
    const isRowPainted = (y) => {
      for (let x = field.left + 10; x < field.right - 10; x++) {
        if (isPainted(x, y)) {
          return true;
        }
      }
      return false;
    };
    const isColumnPainted = (x) => {
      for (let y = field.top + 10; y < field.bottom - 10; y++) {
        if (isPainted(x, y)) {
          return true;
        }
      }
      return false;
    };
    const countPaintedLines = (edge, isLinePainted) => {
      let count = 0;
      for (let line = edge - 3; line <= edge + 3; line++) {
        if (isLinePainted(line)) {
          count++;
        }
      }
      return count;
    };

    return {
      top: countPaintedLines(field.top, isRowPainted),
      right: countPaintedLines(field.right, isColumnPainted),
      bottom: countPaintedLines(field.bottom, isRowPainted),
      left: countPaintedLines(field.left, isColumnPainted),
    };
  }, {source: 'data:image/png;base64,' + screenshot.toString('base64'), field});
}

test('the hover ring of ve-editable-text has edges with the same width on a display with a scale of 125 %', async () => {
  const page = await openPage();

  await page.hover('#text');

  assert.deepEqual(await getEdgeWidthsOfRing(page, 'text'), {top: 2, right: 2, bottom: 2, left: 2});
  await page.close();
});

test('the hover ring of ve-editable-rich-text has edges with the same width on a display with a scale of 125 %', async () => {
  const page = await openPage();

  await page.hover('#richText .ck-content');

  assert.deepEqual(await getEdgeWidthsOfRing(page, 'richText'), {top: 2, right: 2, bottom: 2, left: 2});
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @param {string} id
 * @returns {Promise<{focused: boolean, outlineOffset: string, outlineWidth: string, borderRadius: string}>}
 */
async function getRingGeometry(page, id) {
  return page.evaluate(async (id) => {
    const element = document.getElementById(id);
    const field = element.shadowRoot?.querySelector('.slot') ?? element.querySelector('.ck-content');
    await Promise.all((element.shadowRoot?.getAnimations() ?? []).map(animation => animation.finished));
    const style = getComputedStyle(field);
    return {focused: field.matches(':focus'), outlineOffset: style.outlineOffset, outlineWidth: style.outlineWidth, borderRadius: style.borderRadius};
  }, id);
}

for (const [id, selector] of [['text', '#text'], ['richText', '#richText .ck-content']]) {
  test(`the hover ring of #${id} has the corners of its focus ring`, async () => {
    const page = await openPage();

    await page.hover(selector);
    const hover = await getRingGeometry(page, id);
    await page.evaluate((id) => {
      const element = document.getElementById(id);
      (element.shadowRoot?.querySelector('.slot') ?? element.querySelector('.ck-content')).focus();
    }, id);
    const focus = await getRingGeometry(page, id);

    assert.deepEqual({...hover, focused: true}, focus);
    await page.close();
  });
}

test('the hover ring of an invalid ve-editable-text keeps the color of the error', async () => {
  const page = await openPage();

  await page.hover('#invalid');
  const outlineColor = await page.evaluate(async () => {
    const element = document.getElementById('invalid');
    await element.updateComplete;
    await Promise.all(element.shadowRoot.getAnimations().map(animation => animation.finished));
    return getComputedStyle(element.shadowRoot.querySelector('.slot')).outlineColor;
  });

  assert.equal(outlineColor, 'rgb(164, 0, 0)');
  await page.close();
});
