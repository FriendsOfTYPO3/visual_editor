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
// the defaults of the colors of the frame and the action bar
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
    '@typo3/backend/modal.js': '/modal.js',
    '@typo3/backend/severity.js': '/severity.js',
    '@typo3/visual-editor/': '/visual-editor/',
  },
};

const imageSource = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="gray"/></svg>',
);

const textAndImage = `
  <button id="before">before</button>
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Text &amp; Images" canModifyRecord style="display: block; margin: 50px;">
    <p id="text" contenteditable="true">Text</p>
    <img id="image" data-veedit="1" role="button" tabindex="0" width="200" height="100" src="${imageSource}" alt="">
  </ve-content-element>
  <div id="outside" style="height: 200px;"></div>`;

// like the header of a site, which lies over the top of a hero image
// two children, because ve-content-element replaces a single child with itself
const imageBelowHeader = `
  <header style="position: absolute; top: 0; left: 0; right: 0; height: 80px; z-index: 100; background: rgb(255, 0, 0);"></header>
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Hero" canModifyRecord style="display: block; margin: 50px;">
    <img id="image" data-veedit="1" role="button" tabindex="0" width="600" height="300" src="${imageSource}" alt="" style="display: block;">
    <p>Hero</p>
  </ve-content-element>`;

// the delete button removes the element from its content area, like on a page
const elementInContentArea = `
  <ve-content-area id="area" colPos="0" columnName="Main">
    <ve-content-element id="element" table="tt_content" uid="1" elementName="Text" canModifyRecord style="display: block; margin: 50px;">
      <p>Text</p>
    </ve-content-element>
  </ve-content-area>`;

/**
 * @param {string} body
 * @returns {string}
 */
function pageHtml(body) {
  return `<!doctype html>
<html lang="en">
<head>
  <script>window.veInfo = {languageId: 0, allowedOrigins: [], editContentUrl: '/edit/__TABLE__/__UID__', newContentUrl: '/new'};</script>
  <script type="importmap">${JSON.stringify(importMap)}</script>
  <style>${editableCss}</style>
  <style>body {margin: 0;}</style>
</head>
<body>${body}</body>
</html>`;
}

// the labels are not part of the test, so lll() returns the label key
const litHelperSource = 'export const lll = (key) => key;';

// the modal of the TYPO3 backend is not part of the test: a plain element with the same API takes its place
const modalSource = `export default {
  confirm(title, content, severity, buttons) {
    const modal = document.createElement('div');
    modal.className = 'test-modal';
    modal.dataset.title = title;
    modal.dataset.severity = severity;
    modal.append(Object.assign(document.createElement('p'), {textContent: content}));
    modal.hideModal = () => {
      modal.remove();
      modal.dispatchEvent(new Event('typo3-modal-hidden'));
    };
    for (const button of buttons) {
      const element = Object.assign(document.createElement('button'), {textContent: button.text, className: button.btnClass});
      element.addEventListener('click', (event) => button.trigger(event, modal));
      modal.append(element);
    }
    document.body.append(modal);
    return modal;
  },
};`;
const severitySource = 'export default {warning: 1};';

// at a scale of 125 %, one CSS pixel covers 1.25 pixels of the screen, and 0.4px is not on a pixel of the screen
const textAtFractionalPosition = `
  <div style="height: 73.4px;"></div>
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Text" canModifyRecord style="display: block; margin: 0 47.3px; padding: 10px 0;">
    <ve-editable-text id="text" style="display: block;">Text of the content element</ve-editable-text>
    <p style="margin: 20px 0 0;">Not editable</p>
  </ve-content-element>`;

let browser;
let scaledBrowser;

before(async () => {
  browser = await chromium.launch();
  scaledBrowser = await chromium.launch({args: ['--force-device-scale-factor=1.25', '--window-size=800,600']});
});

after(async () => {
  await browser?.close();
  await scaledBrowser?.close();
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
 * @param {string} body
 * @returns {Promise<{contentType: string, body: string}|null>}
 */
async function resolvePath(path, body) {
  if (path === '/') {
    return {contentType: 'text/html', body: pageHtml(body)};
  }
  if (path === '/lit-helper.js') {
    return {contentType: 'text/javascript', body: litHelperSource};
  }
  if (path === '/modal.js') {
    return {contentType: 'text/javascript', body: modalSource};
  }
  if (path === '/severity.js') {
    return {contentType: 'text/javascript', body: severitySource};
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
 * @param {string} body
 * @returns {Promise<import('playwright').Page>}
 */
async function openPage(body = textAndImage) {
  return openPageIn(await browser.newPage({viewport: {width: 800, height: 600}}), body);
}

/**
 * Opens the page on a display with a scale of 125 %.
 *
 * @param {string} body
 * @returns {Promise<import('playwright').Page>}
 */
async function openScaledPage(body) {
  // a viewport would replace the scale of the display
  return openPageIn(await scaledBrowser.newPage({viewport: null}), body);
}

/**
 * @param {import('playwright').Page} page
 * @param {string} body
 * @returns {Promise<import('playwright').Page>}
 */
async function openPageIn(page, body) {
  await page.route('http://content-element.test/**', async (route) => {
    const resource = await resolvePath(decodeURIComponent(new URL(route.request().url()).pathname), body);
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

/**
 * Returns the colors of the screen along a row of pixels.
 *
 * @param {import('playwright').Page} page
 * @param {{x: number, y: number, width: number}} row
 * @returns {Promise<string[]>}
 */
async function getColorsOfRow(page, row) {
  const screenshot = await page.screenshot({clip: {...row, height: 1}});
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, 1).data;
    const colors = [];
    for (let index = 0; index < pixels.length; index += 4) {
      colors.push(`rgb(${pixels[index]}, ${pixels[index + 1]}, ${pixels[index + 2]})`);
    }
    return colors;
  }, 'data:image/png;base64,' + screenshot.toString('base64'));
}

/**
 * Returns the colors of the screen along the top edge of the frame, right of the action bar.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<string[]>}
 */
async function getColorsOnTopEdgeOfFrame(page) {
  const frame = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    const rect = element.shadowRoot.querySelector('.frame').getBoundingClientRect();
    return {top: Math.round(rect.top), right: Math.round(rect.right)};
  });
  return getColorsOfRow(page, {x: frame.right - 40, y: frame.top, width: 24});
}

test('ve-content-element draws its frame over a header of the site', async () => {
  const page = await openPage(imageBelowHeader);

  await page.hover('#image', {position: {x: 300, y: 200}});
  const colors = await getColorsOnTopEdgeOfFrame(page);

  assert.notDeepEqual(colors, colors.map(() => 'rgb(255, 0, 0)'));
  await page.close();
});

/**
 * Returns how many rows or columns of screen pixels the frame paints on each edge.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<{top: number, right: number, bottom: number, left: number}>}
 */
async function getEdgeWidthsOfFrame(page) {
  const frame = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    const rect = element.shadowRoot.querySelector('.frame').getBoundingClientRect();
    const scale = window.devicePixelRatio;
    return {
      top: Math.round(rect.top * scale),
      right: Math.round(rect.right * scale),
      bottom: Math.round(rect.bottom * scale),
      left: Math.round(rect.left * scale),
    };
  });
  const screenshot = await page.screenshot({scale: 'device'});
  return page.evaluate(async ({source, frame}) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;

    // the page is white, and the frame paints a part of each line with the accent color
    const isPainted = (x, y) => pixels[(y * image.width + x) * 4] < 240;
    // right of the action bar, which sits on the top edge
    const isRowPainted = (y) => {
      for (let x = Math.round((frame.left + frame.right) / 2); x < frame.right - 20; x++) {
        if (isPainted(x, y)) {
          return true;
        }
      }
      return false;
    };
    const isColumnPainted = (x) => {
      for (let y = frame.top + 20; y < frame.bottom - 20; y++) {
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
      top: countPaintedLines(frame.top, isRowPainted),
      right: countPaintedLines(frame.right, isColumnPainted),
      bottom: countPaintedLines(frame.bottom, isRowPainted),
      left: countPaintedLines(frame.left, isColumnPainted),
    };
  }, {source: 'data:image/png;base64,' + screenshot.toString('base64'), frame});
}

