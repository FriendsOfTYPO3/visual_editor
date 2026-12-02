import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

/**
 * Applies the edit cues of editable.css to an editable image in Chromium, because only a browser
 * knows which focus is visible.
 */

const editableCss = await readFile(new URL('../../Css/editable.css', import.meta.url), 'utf8');

const imageSource = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="gray"/></svg>',
);

const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <style>${editableCss}</style>
  <style>*, *::before, *::after {transition: none !important;}</style>
</head>
<body>
  <button id="before">before</button>
  <figure id="frame" style="position: relative; margin: 50px;">
    <img id="image" data-veedit="1" role="button" tabindex="0" width="200" height="100" src="${imageSource}" alt="">
  </figure>
  <div id="empty" style="height: 200px;"></div>
</body>
</html>`;

let browser;

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
});

/**
 * @returns {Promise<import('playwright').Page>}
 */
async function openPage() {
  const page = await browser.newPage({viewport: {width: 800, height: 600}});
  await page.setContent(pageHtml);
  return page;
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{focused: boolean, outlineColor: string, tintOpacity: string, pencilOpacity: string}>}
 */
async function getHighlight(page) {
  return page.evaluate(() => {
    const image = document.getElementById('image');
    const frame = document.getElementById('frame');
    return {
      focused: document.activeElement === image,
      outlineColor: getComputedStyle(image).outlineColor,
      tintOpacity: getComputedStyle(frame, '::before').opacity,
      pencilOpacity: getComputedStyle(frame, '::after').opacity,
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
