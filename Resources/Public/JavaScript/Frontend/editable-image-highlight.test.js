import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Applies the edit cues of editable.css to an editable image in Chromium, because only a browser
 * knows which focus is visible.
 */

const editableCss = await readFile(new URL('../../Css/editable.css', import.meta.url), 'utf8');

const imageSource = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="gray"/></svg>',
);

const javaScriptRoot = fileURLToPath(new URL('../', import.meta.url));

const importMap = {
  imports: {
    '@typo3/core/lit-helper.js': '/lit-helper.js',
    '@typo3/visual-editor/': '/visual-editor/',
  },
};

// the labels are not part of the test, so lll() returns the label key
const litHelperSource = 'export const lll = (key) => key;';

const veedit = JSON.stringify({editUrl: '/edit'}).replaceAll('"', '&quot;');

/**
 * @param {string} imageStyle
 * @returns {string}
 */
function pageHtml(imageStyle) {
  return `<!doctype html>
<html lang="en">
<head>
  <script type="importmap">${JSON.stringify(importMap)}</script>
  <style>${editableCss}</style>
  <style>*, *::before, *::after {transition: none !important;}</style>
</head>
<body>
  <button id="before">before</button>
  <figure id="frame" style="position: relative; margin: 50px;">
    <img id="image" data-veedit="${veedit}" width="200" height="100" src="${imageSource}" alt="" style="${imageStyle}">
  </figure>
  <div id="empty" style="height: 200px;"></div>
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
 * @param {string} imageStyle
 * @returns {Promise<{contentType: string, body: string}|null>}
 */
async function resolvePath(path, imageStyle) {
  if (path === '/') {
    return {contentType: 'text/html', body: pageHtml(imageStyle)};
  }
  if (path === '/lit-helper.js') {
    return {contentType: 'text/javascript', body: litHelperSource};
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
 * @param {string} imageStyle
 * @returns {Promise<import('playwright').Page>}
 */
async function openPage(imageStyle = '') {
  const page = await browser.newPage({viewport: {width: 800, height: 600}});
  await page.route('http://image.test/**', async (route) => {
    const resource = await resolvePath(new URL(route.request().url()).pathname, imageStyle);
    if (resource === null) {
      return route.fulfill({status: 404});
    }
    return route.fulfill(resource);
  });
  await page.goto('http://image.test/');
  await page.evaluate(async () => {
    const {initializeImageHandling} = await import('@typo3/visual-editor/Frontend/initialize-image-handling');
    initializeImageHandling();
  });
  return page;
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{focused: boolean, outlineColor: string, tintOpacity: string, pencilOpacity: string}>}
 */
async function getHighlight(page) {
  return page.evaluate(() => {
    const image = document.getElementById('image');
    const highlight = document.querySelector('ve-image-highlight');
    return {
      focused: document.activeElement === image,
      outlineColor: getComputedStyle(image).outlineColor,
      tintOpacity: getComputedStyle(highlight, '::before').opacity,
      pencilOpacity: getComputedStyle(highlight, '::after').opacity,
    };
  });
}

const noHighlight = {focused: true, outlineColor: 'rgba(0, 0, 0, 0)', tintOpacity: '0', pencilOpacity: '0'};
const focusHighlight = {focused: true, outlineColor: 'rgb(84, 50, 254)', tintOpacity: '1', pencilOpacity: '1'};

test('an editable image shows no focus highlight after a click when the mouse leaves it', async () => {
  const page = await openPage();

  await page.click('#image');
  await page.mouse.move(5, 590);

  assert.deepEqual(await getHighlight(page), noHighlight);
  await page.close();
});

test('an editable image shows no focus highlight when a script gives the focus back after a click', async () => {
  const page = await openPage();

  // like the edit sidebar of TYPO3, which gives the focus back to the image when it closes
  await page.click('#image');
  await page.click('#empty');
  await page.evaluate(() => document.getElementById('image').focus());

  assert.deepEqual(await getHighlight(page), noHighlight);
  await page.close();
});

test('an editable image shows the focus highlight when the keyboard moves the focus to it', async () => {
  const page = await openPage();

  await page.focus('#before');
  await page.keyboard.press('Tab');

  assert.deepEqual(await getHighlight(page), focusHighlight);
  await page.close();
});

test('an editable image with round corners shows a highlight with the same corners', async () => {
  const page = await openPage('border-radius: 50%;');

  await page.hover('#image');

  const corners = await page.evaluate(() => getComputedStyle(document.querySelector('ve-image-highlight'), '::before').borderRadius);
  assert.equal(corners, '50%');
  await page.close();
});

// like Bootstrap .ratio, which keeps the height with the ::before of the parent, and a hero with a dark ::before
const imagesInParentsWithPseudoElements = `
  <style>
    .ratio {position: relative; width: 400px;}
    .ratio::before {display: block; padding-top: 56.25%; content: "";}
    .ratio > img {position: absolute; top: 0; left: 0; width: 100%; height: 100%;}
    .hero {position: relative; width: 400px;}
    .hero::after {content: ""; position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); pointer-events: none;}
  </style>
  <div class="ratio" id="ratio"><img id="ratioImage" data-veedit="${veedit}" src="${imageSource}" alt=""></div>
  <div class="hero" id="hero"><img id="heroImage" data-veedit="${veedit}" width="400" height="200" src="${imageSource}" alt="" style="display: block;"></div>`;

test('an editable image does not change the ::before and ::after of its parent', async () => {
  const page = await openPage();
  await page.evaluate((html) => {
    document.body.insertAdjacentHTML('beforeend', html);
  }, imagesInParentsWithPseudoElements);

  await page.hover('#heroImage');

  const parents = await page.evaluate(() => ({
    ratioHeight: document.getElementById('ratio').getBoundingClientRect().height,
    heroOverlay: getComputedStyle(document.getElementById('hero'), '::after').backgroundColor,
  }));
  assert.deepEqual(parents, {ratioHeight: 225, heroOverlay: 'rgba(0, 0, 0, 0.5)'});
  await page.close();
});

test('the highlight lies over the image under the mouse when two editable images have the same parent', async () => {
  const page = await openPage();
  await page.evaluate((html) => {
    document.getElementById('frame').insertAdjacentHTML('beforeend', html);
  }, `<img id="second" data-veedit="${veedit}" width="200" height="100" src="${imageSource}" alt="">`);
  await page.evaluate(async () => {
    const {initializeImageHandling} = await import('@typo3/visual-editor/Frontend/initialize-image-handling');
    initializeImageHandling();
  });

  await page.hover('#image');

  const rects = await page.evaluate(() => [document.getElementById('image'), document.querySelector('ve-image-highlight')]
    .map(element => JSON.stringify(element.getBoundingClientRect())));
  assert.equal(rects[1], rects[0]);
  await page.close();
});

test('the highlight lies over an image in a fixed header after the page scrolls', async () => {
  const page = await openPage();
  // the mouse starts at the top left corner, where the header comes, and the logo would get the pointer before its listener
  await page.mouse.move(790, 590);
  await page.evaluate((html) => {
    document.body.insertAdjacentHTML('beforeend', html);
  }, `<header style="position: fixed; top: 0; left: 0; right: 0;"><img id="logo" data-veedit="${veedit}" width="200" height="50" src="${imageSource}" alt=""></header>
    <div style="height: 3000px;"></div>`);
  await page.evaluate(async () => {
    const {initializeImageHandling} = await import('@typo3/visual-editor/Frontend/initialize-image-handling');
    initializeImageHandling();
  });

  await page.evaluate(() => window.scrollTo(0, 400));
  await page.hover('#logo');

  const rects = await page.evaluate(() => [document.getElementById('logo'), document.querySelector('ve-image-highlight')]
    .map(element => JSON.stringify(element.getBoundingClientRect())));
  assert.equal(rects[1], rects[0]);
  await page.close();
});

test('the highlight of an image uses the custom properties of the part of the page with the image', async () => {
  const page = await openPage();
  await page.evaluate(() => document.getElementById('frame').style.setProperty('--ve-accent', 'rgb(200, 0, 0)'));

  await page.hover('#image');

  const accent = await page.evaluate(() => getComputedStyle(document.querySelector('ve-image-highlight')).getPropertyValue('--ve-accent').trim());
  assert.equal(accent, 'rgb(200, 0, 0)');
  await page.close();
});