test('ve-content-element draws all edges of its frame with the same width on a display with a scale of 125 %', async () => {
  const page = await openScaledPage(textAtFractionalPosition);

  await page.hover('#text');

  assert.deepEqual(await getEdgeWidthsOfFrame(page), {top: 1, right: 1, bottom: 1, left: 1});
  await page.close();
});

test('ve-content-element puts its frame on the pixels of the spotlight cut-outs on a display with a scale of 125 %', async () => {
  const page = await openScaledPage(textAtFractionalPosition);
  await page.evaluate(async () => {
    const spotlight = await import('@typo3/visual-editor/Frontend/spotlight-overlay');
    spotlight.highlight('ve-editable-text');
  });

  await page.hover('#text');
  const {frame, frameCutOut, fieldCutOut} = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const scale = window.devicePixelRatio;
    const onScreen = value => Math.round(value * scale * 100) / 100;
    const frame = element.shadowRoot.querySelector('.frame').getBoundingClientRect();
    // the cut-outs of the field, the frame and the action bar, the frame has the largest
    const holes = Array.from(document.querySelectorAll('#spotlightOverlay mask g > *'), (hole) => {
      const box = hole.getBBox();
      const x = box.x - window.scrollX;
      const y = box.y - window.scrollY;
      return [x, y, x + box.width, y + box.height].map(onScreen);
    }).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]));
    const field = document.getElementById('text').getBoundingClientRect();
    return {
      frame: [frame.left, frame.top, frame.right, frame.bottom].map(onScreen),
      frameCutOut: holes[0],
      fieldCutOut: holes.slice(1).find(hole => hole[0] < onScreen(field.left) && hole[2] > onScreen(field.right) && hole[1] < onScreen(field.top)),
    };
  });

  // the browser stores a position in steps of 1/64 CSS pixel
  const tolerance = 0.05;
  for (const [index, edge] of frame.entries()) {
    assert.ok(Math.abs(edge - frameCutOut[index]) < tolerance, `frame ${frame} and its cut-out ${frameCutOut} are not on the same pixels`);
    assert.ok(Math.abs(edge - Math.round(edge)) < tolerance, `frame ${frame} is not on whole pixels of the screen`);
  }
  // the cut-out of the field sticks out of the element on the left and on the right, and the frame covers it
  assert.ok(Math.abs(fieldCutOut[0] - frame[0]) < tolerance, `field cut-out ${fieldCutOut} does not start on the left edge of the frame ${frame}`);
  assert.ok(Math.abs(fieldCutOut[2] - frame[2]) < tolerance, `field cut-out ${fieldCutOut} does not end on the right edge of the frame ${frame}`);
  assert.ok(fieldCutOut[1] > frame[1] - tolerance && fieldCutOut[3] < frame[3] + tolerance, `field cut-out ${fieldCutOut} is not inside the frame ${frame}`);
  await page.close();
});

test('ve-content-element casts no shadow of its action bar over the content element', async () => {
  // the frame starts at the top of the element, so the padding keeps an empty space below the action bar
  const page = await openPage(textAndImage.replace('margin: 50px;', 'margin: 50px; padding-top: 20px;'));

  await page.hover('#image');
  // below the frame line under the action bar, in the empty space of the content element
  const bar = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    const rect = element.shadowRoot.querySelector('.action-bar').getBoundingClientRect();
    return {x: Math.round(rect.left) + 2, y: Math.round(rect.bottom) + 3, width: Math.round(rect.width) - 4};
  });
  const colors = await getColorsOfRow(page, bar);

  assert.deepEqual(colors, colors.map(() => 'rgb(255, 255, 255)'));
  await page.close();
});

// two children, because ve-content-element replaces a single child with itself
const hiddenElement = `
  <button id="before">before</button>
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Text" canModifyRecord isHidden style="display: block; margin: 50px;">
    <p id="text" contenteditable="true">Text</p>
    <p>More text</p>
  </ve-content-element>
  <div id="outside" style="height: 200px;"></div>`;

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{opacity: string, backgroundImage: string, backdropFilter: string, badge: string}>}
 */
async function getHiddenOverlay(page) {
  return page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    // a transition only starts when the browser calculates the styles
    getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::after').opacity;
    getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::before').opacity;
    // a transition that turns back is cancelled and replaced by a new one
    for (let animations = element.shadowRoot.getAnimations(); animations.length; animations = element.shadowRoot.getAnimations()) {
      await Promise.allSettled(animations.map(animation => animation.finished));
    }
    const overlay = getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::before');
    return {
      opacity: overlay.opacity,
      backgroundImage: overlay.backgroundImage.split('(')[0],
      backdropFilter: overlay.backdropFilter,
      badge: getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::after').opacity,
    };
  });
}

test('ve-content-element shows the stripes over a hidden content element', async () => {
  const page = await openPage(hiddenElement);

  assert.deepEqual(await getHiddenOverlay(page), {opacity: '1', backgroundImage: 'repeating-linear-gradient', backdropFilter: 'saturate(0)', badge: '1'});
  await page.close();
});

test('ve-content-element removes the stripes of a hidden content element under the mouse, so its text is easy to read', async () => {
  const page = await openPage(hiddenElement);

  await page.hover('#text');

  // the badge still shows that the content element is hidden
  assert.deepEqual(await getHiddenOverlay(page), {opacity: '0', backgroundImage: 'repeating-linear-gradient', backdropFilter: 'saturate(0)', badge: '1'});
  await page.close();
});

test('ve-content-element removes the stripes of a hidden content element while a text field in it has the focus', async () => {
  const page = await openPage(hiddenElement);

  await page.click('#text');
  await leaveWithMouse(page);

  assert.equal((await getHiddenOverlay(page)).opacity, '0');
  await page.close();
});

test('ve-content-element shows the stripes of a hidden content element again when the mouse leaves', async () => {
  const page = await openPage(hiddenElement);

  await page.hover('#text');
  await leaveWithMouse(page);

  assert.equal((await getHiddenOverlay(page)).opacity, '1');
  await page.close();
});

test('a site changes the overlay of a hidden content element with custom properties', async () => {
  // like a site with black and white images, where a light tint is enough and a gray filter changes nothing
  const page = await openPage(`<style>:root {--ve-hidden-background: linear-gradient(rgba(255, 255, 255, 0.4), rgba(255, 255, 255, 0.4)); --ve-hidden-filter: blur(1px);}</style>${hiddenElement}`);

  assert.deepEqual(await getHiddenOverlay(page), {opacity: '1', backgroundImage: 'linear-gradient', backdropFilter: 'blur(1px)', badge: '1'});
  await page.close();
});

// the field is smaller than the content element, which has parts without fields
const hiddenElementWithField = `
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Text" canModifyRecord isHidden style="display: block; margin: 50px; padding: 30px 0;">
    <ve-editable-text id="text" style="display: block; width: 300px;">Text of the content element</ve-editable-text>
    <p style="margin: 20px 0 0;">Not editable</p>
  </ve-content-element>`;

test('ve-content-element puts the stripes and the badge of a hidden content element on the area of its frame', async () => {
  const page = await openPage(hiddenElementWithField);

  // the stripes cover the area, the badge is in its top right corner
  const overlay = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    const stripes = getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::before');
    const badge = getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::after');
    const badgeRight = parseFloat(badge.left) + parseFloat(badge.width) + 8;
    return {
      area: [stripes.top, stripes.left, stripes.width, stripes.height].map(value => parseFloat(value).toFixed(2)),
      badge: [parseFloat(badge.top) - 8, badgeRight].map(value => value.toFixed(2)),
    };
  });
  await page.hover('#text');
  const frame = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    const host = element.getBoundingClientRect();
    const rect = element.shadowRoot.querySelector('.frame').getBoundingClientRect();
    return {
      area: [rect.top - host.top, rect.left - host.left, rect.width, rect.height].map(value => value.toFixed(2)),
      badge: [rect.top - host.top, rect.right - host.left].map(value => value.toFixed(2)),
    };
  });

  assert.deepEqual(overlay, frame);
  await page.close();
});

test('ve-content-element gives the stripes of a hidden content element the corners of its frame', async () => {
  const page = await openPage(hiddenElementWithField);

  const stripes = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    return getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::before').borderRadius;
  });
  await page.hover('#text');
  const frame = await page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    return getComputedStyle(element.shadowRoot.querySelector('.frame')).borderRadius;
  });

  assert.equal(stripes, frame);
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{x: number, y: number, opacity: string}>} the center of the badge on the page and its opacity
 */
async function getBadge(page) {
  return page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    // a transition only starts when the browser calculates the styles
    getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::after').opacity;
    getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::before').opacity;
    // a transition that turns back is cancelled and replaced by a new one
    for (let animations = element.shadowRoot.getAnimations(); animations.length; animations = element.shadowRoot.getAnimations()) {
      await Promise.allSettled(animations.map(animation => animation.finished));
    }
    const host = element.getBoundingClientRect();
    const badge = getComputedStyle(element.shadowRoot.querySelector('.border.hidden'), '::after');
    return {
      x: host.left + parseFloat(badge.left) + parseFloat(badge.width) / 2,
      y: host.top + parseFloat(badge.top) + parseFloat(badge.height) / 2,
      opacity: badge.opacity,
    };
  });
}

test('ve-content-element hides the badge of a hidden content element when the mouse comes near it', async () => {
  const page = await openPage(hiddenElementWithField);
  const badge = await getBadge(page);

  // left of the badge, not on it
  await page.mouse.move(badge.x - 30, badge.y);

  assert.equal((await getBadge(page)).opacity, '0');
  await page.close();
});

test('ve-content-element shows the badge of a hidden content element when the mouse is far from it', async () => {
  const page = await openPage(hiddenElementWithField);
  const badge = await getBadge(page);

  await page.mouse.move(badge.x - 30, badge.y);
  await page.mouse.move(badge.x - 200, badge.y + 60);

  assert.equal((await getBadge(page)).opacity, '1');
  await page.close();
});

test('ve-content-element shows the badge of a hidden content element again when the page scrolls it away from the mouse', async () => {
  const page = await openPage(`${hiddenElementWithField}<div style="height: 2000px;"></div>`);
  const badge = await getBadge(page);

  await page.mouse.move(badge.x - 30, badge.y);
  await page.mouse.wheel(0, 400);
  await page.waitForFunction(() => window.scrollY === 400);

  assert.equal((await getBadge(page)).opacity, '1');
  await page.close();
});

// the website shows no part of a hidden element, and a visible element has the same frame
for (const [state, body] of [['hidden', hiddenElementWithField], ['visible', hiddenElementWithField.replace(' isHidden', '')]]) {
  test(`ve-content-element puts the frame of a ${state} content element also over its parts without fields`, async () => {
    const page = await openPage(body);

    await page.hover('#text');
    const covers = await page.evaluate(async () => {
      const element = document.getElementById('element');
      await element.updateComplete;
      const host = element.getBoundingClientRect();
      const frame = element.shadowRoot.querySelector('.frame').getBoundingClientRect();
      const field = document.getElementById('text').getBoundingClientRect();
      return {
        host: frame.top <= host.top && frame.left <= host.left && frame.right >= host.right && frame.bottom >= host.bottom,
        field: frame.top <= field.top && frame.left <= field.left && frame.right >= field.right && frame.bottom >= field.bottom,
      };
    });

    assert.deepEqual(covers, {host: true, field: true});
    await page.close();
  });
}

/**
 * @param {import('playwright').Page} page
 * @param {string} id
 * @returns {Promise<{top: number, bottom: number}>} the action bar of the content element on the screen
 */
async function getActionBar(page, id = 'element') {
  return page.evaluate(async (id) => {
    const element = document.getElementById(id);
    await element.updateComplete;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = element.shadowRoot.querySelector('.action-bar').getBoundingClientRect();
    return {top: rect.top, bottom: rect.bottom};
  }, id);
}

// like a hero at the top of the page, with a header of the site over it
const elementAtTopOfPage = `
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Hero" canModifyRecord style="display: block; height: 400px; padding-top: 150px; box-sizing: border-box;">
    <ve-editable-text id="text" style="display: block;">Hero</ve-editable-text>
    <p>Not editable</p>
  </ve-content-element>
  <div style="height: 2000px;"></div>`;

test('ve-content-element keeps its action bar on the page when it is at the top of the page', async () => {
  const page = await openPage(elementAtTopOfPage);

  await page.hover('#text');

  assert.ok((await getActionBar(page)).top >= 0, 'the action bar is above the page');
  await page.close();
});

// like a long section, of which only the bottom is in the viewport
const tallElement = `
  <div style="height: 100px;"></div>
  <ve-content-element id="element" table="tt_content" uid="1" elementName="Section" canModifyRecord style="display: block; height: 2000px; padding-top: 1500px; box-sizing: border-box;">
    <ve-editable-text id="text" style="display: block;">Text at the bottom</ve-editable-text>
    <p>Not editable</p>
  </ve-content-element>
  <div style="height: 2000px;"></div>`;

test('ve-content-element keeps its action bar at the top of the viewport while the top of its frame is above the viewport', async () => {
  const page = await openPage(tallElement);
  await page.evaluate(() => window.scrollTo(0, 1400));

  await page.hover('#text');
  const before = await getActionBar(page);
  await page.mouse.wheel(0, 100);
  await page.waitForFunction(() => window.scrollY === 1500);
  const after = await getActionBar(page);

  assert.deepEqual([Math.round(before.top), Math.round(after.top)], [0, 0]);
  await page.close();
});

// like a container without padding at the top of the page, its element is flush with its top edge
const elementFlushInContainerAtTopOfPage = `
  <ve-content-element id="parent" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; width: 700px;">
    <ve-content-element id="child" table="tt_content" uid="2" elementName="Regular Text Element" canModifyRecord style="display: block;">
      <p id="childText" style="margin: 0; height: 200px;">Child</p>
      <p>Not editable</p>
    </ve-content-element>
  </ve-content-element>
  <div style="height: 2000px;"></div>`;

/**
 * @param {import('playwright').Page} page
 * @param {string} id
 * @returns {Promise<{rowTop: number, rowBottom: number, spaceBelowRow: number}>} the buttons of the action bar on the screen
 */
async function getActionBarRow(page, id) {
  return page.evaluate(async (id) => {
    const element = document.getElementById(id);
    await element.updateComplete;
    const actionBar = element.shadowRoot.querySelector('.action-bar');
    const row = actionBar.querySelector('.button').getBoundingClientRect();
    return {
      rowTop: Math.round(row.top),
      rowBottom: Math.round(row.bottom),
      spaceBelowRow: Math.round(actionBar.getBoundingClientRect().bottom - row.bottom),
    };
  }, id);
}

test('ve-content-element puts the action bar of its container below its own action bar in the frame', async () => {
  const page = await openPage(elementFlushInContainerAtTopOfPage);
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-drag-handle'));
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-icon'));

  // the mouse starts on the elements, so it must come from outside to enter them
  await page.mouse.move(750, 300);
  // away from the action bars
  await page.hover('#childText', {position: {x: 600, y: 100}});
  // the action bars move apart after a delay
  await page.waitForTimeout(500);
  const child = await getActionBarRow(page, 'child');
  const parent = await getActionBarRow(page, 'parent');

  assert.ok(child.rowBottom <= parent.rowTop, `the buttons of the action bars overlap: ${JSON.stringify({child, parent})}`);
  assert.equal(parent.spaceBelowRow, child.spaceBelowRow, 'the action bar of the container has an empty area below its buttons');
  await page.close();
});

// the first element is less high than an action bar, so the action bar of the second element covers its action bar
const lowElementAboveElement = `
  <ve-content-element id="first" table="tt_content" uid="1" elementName="Header" canModifyRecord style="display: block; margin-top: 150px;">
    <p id="firstText" style="margin: 0; height: 20px;">First</p>
    <div></div>
  </ve-content-element>
  <ve-content-element id="second" table="tt_content" uid="2" elementName="Regular Text Element" canModifyRecord style="display: block;">
    <p id="secondText" style="margin: 0; height: 200px;">Second</p>
    <p>Not editable</p>
  </ve-content-element>
  <div style="height: 2000px;"></div>`;

test('ve-content-element gives no space to the action bar of an element that the mouse left', async () => {
  const page = await openPage(lowElementAboveElement);
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-drag-handle'));
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-icon'));

  await page.mouse.move(750, 590);
  await page.hover('#secondText', {position: {x: 600, y: 100}});
  await page.waitForTimeout(500);
  await page.hover('#firstText', {position: {x: 600, y: 10}});
  // the action bar of the second element fades out now
  await page.waitForTimeout(150);
  // the action bar of the first element keeps its position while the mouse is on it
  const actionBar = await getActionBar(page, 'first');
  await page.mouse.move(100, actionBar.bottom - 2);
  await page.waitForTimeout(500);
  const first = await getActionBarRow(page, 'first');
  const second = await getActionBarRow(page, 'second');
  const firstTop = await page.evaluate(() => Math.round(document.getElementById('first').getBoundingClientRect().top));

  assert.equal(firstTop - first.rowBottom, second.spaceBelowRow, 'there is an empty area between the buttons of the first element and the element');
  await page.close();
});

// like a container without padding, its element is flush with its top edge
const elementFlushInContainer = `
  <ve-content-element id="parent" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; width: 700px; margin-top: 150px;">
    <ve-content-element id="child" table="tt_content" uid="2" elementName="Regular Text Element" canModifyRecord style="display: block;">
      <p id="childText" style="margin: 0; height: 200px;">Child</p>
      <p>Not editable</p>
    </ve-content-element>
  </ve-content-element>
  <div style="height: 2000px;"></div>`;

test('ve-content-element shows no empty area below the buttons of its container when the mouse goes on the action bar of the container', async () => {
  const page = await openPage(elementFlushInContainer);
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-drag-handle'));
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-icon'));

  await page.mouse.move(750, 590);
  await page.hover('#childText', {position: {x: 600, y: 100}});
  await page.waitForTimeout(500);
  const before = await getActionBarRow(page, 'parent');
  // the mouse leaves the element, so its action bar goes away
  await page.mouse.move(100, (before.rowTop + before.rowBottom) / 2);
  await page.waitForTimeout(500);
  const parent = await getActionBarRow(page, 'parent');
  const child = await getActionBarRow(page, 'child');

  assert.equal(parent.rowTop, before.rowTop, 'the buttons of the container move away from the mouse');
  assert.equal(parent.spaceBelowRow, child.spaceBelowRow, 'the action bar of the container has an empty area below its buttons');
  await page.close();
});

test('ve-content-element keeps the action bar of its container above its own action bar while the mouse is on its action bar', async () => {
  const page = await openPage(elementFlushInContainer);
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-drag-handle'));
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-icon'));

  await page.mouse.move(750, 590);
  await page.hover('#childText', {position: {x: 600, y: 100}});
  await page.waitForTimeout(500);
  const actionBar = await getActionBar(page, 'child');
  await page.mouse.move(100, (actionBar.top + actionBar.bottom) / 2);
  // a different size of the window calculates the positions of the action bars again
  await page.setViewportSize({width: 790, height: 600});
  await page.waitForTimeout(500);
  const child = await getActionBarRow(page, 'child');
  const parent = await getActionBarRow(page, 'parent');

  assert.ok(parent.rowBottom <= child.rowTop, `the buttons of the action bars overlap: ${JSON.stringify({child, parent})}`);
  await page.close();
});

const nestedElements = `
  <ve-content-element id="parent" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; margin: 50px; padding: 30px;">
    <ve-editable-text id="parentText" style="display: block;">Container</ve-editable-text>
    <ve-content-element id="child" table="tt_content" uid="2" elementName="Child" canModifyRecord style="display: block; margin-top: 30px; padding: 30px;">
      <ve-editable-text id="childText" style="display: block;">Child</ve-editable-text>
      <p>Not editable</p>
    </ve-content-element>
  </ve-content-element>`;

test('ve-content-element cuts only the frame of the innermost content element under the mouse out of the spotlight', async () => {
  const page = await openPage(nestedElements);

  await page.hover('#childText');
  const cutOut = await page.evaluate(async () => Promise.all(['parent', 'child'].map(async (id) => {
    const element = document.getElementById(id);
    await element.updateComplete;
    return element.shadowRoot.querySelector('.frame')?.hasAttribute('data-ve-cutout');
  })));

  // the container has a frame as well, but the spotlight still dims its other parts
  assert.deepEqual(cutOut, [false, true]);
  await page.close();
});

// a container (EXT:container) with a column, and a container in that column with a column of its own
const nestedContainers = `
  <ve-content-element id="outer" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; margin: 50px; padding: 30px;">
    <p id="outerText">Outer container</p>
    <div>
      <ve-content-area id="outerColumn" colPos="200" columnName="Main" tx_container_parent="1">
        <ve-content-element id="inner" table="tt_content" uid="2" elementName="Container" canModifyRecord style="display: block; padding: 30px;">
          <p>Inner container</p>
          <div>
            <ve-content-area id="innerColumn" colPos="200" columnName="Side" tx_container_parent="2">
              <ve-content-element id="child" table="tt_content" uid="3" elementName="Text" canModifyRecord style="display: block;">
                <p id="childText">Text</p>
                <p>More text</p>
              </ve-content-element>
            </ve-content-area>
          </div>
        </ve-content-element>
      </ve-content-area>
    </div>
  </ve-content-element>`;

/**
 * @param {string} body
 * @returns {Promise<import('playwright').Page>}
 */
async function openPageWithContentAreas(body) {
  const page = await openPage(body);
  await page.evaluate(() => import('@typo3/visual-editor/Frontend/components/ve-content-area'));
  return page;
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<string[]>} the visibility of the outer and of the inner column
 */
async function getColumnVisibility(page) {
  return page.evaluate(async () => {
    await Promise.all(['outer', 'inner'].map(id => document.getElementById(id).updateComplete));
    return Promise.all(['outerColumn', 'innerColumn'].map(async (id) => {
      const area = document.getElementById(id);
      await area.updateComplete;
      return getComputedStyle(area.shadowRoot.querySelector('.column')).visibility;
    }));
  });
}

test('ve-content-element draws the frame of a container in the color for containers', async () => {
  const page = await openPageWithContentAreas(nestedContainers);

  await page.hover('#childText');
  const colors = await page.evaluate(async () => Promise.all(['outer', 'inner', 'child'].map(async (id) => {
    const element = document.getElementById(id);
    await element.updateComplete;
    return getComputedStyle(element.shadowRoot.querySelector('.frame')).backgroundImage.match(/rgb\([^)]*\)/)[0];
  })));

  // --ve-container-accent for the containers, --ve-accent for the text
  assert.deepEqual(colors, ['rgb(194, 65, 12)', 'rgb(194, 65, 12)', 'rgb(84, 50, 254)']);
  await page.close();
});

test('ve-content-element shows the columns of a container under the mouse, but not the columns of a container in it', async () => {
  const page = await openPageWithContentAreas(nestedContainers);

  await page.hover('#outerText');

  assert.deepEqual(await getColumnVisibility(page), ['visible', 'hidden']);
  await page.close();
});

test('ve-content-element shows the columns of all containers around the content element under the mouse', async () => {
  const page = await openPageWithContentAreas(nestedContainers);

  await page.hover('#childText');

  assert.deepEqual(await getColumnVisibility(page), ['visible', 'visible']);
  await page.close();
});

test('ve-content-element hides the columns of a container when the mouse leaves', async () => {
  const page = await openPageWithContentAreas(nestedContainers);

  await page.hover('#childText');
  await leaveWithMouse(page);

  assert.deepEqual(await getColumnVisibility(page), ['hidden', 'hidden']);
  await page.close();
});

test('ve-content-area shows the name of a column of a container, and no column on the page', async () => {
  const page = await openPageWithContentAreas(nestedContainers);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div><ve-content-area id="pageColumn" colPos="0" columnName="Main"></ve-content-area></div>'));

  const columns = await page.evaluate(async () => Promise.all(['outerColumn', 'pageColumn'].map(async (id) => {
    const area = document.getElementById(id);
    await area.updateComplete;
    return area.shadowRoot.querySelector('.column-name')?.textContent ?? null;
  })));

  assert.deepEqual(columns, ['Main', null]);
  await page.close();
});

// a divider at the top of the column of a container: the drop zone below the divider lies under the name of the column
const containerWithDivider = `
  <ve-content-element id="outer" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; margin: 50px; padding: 30px;">
    <p id="outerText">Container</p>
    <div>
      <ve-content-area id="outerColumn" target="1" colPos="200" columnName="Main" tx_container_parent="1">
        <ve-content-element id="divider" table="tt_content" uid="2" elementName="Divider" canModifyRecord style="display: block; height: 10px;">
          <hr style="margin: 0;">
          <hr style="margin: 0;">
        </ve-content-element>
      </ve-content-area>
    </div>
  </ve-content-element>`;

test('ve-content-element draws the drop zones of drag and drop over the columns of a container', async () => {
  const page = await openPageWithContentAreas(containerWithDivider);

  await page.hover('#outerText');
  const point = await page.evaluate(async () => {
    await import('@typo3/visual-editor/Frontend/components/ve-drop-zone');
    const {dragInProgressStore} = await import('@typo3/visual-editor/Frontend/stores/drag-store');
    // a content element of an other page is dragged, so each drop zone of this page shows
    dragInProgressStore.value = {table: 'tt_content', uid: 99, CType: 'text'};
    const divider = document.getElementById('divider');
    await divider.updateComplete;
    const dropZone = divider.shadowRoot.querySelector('ve-drop-zone');
    await dropZone.updateComplete;
    const name = document.getElementById('outerColumn').shadowRoot.querySelector('.column-name').getBoundingClientRect();
    const dropArea = dropZone.shadowRoot.querySelector('.dropArea').getBoundingClientRect();
    // in the padding on the right of the name, where the drop zone covers it
    return {x: name.right - 3, y: Math.max(name.top, dropArea.top) + 4, isOnDropArea: dropArea.bottom > name.bottom};
  });
  const [color] = await getColorsOfRow(page, {x: point.x, y: point.y, width: 1});

  assert.equal(point.isOnDropArea, true);
  // the name of the column is opaque: its color shows only when it covers the drop zone
  assert.notEqual(color, 'rgb(194, 65, 12)');
  await page.close();
});

test('ve-content-element shows the columns of a container while the keyboard focus is in it, but not the columns of a container in it', async () => {
  const page = await openPageWithContentAreas(`<button id="before">before</button>${nestedContainers}`);

  // to the edit button in the action bar of the outer container
  await page.focus('#before');
  await page.keyboard.press('Tab');
  await leaveWithMouse(page);

  assert.deepEqual(await getColumnVisibility(page), ['visible', 'hidden']);
  await page.close();
});

test('ve-content-element hides the columns of a container when the focus leaves it', async () => {
  const page = await openPageWithContentAreas(`<button id="before">before</button>${nestedContainers}`);

  await page.focus('#before');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await leaveWithMouse(page);

  assert.deepEqual(await getColumnVisibility(page), ['hidden', 'hidden']);
  await page.close();
});

test('ve-content-element puts a stripe in the color for containers only on the action bar of a container', async () => {
  const page = await openPageWithContentAreas(nestedContainers);

  await page.hover('#childText');
  const stripes = await page.evaluate(async () => Promise.all(['outer', 'child'].map(async (id) => {
    const element = document.getElementById(id);
    await element.updateComplete;
    return getComputedStyle(element.shadowRoot.querySelector('.action-bar')).boxShadow;
  })));

  assert.deepEqual(stripes, ['rgb(194, 65, 12) 3px 0px 0px 0px inset', 'rgba(0, 0, 0, 0) 0px 0px 0px 0px']);
  await page.close();
});

test('a site changes the color of containers and their columns with a custom property', async () => {
  const page = await openPageWithContentAreas(`<style>:root {--ve-container-accent: rgb(0, 128, 0);}</style>${nestedContainers}`);

  await page.hover('#outerText');
  const colors = await page.evaluate(async () => {
    const element = document.getElementById('outer');
    const area = document.getElementById('outerColumn');
    await element.updateComplete;
    await area.updateComplete;
    return {
      frame: getComputedStyle(element.shadowRoot.querySelector('.frame')).backgroundImage.match(/rgb\([^)]*\)/)[0],
      stripe: getComputedStyle(element.shadowRoot.querySelector('.action-bar')).boxShadow,
      column: getComputedStyle(area.shadowRoot.querySelector('.column')).outlineColor,
      name: getComputedStyle(area.shadowRoot.querySelector('.column-name')).backgroundColor,
    };
  });

  assert.deepEqual(colors, {
    frame: 'rgb(0, 128, 0)',
    stripe: 'rgb(0, 128, 0) 3px 0px 0px 0px inset',
    column: 'rgb(0, 128, 0)',
    name: 'rgb(0, 128, 0)',
  });
  await page.close();
});

// the header and the text start at the edge of the column, so the frame of the text element sticks out of the column
const textAtEdgeOfColumn = `
  <ve-content-element id="container" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; margin: 50px; padding: 30px;">
    <p id="containerText">One column</p>
    <div>
      <ve-content-area id="column" colPos="200" columnName="Content" tx_container_parent="1">
        <ve-content-element id="text" table="tt_content" uid="2" elementName="Text" canModifyRecord style="display: block;">
          <h2 style="margin: 0;"><ve-editable-text id="header" style="display: block;">Header</ve-editable-text></h2>
          <p style="margin: 0;"><ve-editable-text style="display: block;">Text</ve-editable-text></p>
        </ve-content-element>
      </ve-content-area>
    </div>
  </ve-content-element>`;

// two columns side by side with a gap, each with a text element at the edges of the column
const textAtEdgesOfTwoColumns = `
  <ve-content-element id="container" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; margin: 50px; padding: 30px;">
    <p id="containerText">Two columns</p>
    <div style="display: flex; gap: 20px;">
      <div style="flex: 1;">
        <ve-content-area id="leftColumn" colPos="200" columnName="Left" tx_container_parent="1">
          <ve-content-element id="leftText" table="tt_content" uid="2" elementName="Text" canModifyRecord style="display: block;">
            <ve-editable-text id="leftField" style="display: block;">Left</ve-editable-text>
            <p style="margin: 0;">Not editable</p>
          </ve-content-element>
        </ve-content-area>
      </div>
      <div style="flex: 1;">
        <ve-content-area id="rightColumn" colPos="201" columnName="Right" tx_container_parent="1">
          <ve-content-element id="rightText" table="tt_content" uid="3" elementName="Text" canModifyRecord style="display: block;">
            <ve-editable-text id="rightField" style="display: block;">Right</ve-editable-text>
            <p style="margin: 0;">Not editable</p>
          </ve-content-element>
        </ve-content-area>
      </div>
    </div>
  </ve-content-element>`;

/**
 * @param {import('playwright').Page} page
 * @param {string} columnId
 * @param {string} elementId
 * @returns {Promise<{column: number[], frame: number[]}>} left, top, right and bottom of the frame of the column and of the frame of the element
 */
async function getColumnAndFrame(page, columnId, elementId) {
  return page.evaluate(async ({columnId, elementId}) => {
    const area = document.getElementById(columnId);
    const element = document.getElementById(elementId);
    await area.updateComplete;
    await element.updateComplete;
    await element.closest('ve-content-area').closest('ve-content-element').updateComplete;
    const edges = rect => [rect.left, rect.top, rect.right, rect.bottom];
    return {
      column: edges(area.shadowRoot.querySelector('.column').getBoundingClientRect()),
      frame: edges(element.shadowRoot.querySelector('.frame').getBoundingClientRect()),
    };
  }, {columnId, elementId});
}

/**
 * @param {{column: number[], frame: number[]}} rects
 */
function assertColumnContainsFrame({column, frame}) {
  const [columnLeft, columnTop, columnRight, columnBottom] = column;
  const [frameLeft, frameTop, frameRight, frameBottom] = frame;
  assert.ok(columnLeft <= frameLeft, `left: column ${columnLeft}, frame ${frameLeft}`);
  assert.ok(columnTop <= frameTop, `top: column ${columnTop}, frame ${frameTop}`);
  assert.ok(columnRight >= frameRight, `right: column ${columnRight}, frame ${frameRight}`);
  assert.ok(columnBottom >= frameBottom, `bottom: column ${columnBottom}, frame ${frameBottom}`);
}

test('ve-content-area draws the frame of a column around the frame of a content element at the edge of the column', async () => {
  const page = await openPageWithContentAreas(textAtEdgeOfColumn);

  await page.hover('#header');
  const rects = await getColumnAndFrame(page, 'column', 'text');

  assertColumnContainsFrame(rects);
  // the frame of the text element sticks out of the box of the column around the fields
  const area = await page.evaluate(() => document.getElementById('column').getBoundingClientRect().left);
  assert.ok(rects.frame[0] < area);
  await page.close();
});

test('ve-content-area draws the frames of two columns side by side around their content elements, and not over each other', async () => {
  const page = await openPageWithContentAreas(textAtEdgesOfTwoColumns);

  await page.hover('#leftField');
  const left = await getColumnAndFrame(page, 'leftColumn', 'leftText');
  await page.hover('#rightField');
  const right = await getColumnAndFrame(page, 'rightColumn', 'rightText');

  assertColumnContainsFrame(left);
  assertColumnContainsFrame(right);
  assert.ok(left.column[2] <= right.column[0], `right edge of the left column ${left.column[2]}, left edge of the right column ${right.column[0]}`);
  await page.close();
});

test('ve-content-area keeps the name of a column of a container away from screen readers', async () => {
  const page = await openPageWithContentAreas(nestedContainers);
  try {
    await page.hover('#outerText');
    assert.deepEqual(await getColumnVisibility(page), ['visible', 'hidden']);

    // the name only shows the column on the screen
    assert.doesNotMatch(await page.locator('#outer').ariaSnapshot(), /Main/);
  } finally {
    await page.close();
  }
});

// a narrow container with an empty column, which shows the button to create new content
const emptyNarrowColumn = `
  <ve-content-element id="container" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; width: 300px; margin: 50px; padding: 30px;">
    <p id="containerText">Container</p>
    <div>
      <ve-content-area id="column" target="1" colPos="200" columnName="Main content of the container" tx_container_parent="1"></ve-content-area>
    </div>
  </ve-content-element>`;

test('ve-content-area puts the name of an empty column of a container above the button to create new content', async () => {
  const page = await openPage(emptyNarrowColumn);
  try {
    await page.evaluate(() => {
      window.veInfo.allowNewContent = true;
      return import('@typo3/visual-editor/Frontend/components/ve-content-area');
    });
    await page.hover('#containerText');
    const {visibility, nameBottom, buttonTop} = await page.evaluate(async () => {
      const container = document.getElementById('container');
      const area = document.getElementById('column');
      await container.updateComplete;
      await area.updateComplete;
      const popup = area.shadowRoot.querySelector('ve-iframe-popup');
      await popup.updateComplete;
      const name = area.shadowRoot.querySelector('.column-name');
      return {
        visibility: getComputedStyle(name).visibility,
        nameBottom: name.getBoundingClientRect().bottom,
        buttonTop: popup.shadowRoot.querySelector('button').getBoundingClientRect().top,
      };
    });

    assert.equal(visibility, 'visible');
    assert.ok(nameBottom <= buttonTop, `bottom of the name ${nameBottom}, top of the button ${buttonTop}`);
  } finally {
    await page.close();
  }
});

// two columns that do not stretch to the height of the container: the left column is lower than the right column
const columnsWithOwnHeight = `
  <ve-content-element id="container" table="tt_content" uid="1" elementName="Container" canModifyRecord style="display: block; margin: 50px; padding: 30px;">
    <p id="containerText">Two columns</p>
    <div style="display: flex; gap: 20px; align-items: flex-start;">
      <div style="flex: 1;">
        <ve-content-area id="leftColumn" colPos="200" columnName="Left" tx_container_parent="1">
          <ve-content-element id="leftText" table="tt_content" uid="2" elementName="Text" canModifyRecord style="display: block; height: 40px;">
            <p style="margin: 0;">Left</p>
            <p style="margin: 0;"></p>
          </ve-content-element>
        </ve-content-area>
      </div>
      <div style="flex: 1;">
        <ve-content-area id="rightColumn" colPos="201" columnName="Right" tx_container_parent="1">
          <ve-content-element id="rightText" table="tt_content" uid="3" elementName="Text" canModifyRecord style="display: block; height: 200px;">
            <p style="margin: 0;">Right</p>
            <p style="margin: 0;"></p>
          </ve-content-element>
        </ve-content-area>
      </div>
    </div>
  </ve-content-element>`;

test('ve-content-area draws the frame of a column around the column when the column grows without the container', async () => {
  const page = await openPageWithContentAreas(columnsWithOwnHeight);
  try {
    await page.hover('#containerText');
    const bottoms = await page.evaluate(async () => {
      const container = document.getElementById('container');
      const area = document.getElementById('leftColumn');
      await container.updateComplete;
      const containerHeight = container.offsetHeight;
      document.getElementById('leftText').style.height = '120px';
      // the browser reports changes of sizes before it draws the next frame
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {
        hasSameContainerHeight: container.offsetHeight === containerHeight,
        column: area.getBoundingClientRect().bottom,
        frame: area.shadowRoot.querySelector('.column').getBoundingClientRect().bottom,
      };
    });

    assert.equal(bottoms.hasSameContainerHeight, true);
    assert.equal(bottoms.frame, bottoms.column);
  } finally {
    await page.close();
  }
});

// two containers one below the other, each with a column and a content element that the editor can drag
// the cut-out around the text field sticks out of the column
const twoContainersWithElements = `
  ${[[1, 3, 'first', 'Left'], [2, 4, 'second', 'Right']].map(([uid, childUid, id, columnName]) => `
    <ve-content-element id="${id}" table="tt_content" uid="${uid}" elementName="Container" canModifyRecord style="display: block; margin: 40px 50px; padding: 20px;">
      <p id="${id}Text" style="margin: 0 0 20px;">Container</p>
      <div>
        <ve-content-area id="${id}Column" target="1" colPos="200" columnName="${columnName}" tx_container_parent="${uid}">
          <ve-content-element id="tt_content:${childUid}" table="tt_content" uid="${childUid}" pid="1" colPos="200" tx_container_parent="${uid}" elementName="Text" canModifyRecord canBeMoved style="display: block; height: 60px;">
            <p id="text${childUid}" style="margin: 0;"><ve-editable-text style="display: block;">Text ${childUid}</ve-editable-text></p>
            <p style="margin: 0;"></p>
          </ve-content-element>
        </ve-content-area>
      </div>
    </ve-content-element>`).join('')}
  <div id="belowContainers" style="height: 400px;"></div>`;

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<string[]>} the visibility of the column of the first and of the second container
 */
async function getVisibilityOfTwoColumns(page) {
  return page.evaluate(async () => {
    await Promise.all(['first', 'second'].map(id => document.getElementById(id).updateComplete));
    return Promise.all(['firstColumn', 'secondColumn'].map(async (id) => {
      const area = document.getElementById(id);
      await area.updateComplete;
      return getComputedStyle(area.shadowRoot.querySelector('.column')).visibility;
    }));
  });
}

/**
 * Picks the content element up by its action bar and moves the mouse over the element, without letting it go.
 *
 * @param {import('playwright').Page} page
 * @param {number} uid
 * @param {string} selector of the element under the mouse at the end
 * @returns {Promise<void>}
 */
async function dragOverElement(page, uid, selector) {
  await page.evaluate(() => Promise.all([
    import('@typo3/visual-editor/Frontend/components/ve-drag-handle'),
    import('@typo3/visual-editor/Frontend/components/ve-drop-zone'),
  ]));
  await page.hover(`#text${uid}`);
  const handle = await page.locator(`ve-drag-handle[uid="${uid}"]`).boundingBox();
  await page.mouse.move(handle.x + 10, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 20, handle.y + 20, {steps: 3});
  const target = await page.locator(selector).boundingBox();
  const point = {x: target.x + 10, y: target.y + target.height / 2};
  await page.mouse.move(point.x, point.y, {steps: 5});
  // the moves in steps do not reach the page as dragover events, each of these moves does
  await page.mouse.move(point.x, point.y + 1);
  await page.mouse.move(point.x, point.y);
}

test('ve-content-element hides the columns of its container while the editor drags it out of the container', async () => {
  const page = await openPageWithContentAreas(twoContainersWithElements);
  try {
    await dragOverElement(page, 3, '#belowContainers');

    assert.deepEqual(await getVisibilityOfTwoColumns(page), ['hidden', 'hidden']);
    await page.mouse.up();
  } finally {
    await page.close();
  }
});

test('ve-content-element shows the columns of the container under the mouse while the editor drags a content element', async () => {
  const page = await openPageWithContentAreas(twoContainersWithElements);
  try {
    await dragOverElement(page, 3, '#text4');

    assert.deepEqual(await getVisibilityOfTwoColumns(page), ['hidden', 'visible']);
    // the frame of the column covers the cut-out of the text field
    const isAroundCutOut = await page.evaluate(() => {
      const area = document.getElementById('secondColumn');
      return area.shadowRoot.querySelector('.column').getBoundingClientRect().left < area.getBoundingClientRect().left;
    });
    assert.equal(isAroundCutOut, true);
    await page.mouse.up();
  } finally {
    await page.close();
  }
});

test('ve-content-element shows no columns of the container that the editor dragged the content element out of after the drop', async () => {
  const page = await openPageWithContentAreas(twoContainersWithElements);
  try {
    // on the drop zone below the content element in the column of the second container
    await dragOverElement(page, 3, '[id="tt_content:4"] .dropArea');
    await page.mouse.up();

    const order = await page.evaluate(() => [...document.getElementById('secondColumn').children].map(child => child.id));
    assert.deepEqual(order, ['tt_content:4', 'tt_content:3']);
    assert.equal((await getVisibilityOfTwoColumns(page))[0], 'hidden');
    await page.hover('#text4');
    assert.deepEqual(await getVisibilityOfTwoColumns(page), ['hidden', 'visible']);
  } finally {
    await page.close();
  }
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{frame: number[], host: number[], field: number[]}>} left, top, right and bottom of each
 */
async function getFrameHostAndField(page) {
  return page.evaluate(async () => {
    const element = document.getElementById('element');
    await element.updateComplete;
    const edges = rect => [rect.left, rect.top, rect.right, rect.bottom].map(value => Math.round(value));
    return {
      frame: edges(element.shadowRoot.querySelector('.frame').getBoundingClientRect()),
      host: edges(element.getBoundingClientRect()),
      field: edges(document.getElementById('text').getBoundingClientRect()),
    };
  });
}

test('ve-content-element puts its frame around its fields when the element has no height', async () => {
  // the floats do not give the element a height
  const page = await openPage(`
    <ve-content-element id="element" table="tt_content" uid="1" elementName="Floats" canModifyRecord style="display: block; margin: 50px;">
      <ve-editable-text id="text" style="display: block; float: left; width: 200px;">Float</ve-editable-text>
      <p style="float: left; margin: 0;">Not editable</p>
    </ve-content-element>`);

  await page.hover('#text');
  const {frame, field} = await getFrameHostAndField(page);

  assert.deepEqual(frame, [field[0] - 8, field[1] - 8, frame[2], field[3] + 8]);
  await page.close();
});

test('ve-content-element puts its frame on the border of the element', async () => {
  const page = await openPage(`
    <ve-content-element id="element" table="tt_content" uid="1" elementName="Card" canModifyRecord style="display: block; margin: 50px; padding: 20px; border: 10px solid gray;">
      <ve-editable-text id="text" style="display: block;">Card</ve-editable-text>
      <p>Not editable</p>
    </ve-content-element>`);

  await page.hover('#text');
  const {frame, host} = await getFrameHostAndField(page);

  assert.deepEqual(frame, host);
  await page.close();
});

/**
 * Clicks the delete button of the content element and returns the question of the modal.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<{title: string, severity: string, content: string, buttons: string[], hasBrowserDialog: () => boolean, errors: string[]}>}
 */
async function clickDelete(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let browserDialogs = 0;
  page.on('dialog', async (dialog) => {
    browserDialogs++;
    await dialog.dismiss();
  });
  await page.locator('#element').hover();
  await page.getByRole('button', {name: 'frontend.deleteContentElement'}).click();
  await page.locator('.test-modal').waitFor({timeout: 1000}).catch(() => undefined);
  const question = await page.evaluate(() => {
    const modal = document.querySelector('.test-modal');
    if (!modal) {
      return {title: '', severity: '', content: '', buttons: []};
    }
    return {
      title: modal.dataset.title,
      severity: modal.dataset.severity,
      content: modal.querySelector('p').textContent,
      buttons: [...modal.querySelectorAll('button')].map(button => `${button.textContent} ${button.className}`),
    };
  });
  return {...question, hasBrowserDialog: () => browserDialogs > 0, errors};
}

test('ve-content-element asks in a modal of the TYPO3 backend before it deletes itself', async () => {
  const page = await openPage(elementInContentArea);
  try {
    const question = await clickDelete(page);

    assert.equal(question.hasBrowserDialog(), false);
    assert.deepEqual(
      {title: question.title, severity: question.severity, content: question.content, buttons: question.buttons},
      {
        title: 'frontend.deleteContentElement',
        severity: '1',
        content: 'frontend.confirmDelete',
        buttons: ['frontend.confirmDelete.cancel btn-default', 'frontend.confirmDelete.delete btn-warning'],
      },
    );
    assert.equal(await page.locator('#element').count(), 1);
    assert.deepEqual(question.errors, []);
  } finally {
    await page.close();
  }
});

test('ve-content-element stays when the editor cancels the modal of the delete button', async () => {
  const page = await openPage(elementInContentArea);
  try {
    const {errors} = await clickDelete(page);
    await page.getByRole('button', {name: 'frontend.confirmDelete.cancel'}).click();

    assert.equal(await page.locator('.test-modal').count(), 0);
    assert.equal(await page.locator('#element').count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test('ve-content-element stays when the editor closes the modal of the delete button without a button', async () => {
  const page = await openPage(elementInContentArea);
  try {
    const {errors} = await clickDelete(page);
    // for example with the escape key or the close button of the modal
    await page.evaluate(() => document.querySelector('.test-modal').hideModal());
    await page.waitForTimeout(100);

    assert.equal(await page.locator('#element').count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test('ve-content-element removes itself when the editor confirms the modal of the delete button', async () => {
  const page = await openPage(elementInContentArea);
  try {
    const {errors} = await clickDelete(page);
    await page.getByRole('button', {name: 'frontend.confirmDelete.delete'}).click();

    assert.equal(await page.locator('.test-modal').count(), 0);
    assert.equal(await page.locator('#element').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

/**
 * Drops a content element on the drop zone below the element with the Ctrl key, which copies it.
 *
 * @param {import('playwright').Page} page
 * @param {boolean} withChanges whether the page has unsaved changes, which are saved together with the copy
 * @returns {Promise<{title: string, severity: string, content: string, buttons: string[], hasBrowserDialog: () => boolean, errors: string[]}>}
 */
async function dropCopy(page, withChanges) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let browserDialogs = 0;
  page.on('dialog', async (dialog) => {
    browserDialogs++;
    await dialog.dismiss();
  });
  await page.evaluate(async (withChanges) => {
    const {dataHandlerStore} = await import('@typo3/visual-editor/Frontend/stores/data-handler-store');
    if (withChanges) {
      dataHandlerStore.setInitialData('tt_content', 1, 'header', 'Text');
      dataHandlerStore.setData('tt_content', 1, 'header', 'Changed text');
    }
    // ve-content-element renders the drop zone, the page loads its component
    await import('@typo3/visual-editor/Frontend/components/ve-drop-zone');
    await customElements.whenDefined('ve-drop-zone');
    const element = document.getElementById('element');
    await element.updateComplete;
    const dropZone = element.shadowRoot.querySelector('ve-drop-zone');
    await dropZone.updateComplete;
    const event = new DragEvent('drop', {bubbles: true, cancelable: true, composed: true});
    // a script cannot start a real drag, and the browser keeps the drop effect of a DataTransfer of a script at "none":
    // the event gets what the drop zone sets on dragover while the Ctrl key is pressed
    const data = JSON.stringify({table: 'tt_content', uid: 2});
    Object.defineProperty(event, 'dataTransfer', {value: {dropEffect: 'copy', types: ['text/ve-drag'], getData: type => (type === 'text/ve-drag' ? data : '')}});
    dropZone.shadowRoot.querySelector('div').dispatchEvent(event);
  }, withChanges);
  await page.locator('.test-modal').waitFor({timeout: 1000}).catch(() => undefined);
  const question = await page.evaluate(() => {
    const modal = document.querySelector('.test-modal');
    if (!modal) {
      return {title: '', severity: '', content: '', buttons: []};
    }
    return {
      title: modal.dataset.title,
      severity: modal.dataset.severity,
      content: modal.querySelector('p').textContent,
      buttons: [...modal.querySelectorAll('button')].map(button => `${button.textContent} ${button.className}`),
    };
  });
  return {...question, hasBrowserDialog: () => browserDialogs > 0, errors};
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<string[]>} the actions of the commands of the data handler, e.g. ['copy']
 */
async function getCommandActions(page) {
  return page.evaluate(async () => {
    const {dataHandlerStore} = await import('@typo3/visual-editor/Frontend/stores/data-handler-store');
    return dataHandlerStore.cmdArray.flatMap(cmd => Object.values(cmd).flatMap(byUid => Object.values(byUid).flatMap(actions => Object.keys(actions))));
  });
}

test('ve-drop-zone asks in a modal of the TYPO3 backend before it copies a content element', async () => {
  const page = await openPage(elementInContentArea);
  try {
    const question = await dropCopy(page, false);

    assert.equal(question.hasBrowserDialog(), false);
    assert.deepEqual(
      {title: question.title, severity: question.severity, content: question.content, buttons: question.buttons},
      {
        title: 'frontend.copyContentElement',
        severity: '1',
        content: 'frontend.confirmCopy',
        buttons: ['frontend.confirmCopy.cancel btn-default', 'frontend.confirmCopy.copy btn-warning'],
      },
    );
    assert.deepEqual(question.errors, []);
  } finally {
    await page.close();
  }
});

test('ve-drop-zone asks to save all changes before it copies a content element of a page with changes', async () => {
  const page = await openPage(elementInContentArea);
  try {
    const question = await dropCopy(page, true);

    assert.deepEqual(
      {content: question.content, buttons: question.buttons},
      {
        content: 'frontend.confirmCopy.saveAll',
        buttons: ['frontend.confirmCopy.cancel btn-default', 'frontend.confirmCopy.saveAndCopy btn-warning'],
      },
    );
  } finally {
    await page.close();
  }
});

test('ve-drop-zone does not copy when the editor cancels the modal', async () => {
  const page = await openPage(elementInContentArea);
  try {
    const {errors} = await dropCopy(page, false);
    await page.getByRole('button', {name: 'frontend.confirmCopy.cancel'}).click();

    assert.equal(await page.locator('.test-modal').count(), 0);
    assert.deepEqual(await getCommandActions(page), []);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test('ve-drop-zone copies the content element when the editor confirms the modal', async () => {
  const page = await openPage(elementInContentArea);
  try {
    await dropCopy(page, false);
    await page.getByRole('button', {name: 'frontend.confirmCopy.copy'}).click();

    assert.equal(await page.locator('.test-modal').count(), 0);
    assert.deepEqual(await getCommandActions(page), ['copy']);
  } finally {
    await page.close();
  }
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{name: string|null, title: string|null, role: string|null, ariaChecked: string|null}>}
 */
async function getVisibilityButton(page) {
  return page.evaluate(() => {
    const element = document.querySelector('#element');
    const icon = element.shadowRoot.querySelector('ve-icon[name^="actions-toggle"]');
    const button = icon.closest('button');
    return {
      name: button.getAttribute('aria-label'),
      title: button.getAttribute('title'),
      role: button.getAttribute('role'),
      ariaChecked: button.getAttribute('aria-checked'),
    };
  });
}

// like the other buttons of the action bar, the button names the action of a click
for (const [state, body, label] of [
  ['visible', elementInContentArea.replace('canModifyRecord', 'canModifyRecord hiddenFieldName="hidden"'), 'frontend.hideContentElement'],
  ['hidden', elementInContentArea.replace('canModifyRecord', 'canModifyRecord hiddenFieldName="hidden" isHidden'), 'frontend.showContentElement'],
]) {
  test(`ve-content-element names the action of its visibility button on a ${state} content element`, async () => {
    const page = await openPage(body);
    try {
      await page.locator('#element').hover();

      assert.deepEqual(await getVisibilityButton(page), {name: label, title: label, role: null, ariaChecked: null});
      assert.equal(await page.getByRole('button', {name: label}).count(), 1);
    } finally {
      await page.close();
    }
  });
}

test('ve-content-element changes the label of its visibility button after a click', async () => {
  const page = await openPage(elementInContentArea.replace('canModifyRecord', 'canModifyRecord hiddenFieldName="hidden"'));
  try {
    await page.locator('#element').hover();
    await page.getByRole('button', {name: 'frontend.hideContentElement'}).click();

    assert.equal((await getVisibilityButton(page)).name, 'frontend.showContentElement');
    await page.getByRole('button', {name: 'frontend.showContentElement'}).click();
    assert.equal((await getVisibilityButton(page)).name, 'frontend.hideContentElement');
  } finally {
    await page.close();
  }
});
