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

// like a module of the TYPO3 backend with the page in a frame, where the doc header lies over the top of the frame
// when the module scrolls
const backendHtml = `<!doctype html>
<html lang="en">
<head><style>body {margin: 0;}</style></head>
<body>
  <iframe src="/" title="Page" style="position: absolute; top: 0; left: 100px; width: 600px; height: 600px; border: 0;"></iframe>
  <div id="docheader" style="position: absolute; top: 0; left: 0; right: 0; height: 100px; z-index: 1; background: rgb(200, 200, 200);"></div>
</body>
</html>`;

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
  if (path === '/backend') {
    return {contentType: 'text/html', body: backendHtml};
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
 * @param {string} body of the page with the content elements
 * @returns {Promise<void>}
 */
async function serve(page, body) {
  await page.route('http://content-element.test/**', async (route) => {
    const resource = await resolvePath(decodeURIComponent(new URL(route.request().url()).pathname), body);
    if (resource === null) {
      return route.fulfill({status: 404});
    }
    return route.fulfill(resource);
  });
}

/**
 * @param {import('playwright').Page} page
 * @param {string} body
 * @returns {Promise<import('playwright').Page>}
 */
async function openPageIn(page, body) {
  await serve(page, body);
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

// a divider at the top of the column of a container: the drop line below the divider crosses the name of the column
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
    const line = dropZone.shadowRoot.querySelector('.dropArea');
    // the line fades in
    await Promise.all(line.getAnimations().map(animation => animation.finished));
    const dropArea = line.getBoundingClientRect();
    // in the padding on the right of the name, where the line crosses it
    const x = name.right - 3;
    return {
      x,
      y: Math.floor((dropArea.top + dropArea.bottom) / 2),
      isOnDropArea: dropArea.top > name.top && dropArea.bottom < name.bottom && dropArea.left < x && dropArea.right > x,
    };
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
 * The positions of the parts of the content, relative to their parent: before the components are defined, this is the
 * single child of the content element, after it the content element, which replaces the child.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<number[][]>}
 */
async function getPositionsOfParts(page) {
  return page.evaluate(async () => {
    await document.getElementById('element').updateComplete;
    const parts = [...document.querySelectorAll('.part')];
    const parent = parts[0].parentElement.getBoundingClientRect();
    return parts.map((part) => {
      const rect = part.getBoundingClientRect();
      return [rect.x - parent.x, rect.y - parent.y, rect.width, rect.height].map(Math.round);
    });
  });
}

// the layouts of the single child, which the content element takes when it replaces the child
for (const [layout, style] of [
  ['a grid with rows', 'display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: 300px auto;'],
  ['a grid with a gap and without rows', 'display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;'],
  ['a grid that adds columns', 'display: grid; grid-auto-flow: column; grid-auto-columns: 200px;'],
  ['a flex box with space between its items', 'display: flex; justify-content: space-between;'],
]) {
  test(`ve-content-element keeps the positions of its content in ${layout}`, async () => {
    const page = await browser.newPage({viewport: {width: 800, height: 600}});
    await serve(page, `
      <ve-content-area id="area" colPos="0" columnName="Main" target="1">
        <ve-content-element id="element" table="tt_content" uid="1" pid="1" colPos="0" elementName="Products" canModifyRecord canBeMoved>
          <section style="${style}">
            ${'<div class="part" style="width: 150px; height: 50px;"></div>'.repeat(3)}
          </section>
        </ve-content-element>
      </ve-content-area>`);
    await page.goto('http://content-element.test/');
    const positionsWithoutVisualEditor = await getPositionsOfParts(page);

    await importDragAndDrop(page.mainFrame());

    assert.deepEqual(await getPositionsOfParts(page), positionsWithoutVisualEditor);
    await page.close();
  });
}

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
    // the page takes the drop and hands it to the drop zone of the target (drop-targeting.js)
    dropZone.drop(event);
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

// three elements one below the other in a column of the page, two children each, so they are not replaced
const elementsInColumn = `
  <div style="margin: 50px; width: 400px;">
    <ve-content-area id="area" colPos="0" columnName="Main" target="1">
      ${[1, 2, 3].map(uid => `
        <ve-content-element id="tt_content:${uid}" table="tt_content" uid="${uid}" pid="1" colPos="0" elementName="Text ${uid}" canModifyRecord canBeMoved style="display: block; height: 80px; margin-bottom: 20px;">
          <p id="text${uid}" style="margin: 0;">Text ${uid}</p>
          <p style="margin: 0;"></p>
        </ve-content-element>`).join('')}
    </ve-content-area>
  </div>
  <div style="height: 400px;"></div>`;

/**
 * @param {string} body
 * @returns {Promise<import('playwright').Page>}
 */
async function openPageWithDragAndDrop(body) {
  const page = await openPage(body);
  await importDragAndDrop(page.mainFrame());
  return page;
}

/**
 * @param {import('playwright').Frame} frame
 * @returns {Promise<void>}
 */
async function importDragAndDrop(frame) {
  await frame.evaluate(() => Promise.all([
    import('@typo3/visual-editor/Frontend/components/ve-content-element'),
    import('@typo3/visual-editor/Frontend/components/ve-content-area'),
    import('@typo3/visual-editor/Frontend/components/ve-drag-handle'),
    import('@typo3/visual-editor/Frontend/components/ve-drop-zone'),
  ]));
}

/**
 * Picks the content element up by its action bar and moves the mouse to the point, without letting it go.
 *
 * @param {import('playwright').Page} page
 * @param {number} uid
 * @param {{x: number, y: number}} point in the viewport of the page
 * @param {import('playwright').Frame} frame that shows the content element
 * @returns {Promise<void>}
 */
async function dragTo(page, uid, point, frame = page.mainFrame()) {
  await frame.hover(`#text${uid}`);
  const handle = await frame.locator(`ve-drag-handle[uid="${uid}"]`).boundingBox();
  await page.mouse.move(handle.x + 10, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 20, handle.y + 20, {steps: 3});
  await page.mouse.move(point.x, point.y, {steps: 5});
  // the moves in steps do not reach the page as dragover events, each of these moves does
  await page.mouse.move(point.x, point.y + 1);
  await page.mouse.move(point.x, point.y);
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{order: string[], changes: number}>}
 */
async function getOrderAndChanges(page) {
  return page.evaluate(async () => ({
    order: [...document.getElementById('area').children].map(child => child.id),
    changes: (await import('@typo3/visual-editor/Frontend/stores/data-handler-store')).dataHandlerStore.changesCount,
  }));
}

test('ve-content-element moves to the drop line nearest to the mouse, without hitting a drop zone', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  // 50px below the last element, where no drop zone is
  await dragTo(page, 1, {x: 250, y: 380});
  await page.mouse.up();

  assert.deepEqual(await getOrderAndChanges(page), {order: ['tt_content:2', 'tt_content:3', 'tt_content:1'], changes: 1});
  await page.close();
});

test('ve-content-element stays in its place when it is dropped on itself', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await dragTo(page, 2, {x: 250, y: 190});
  await page.mouse.up();

  assert.deepEqual(await getOrderAndChanges(page), {order: ['tt_content:1', 'tt_content:2', 'tt_content:3'], changes: 0});
  await page.close();
});

test('ve-content-element is dimmed while it is dragged', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await dragTo(page, 1, {x: 250, y: 380});
  const whileDragged = await page.evaluate(() => document.getElementById('tt_content:1').classList.contains('ve-dragged'));
  await page.mouse.up();
  const afterDrop = await page.evaluate(() => document.getElementById('tt_content:1').classList.contains('ve-dragged'));

  assert.deepEqual([whileDragged, afterDrop], [true, false]);
  await page.close();
});

test('ve-content-element moves to the drop line nearest to the mouse, also when it is dropped on an embedded video', async () => {
  // the first element embeds a frame, for example a video, from 68px to 128px
  const page = await openPageWithDragAndDrop(elementsInColumn.replace(
    '<p style="margin: 0;"></p>',
    '<iframe srcdoc="Video" style="display: block; width: 380px; height: 60px; border: 0;"></iframe>',
  ));

  await dragTo(page, 3, {x: 250, y: 120});
  await page.mouse.up();

  assert.deepEqual(await getOrderAndChanges(page), {order: ['tt_content:1', 'tt_content:3', 'tt_content:2'], changes: 1});
  await page.close();
});

test('ve-content-element keeps the drop lines in the gaps when an element changes its size while it is dragged', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await dragTo(page, 3, {x: 250, y: 60});
  // for example an image that loads while the page scrolls
  await page.evaluate(() => {
    document.getElementById('tt_content:1').style.height = '200px';
  });
  await page.mouse.move(250, 62);
  const gapAndLine = await page.evaluate(async () => {
    const element = document.getElementById('tt_content:1');
    const dropZone = element.shadowRoot.querySelector('ve-drop-zone');
    // the browser reports the new size before it draws the next frame
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await dropZone.updateComplete;
    return {
      gap: [element.getBoundingClientRect().bottom, document.getElementById('tt_content:2').getBoundingClientRect().top],
      line: Math.round(dropZone.getLineRect().top + dropZone.getLineRect().height / 2),
    };
  });
  await page.mouse.up();

  assert.deepEqual(gapAndLine, {gap: [250, 270], line: 260});
  await page.close();
});

test('ve-content-element asks before it copies, when the Ctrl key is pressed while it is dropped at the nearest line', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await page.keyboard.down('Control');
  await dragTo(page, 1, {x: 250, y: 380});
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.locator('.test-modal').waitFor({timeout: 1000});

  assert.deepEqual(await getOrderAndChanges(page), {order: ['tt_content:1', 'tt_content:2', 'tt_content:3'], changes: 0});
  await page.close();
});

/**
 * @param {number} uid
 * @param {{colPos?: number, style?: string, content?: string, elementName?: string, CType?: string}} options
 * @returns {string}
 */
function draggableElement(uid, {colPos = 0, style = 'height: 80px; margin-bottom: 20px;', content = '<p style="margin: 0;"></p>', elementName = `Text ${uid}`, CType = 'text'} = {}) {
  return `
    <ve-content-element id="tt_content:${uid}" table="tt_content" uid="${uid}" pid="1" colPos="${colPos}" CType="${CType}" elementName="${elementName}" canModifyRecord canBeMoved style="display: block; ${style}">
      <p id="text${uid}" style="margin: 0;">Text ${uid}</p>
      ${content}
    </ve-content-element>`;
}

// two columns side by side, from 50px to 350px and from 390px to 690px
const elementsInTwoColumns = `
  <div style="display: flex; gap: 40px; margin: 50px;">
    <div style="width: 300px;">
      <ve-content-area id="left" colPos="0" columnName="Left" target="1">${draggableElement(1)}${draggableElement(2)}</ve-content-area>
    </div>
    <div style="width: 300px;">
      <ve-content-area id="right" colPos="1" columnName="Right" target="1">${draggableElement(3, {colPos: 1})}${draggableElement(4, {colPos: 1})}</ve-content-area>
    </div>
  </div>
  <div style="height: 400px;"></div>`;

/**
 * @param {import('playwright').Page} page
 * @param {string[]} ids of the content areas
 * @returns {Promise<Record<string, string[]>>} the ids of the elements in each content area
 */
async function getChildrenOfAreas(page, ids) {
  return page.evaluate(ids => Object.fromEntries(ids.map(id => [id, [...document.getElementById(id).children].map(child => child.id)])), ids);
}

test('ve-content-element moves to the drop line nearest to the mouse in the column under the mouse', async () => {
  const page = await openPageWithDragAndDrop(elementsInTwoColumns);

  // in the right column, 10px below the line between element 3 (50px..130px) and element 4 (150px..230px)
  await dragTo(page, 1, {x: 540, y: 150});
  await page.mouse.up();

  assert.deepEqual(await getChildrenOfAreas(page, ['left', 'right']), {
    left: ['tt_content:2'],
    right: ['tt_content:3', 'tt_content:1', 'tt_content:4'],
  });
  assert.equal(await page.evaluate(() => document.getElementById('tt_content:1').getAttribute('colPos')), '1');
  await page.close();
});

// a container with a column in the column of the page; the column of the container has space below its element
const elementsWithContainer = `
  <div style="margin: 50px; width: 500px;">
    <ve-content-area id="area" colPos="0" columnName="Main" target="1">
      ${draggableElement(1)}
      ${draggableElement(2, {style: 'padding: 20px; margin-bottom: 20px;', content: `
        <div style="padding-bottom: 60px;">
          <ve-content-area id="inner" colPos="200" columnName="Inner" target="1" tx_container_parent="2">${draggableElement(3, {colPos: 200})}</ve-content-area>
        </div>`})}
      ${draggableElement(4)}
    </ve-content-area>
  </div>
  <div style="height: 400px;"></div>`;

test('ve-content-element moves into the column of a container under the mouse, also when a line of the page is nearer', async () => {
  const page = await openPageWithDragAndDrop(elementsWithContainer);
  const inner = await page.locator('#inner').boundingBox();
  const container = await page.locator('[id="tt_content:2"]').boundingBox();

  // 5px above the bottom of the column of the container: 55px below its last element, 35px above the line after the container
  const point = {x: inner.x + inner.width / 2, y: inner.y + inner.height - 5};
  assert.equal(Math.round(container.y + container.height + 10 - point.y), 35);
  await dragTo(page, 1, point);
  await page.mouse.up();

  assert.deepEqual(await getChildrenOfAreas(page, ['area', 'inner']), {
    area: ['tt_content:2', 'tt_content:4'],
    inner: ['tt_content:3', 'tt_content:1'],
  });
  await page.close();
});

// in a workspace or in a translation, the uid of the container is not the uid in tx_container_parent of its column:
// tx_container_parent is the uid of the live record in the default language
const elementsWithTranslatedContainer = `
  <div style="margin: 50px; width: 500px;">
    <ve-content-area id="area" colPos="0" columnName="Main" target="1">
      ${draggableElement(1)}
      <ve-content-element id="tt_content:12" table="tt_content" uid="12" scrollPositionId="tt_content:2" pid="1" colPos="0" CType="container" elementName="Container" canModifyRecord style="display: block; padding: 20px;">
        <p style="margin: 0;">Container</p>
        <ve-content-area id="inner" colPos="200" columnName="Inner" target="1" tx_container_parent="2">
          <ve-content-element id="tt_content:13" table="tt_content" uid="13" pid="1" colPos="200" tx_container_parent="2" CType="text" elementName="Text 13" canModifyRecord canBeMoved style="display: block; height: 80px;">
            <p style="margin: 0;">Text 13</p>
          </ve-content-element>
        </ve-content-area>
      </ve-content-element>
    </ve-content-area>
  </div>`;

test('ve-drop-zone in the column of a container finds the container also when its uid is not tx_container_parent', async () => {
  const page = await openPageWithDragAndDrop(elementsWithTranslatedContainer);

  const dropZones = await page.evaluate(async () => {
    // the start of the column of the container, and the line after the element in it
    const hosts = [document.getElementById('inner'), document.getElementById('tt_content:13')];
    const dropZones = hosts.map(host => host.shadowRoot.querySelector('ve-drop-zone'));
    await Promise.all(dropZones.map(dropZone => dropZone.updateComplete));
    return dropZones.map(dropZone => ({
      values: dropZone.getLabelVariants()[0].parts.filter(part => part.type === 'value').map(part => part.text),
      containerScrollPositionId: dropZone.getContainerScrollPositionId(),
    }));
  });

  assert.deepEqual(dropZones, [
    {values: ['Container', 'Inner'], containerScrollPositionId: 'tt_content:2'},
    {values: ['Text 13', 'Container', 'Inner'], containerScrollPositionId: 'tt_content:2'},
  ]);
  await page.close();
});

test('ve-drop-zone hides the drop lines in the container the editor drags', async () => {
  const page = await openPageWithDragAndDrop(elementsWithContainer);

  await dragTo(page, 2, {x: 300, y: 500});
  const visible = await page.evaluate(async () => {
    // the start of the column of the container, the line after the element in it, and the line after the last element of the page
    const hosts = [document.getElementById('inner'), document.getElementById('tt_content:3'), document.getElementById('tt_content:4')];
    const dropZones = hosts.map(host => host.shadowRoot.querySelector('ve-drop-zone'));
    await Promise.all(dropZones.map(dropZone => dropZone.updateComplete));
    return dropZones.map(dropZone => dropZone.shadowRoot.querySelector('.dropArea.visible') !== null);
  });
  await page.mouse.up();

  assert.deepEqual(visible, [false, false, true]);
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{visibleLines: number, targets: number, dragged: number}>}
 */
async function getDragState(page) {
  return page.evaluate(async () => {
    const dropZones = [document.getElementById('area'), ...document.querySelectorAll('ve-content-element')].map(host => host.shadowRoot.querySelector('ve-drop-zone'));
    await Promise.all(dropZones.map(dropZone => dropZone.updateComplete));
    return {
      visibleLines: dropZones.filter(dropZone => dropZone.shadowRoot.querySelector('.dropArea.visible')).length,
      targets: dropZones.filter(dropZone => dropZone.isTarget).length,
      dragged: document.querySelectorAll('.ve-dragged').length,
    };
  });
}

test('ve-content-element removes the drop lines and does not move when the editor cancels the drag', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await dragTo(page, 1, {x: 250, y: 380});
  const whileDragged = await getDragState(page);
  // the browser ends the drag without a drop when the editor presses Escape
  await page.evaluate(() => {
    const handle = document.getElementById('tt_content:1').shadowRoot.querySelector('ve-drag-handle');
    handle.dispatchEvent(new DragEvent('dragend', {bubbles: true, composed: true}));
  });
  await page.mouse.up();

  // the lines after element 2 and after element 3
  assert.deepEqual(whileDragged, {visibleLines: 2, targets: 1, dragged: 1});
  assert.deepEqual(await getDragState(page), {visibleLines: 0, targets: 0, dragged: 0});
  assert.deepEqual(await getOrderAndChanges(page), {order: ['tt_content:1', 'tt_content:2', 'tt_content:3'], changes: 0});
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{targets: string[], labels: number}>} the content elements before the lines of the targets, and
 *   the labels on the lines
 */
async function getTargetsAndLabels(page) {
  return page.evaluate(async () => {
    const dropZones = [document.getElementById('area'), ...document.querySelectorAll('ve-content-element')].map(host => host.shadowRoot.querySelector('ve-drop-zone'));
    await Promise.all(dropZones.map(dropZone => dropZone.updateComplete));
    return {
      targets: dropZones.filter(dropZone => dropZone.isTarget).map(dropZone => dropZone.getRootNode().host.id),
      labels: dropZones.filter(dropZone => dropZone.shadowRoot.querySelector('.label')).length,
    };
  });
}

// in the TYPO3 backend, the page is in a frame: the mouse leaves the page when it goes over the backend next to it
const outsideOfPage = {x: -20, y: 380};

test('ve-drop-zone removes the target and its label when the mouse leaves the page, and finds it again when the mouse comes back', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await dragTo(page, 1, {x: 250, y: 380});
  const beforeLeave = await getTargetsAndLabels(page);
  await moveDragTo(page, outsideOfPage);
  const outside = await getTargetsAndLabels(page);
  await moveDragTo(page, {x: 250, y: 380});
  const back = await getTargetsAndLabels(page);
  await page.mouse.up();

  assert.deepEqual(beforeLeave, {targets: ['tt_content:3'], labels: 1});
  assert.deepEqual(outside, {targets: [], labels: 0});
  assert.deepEqual(back, {targets: ['tt_content:3'], labels: 1});
  await page.close();
});

test('ve-drop-zone keeps the target when the mouse goes from element to element on the page in Safari, which gives no relatedTarget', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await dragTo(page, 1, {x: 250, y: 380});
  // the dragleave event of Safari when the mouse goes from element 3 to the space below it
  await page.evaluate(() => {
    document.getElementById('tt_content:3').dispatchEvent(new DragEvent('dragleave', {bubbles: true, composed: true, clientX: 250, clientY: 340}));
  });
  const afterLeave = await getTargetsAndLabels(page);
  await page.mouse.up();

  assert.deepEqual(afterLeave, {targets: ['tt_content:3'], labels: 1});
  await page.close();
});

/**
 * Opens the page in a frame of the TYPO3 backend, see backendHtml.
 *
 * @param {string} body
 * @returns {Promise<{page: import('playwright').Page, frame: import('playwright').Frame}>}
 */
async function openPageInBackend(body) {
  const page = await browser.newPage({viewport: {width: 800, height: 600}});
  await serve(page, body);
  // the load event of the backend waits for the page in the frame
  await page.goto('http://content-element.test/backend');
  const frame = page.frame({url: 'http://content-element.test/'});
  await importDragAndDrop(frame);
  return {page, frame};
}

test('ve-drop-zone removes the target and its label when the mouse goes onto a part of the backend over the frame of the page', async () => {
  const {page, frame} = await openPageInBackend(elementsInColumn);

  // the frame starts 100px from the left: near the line after element 1, at 140px in the frame
  await dragTo(page, 3, {x: 350, y: 140}, frame);
  const beforeLeave = await getTargetsAndLabels(frame);
  // on the doc header, over element 1 in the frame
  await page.mouse.move(350, 60, {steps: 5});
  await page.mouse.move(350, 61);
  await page.mouse.move(350, 60);
  const onBackend = await getTargetsAndLabels(frame);
  await page.mouse.move(350, 140, {steps: 5});
  await page.mouse.move(350, 141);
  await page.mouse.move(350, 140);
  const back = await getTargetsAndLabels(frame);
  await page.mouse.up();

  assert.deepEqual(beforeLeave, {targets: ['tt_content:1'], labels: 1});
  assert.deepEqual(onBackend, {targets: [], labels: 0});
  assert.deepEqual(back, {targets: ['tt_content:1'], labels: 1});
  await page.close();
});

test('ve-content-element does not move when it is dropped after the mouse left the page', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  await dragTo(page, 1, {x: 250, y: 380});
  await moveDragTo(page, outsideOfPage);
  await page.mouse.up();

  assert.deepEqual(await getDragState(page), {visibleLines: 0, targets: 0, dragged: 0});
  assert.deepEqual(await getOrderAndChanges(page), {order: ['tt_content:1', 'tt_content:2', 'tt_content:3'], changes: 0});
  await page.close();
});

/**
 * A container without padding and space between its columns, at the full width of the screen. The columns are at the
 * top and at the bottom of the container, the elements fill the columns.
 *
 * @param {number} uid
 * @param {[number, number[]][]} columns the colPos and the uids of the elements of each column
 * @returns {string}
 */
function tightContainer(uid, columns) {
  const areas = columns.map(([colPos, uids]) => `
    <div style="flex: 1;">
      <ve-content-area id="column${uid}-${colPos}" colPos="${colPos}" columnName="Column ${colPos}" target="1" tx_container_parent="${uid}">
        ${uids.map(child => draggableElement(child, {colPos, style: 'height: 60px;'})).join('')}
      </ve-content-area>
    </div>`);
  return `
    <ve-content-element id="tt_content:${uid}" table="tt_content" uid="${uid}" pid="1" colPos="0" elementName="Container ${uid}" canModifyRecord canBeMoved style="display: block;">
      <div style="display: flex;">${areas.join('')}</div>
      <p id="text${uid}" style="position: absolute; top: 0; right: 0; margin: 0;">Container ${uid}</p>
    </ve-content-element>`;
}

// element 1 (50px..130px), container 2 with two columns (150px..210px), container 5 with one column (210px..270px) and
// element 7 (270px..350px), at the full width of the screen and without space between them
const tightContainers = `
  <div style="margin-top: 50px;">
    <ve-content-area id="area" colPos="0" columnName="Main" target="1">
      ${draggableElement(1)}
      ${tightContainer(2, [[200, [3]], [201, [4]]])}
      ${tightContainer(5, [[200, [6]]])}
      ${draggableElement(7, {style: 'height: 80px;'})}
    </ve-content-area>
  </div>
  <div style="height: 400px;"></div>`;

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{name: string, top: number, left: number, right: number, isTarget: boolean}[]>} the visible drop lines
 */
async function getDropLines(page) {
  return page.evaluate(async () => {
    const hosts = document.querySelectorAll('ve-content-area, ve-content-element');
    const dropZones = [...hosts].map(host => host.shadowRoot.querySelector('ve-drop-zone')).filter(dropZone => dropZone);
    await Promise.all(dropZones.map(dropZone => dropZone.updateComplete));
    return dropZones.filter(dropZone => dropZone.show).map((dropZone) => {
      const host = dropZone.getRootNode().host;
      const line = dropZone.getLineRect();
      return {
        name: `${dropZone.isTop ? 'start of' : 'after'} ${host.id}`,
        top: Math.round(line.top + line.height / 2),
        left: Math.round(line.left),
        right: Math.round(line.right),
        isTarget: dropZone.isTarget,
      };
    });
  });
}

/**
 * Moves the mouse to the point while the content element is dragged.
 *
 * @param {import('playwright').Page} page
 * @param {{x: number, y: number}} point
 * @returns {Promise<string|undefined>} the name of the drop line of the target, see getDropLines()
 */
async function moveDragTo(page, point) {
  await page.mouse.move(point.x, point.y + 1);
  await page.mouse.move(point.x, point.y);
  return (await getDropLines(page)).find(line => line.isTarget)?.name;
}

test('ve-drop-zone draws the drop lines on the border of two containers one below the other, in the order of the document', async () => {
  const page = await openPageWithDragAndDrop(tightContainers);

  await dragTo(page, 1, {x: 200, y: 400});
  const lines = (await getDropLines(page)).filter(line => line.top > 190 && line.top < 230).sort((a, b) => a.top - b.top || a.left - b.left);
  await page.mouse.up();

  assert.deepEqual(lines.map(({name, top}) => ({name, top})), [
    {name: 'after tt_content:3', top: 200},
    {name: 'after tt_content:4', top: 200},
    {name: 'after tt_content:2', top: 210},
    {name: 'start of column5-200', top: 220},
  ]);
  await page.close();
});

test('ve-content-element reaches each drop line on the border of two containers when the mouse moves a few pixels', async () => {
  const page = await openPageWithDragAndDrop(tightContainers);

  await dragTo(page, 1, {x: 200, y: 400});
  const targets = [];
  for (const point of [{x: 200, y: 199}, {x: 600, y: 199}, {x: 200, y: 210}, {x: 600, y: 221}, {x: 200, y: 266}, {x: 200, y: 274}]) {
    targets.push(await moveDragTo(page, point));
  }
  await page.mouse.up();

  assert.deepEqual(targets, [
    'after tt_content:3',
    'after tt_content:4',
    'after tt_content:2',
    'start of column5-200',
    'after tt_content:6',
    'after tt_content:5',
  ]);
  await page.close();
});

test('ve-drop-zone keeps the drop lines of a container at the full width of the screen on the screen', async () => {
  const page = await openPageWithDragAndDrop(tightContainers);

  await dragTo(page, 1, {x: 400, y: 400});
  const lines = await getDropLines(page);
  await page.mouse.up();

  // the round ends and the ring of the lines are on the screen
  assert.deepEqual(lines.filter(line => line.left < 4 || line.right > 796), []);
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{crossingLines: number, coveredPoints: number}>} how many other lines cross the label of the target,
 *   and at how many points of the label an other element is on top
 */
async function getCoverOfLabel(page) {
  return page.evaluate(() => {
    const hosts = document.querySelectorAll('ve-content-area, ve-content-element');
    const dropZones = [...hosts].map(host => host.shadowRoot.querySelector('ve-drop-zone')).filter(dropZone => dropZone?.show);
    // the mouse pointer goes through the lines, elementFromPoint() only finds them with pointer events
    for (const dropZone of dropZones) {
      dropZone.shadowRoot.append(Object.assign(document.createElement('style'), {textContent: '.dropArea, .label {pointer-events: auto !important;}'}));
    }
    const target = dropZones.find(dropZone => dropZone.isTarget);
    const label = target.shadowRoot.querySelector('.label').getBoundingClientRect();
    const crossingLines = dropZones.filter((dropZone) => {
      const line = dropZone.getLineRect();
      return dropZone !== target && line.bottom > label.top && line.top < label.bottom;
    }).length;
    let coveredPoints = 0;
    // without the round ends of the label
    for (let x = label.left + label.height; x < label.right - label.height; x += 10) {
      for (let y = label.top + 0.5; y < label.bottom; y++) {
        const element = target.shadowRoot.elementFromPoint(x, y);
        if (!target.shadowRoot.querySelector('.label').contains(element)) {
          coveredPoints++;
        }
      }
    }
    return {crossingLines, coveredPoints};
  });
}

test('ve-drop-zone draws the label of the target over the other drop lines', async () => {
  const page = await openPageWithDragAndDrop(tightContainers);

  await dragTo(page, 1, {x: 400, y: 400});
  const target = await moveDragTo(page, {x: 400, y: 210});
  const cover = await getCoverOfLabel(page);
  await page.mouse.up();

  assert.equal(target, 'after tt_content:2');
  assert.ok(cover.crossingLines >= 2, `${cover.crossingLines} lines cross the label`);
  assert.equal(cover.coveredPoints, 0);
  await page.close();
});

test('ve-content-element moves to the line after a container that fills the whole width of the screen', async () => {
  const page = await openPageWithDragAndDrop(tightContainers);

  await dragTo(page, 1, {x: 400, y: 210});
  await page.mouse.up();

  assert.deepEqual(await getChildrenOfAreas(page, ['area', 'column5-200']), {
    'area': ['tt_content:2', 'tt_content:1', 'tt_content:5', 'tt_content:7'],
    'column5-200': ['tt_content:6'],
  });
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<Record<string, string>>} the opacity of each visible drop line at the end of its transition, by the
 *   name of getDropLines()
 */
async function getOpacityOfDropLines(page) {
  return page.evaluate(async () => {
    const hosts = document.querySelectorAll('ve-content-area, ve-content-element');
    const dropZones = [...hosts].map(host => host.shadowRoot.querySelector('ve-drop-zone')).filter(dropZone => dropZone?.show);
    await Promise.all(dropZones.map(dropZone => dropZone.updateComplete));
    const lines = dropZones.map(dropZone => dropZone.shadowRoot.querySelector('.dropArea'));
    await Promise.all(lines.flatMap(line => line.getAnimations().map(animation => animation.finished)));
    return Object.fromEntries(dropZones.map((dropZone, index) => {
      const name = `${dropZone.isTop ? 'start of' : 'after'} ${dropZone.getRootNode().host.id}`;
      return [name, getComputedStyle(lines[index]).opacity];
    }));
  });
}

test('ve-drop-zone dims the spread drop lines away from the target, so that they do not look like struck-through text', async () => {
  const page = await openPageWithDragAndDrop(tightContainers);

  await dragTo(page, 1, {x: 400, y: 400});
  const target = await moveDragTo(page, {x: 400, y: 210});
  const opacity = await getOpacityOfDropLines(page);
  await page.mouse.up();

  assert.equal(target, 'after tt_content:2');
  const names = ['after tt_content:3', 'start of column5-200', 'after tt_content:6', 'after tt_content:5', 'after tt_content:7'];
  assert.deepEqual(names.map(name => [name, opacity[name]]), [
    // the group of the target
    ['after tt_content:3', '0.8'],
    ['start of column5-200', '0.8'],
    // the group on the border of container 5 and element 7
    ['after tt_content:6', '0.35'],
    ['after tt_content:5', '0.35'],
    // a line that is not spread
    ['after tt_content:7', '0.8'],
  ]);
  await page.close();
});

/**
 * @param {{width: number, elementName?: string, columnName: string, fontFamily?: string}} options
 * @returns {string}
 */
function elementsWithNames({width, elementName, columnName, fontFamily = 'serif'}) {
  return `
    <div style="margin: 50px; width: ${width}px; font-family: ${fontFamily};">
      <ve-content-area id="area" colPos="0" columnName="${columnName}" target="1">
        ${[1, 2, 3].map(uid => draggableElement(uid, {elementName})).join('')}
      </ve-content-area>
    </div>
    <div style="height: 400px;"></div>`;
}

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{text: string, isCut: boolean, left: number, right: number, line: {left: number, right: number}}|null>}
 */
async function getLabelOfTarget(page) {
  return page.evaluate(async () => {
    const dropZones = [document.getElementById('area'), ...document.querySelectorAll('ve-content-element')].map(host => host.shadowRoot.querySelector('ve-drop-zone'));
    const target = dropZones.find(dropZone => dropZone.isTarget);
    await target.updateComplete;
    const label = target.shadowRoot.querySelector('.label');
    if (!label) {
      return null;
    }
    const rect = label.getBoundingClientRect();
    const line = target.getLineRect();
    return {
      text: label.textContent.replace(/\s+/g, ' ').trim(),
      isCut: label.scrollWidth > label.clientWidth,
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      line: {left: Math.round(line.left), right: Math.round(line.right)},
    };
  });
}

test('ve-drop-zone shows the whole label on a long drop line', async () => {
  const page = await openPageWithDragAndDrop(elementsWithNames({width: 700, elementName: 'Regular Text Element', columnName: 'Content area'}));

  // below the last element, where the line is 700px long
  await dragTo(page, 1, {x: 400, y: 380});
  const label = await getLabelOfTarget(page);
  await page.mouse.up();

  assert.equal(label.text, 'frontend.after Regular Text Element frontend.inColumn Content area');
  assert.equal(label.isCut, false);
  assert.ok(label.right - label.left > 320, `the label is ${label.right - label.left}px wide`);
  // on the middle of the line
  assert.equal(label.left + label.right, label.line.left + label.line.right);
  await page.close();
});

test('ve-drop-zone fits the label of a drop line in the font of the page, so it is not cut', async () => {
  // at the largest size, the label is 304px wide in this font, the space on the label is 300px
  const page = await openPageWithDragAndDrop(elementsWithNames({width: 250, columnName: 'Main', fontFamily: 'monospace'}));

  await dragTo(page, 1, {x: 175, y: 380});
  const label = await getLabelOfTarget(page);
  await page.mouse.up();

  assert.deepEqual({text: label.text, isCut: label.isCut}, {text: 'frontend.after Text 3 frontend.inColumn Main', isCut: false});
  await page.close();
});

test('ve-drop-zone cuts the label of a drop line on a narrow screen, and keeps it on the screen', async () => {
  const page = await openPageWithDragAndDrop(elementsWithNames({width: 200, elementName: 'Text', columnName: 'Content area with a name that is too long for a narrow screen'}));
  await page.setViewportSize({width: 300, height: 600});

  await dragTo(page, 1, {x: 150, y: 380});
  const label = await getLabelOfTarget(page);
  await page.mouse.up();

  assert.ok(label, 'the label is shown');
  assert.equal(label.isCut, true);
  assert.ok(label.left >= 8 && label.right <= 292, `the label is from ${label.left}px to ${label.right}px`);
  await page.close();
});

test('ve-content-element keeps its landing flash when an animation of the site in it ends', async () => {
  // a site fades the text in, also again when the element moves
  const page = await openPageWithDragAndDrop(`
    <style>
      @keyframes fade-in {
        from {
          opacity: 0;
        }
      }

      #text1 {
        animation: fade-in 0.1s;
      }
    </style>
    ${elementsInColumn}`);

  await dragTo(page, 1, {x: 250, y: 380});
  await page.mouse.up();
  await page.waitForTimeout(300);
  const whileFlashing = await page.evaluate(() => document.getElementById('tt_content:1').classList.contains('ve-landed'));
  await page.waitForTimeout(1000);
  const afterFlash = await page.evaluate(() => document.getElementById('tt_content:1').classList.contains('ve-landed'));

  assert.deepEqual({whileFlashing, afterFlash}, {whileFlashing: true, afterFlash: false});
  await page.close();
});

/**
 * Two columns side by side like elementsInTwoColumns, the right column has the restriction for the type of content.
 *
 * @param {string} restriction the attribute of the right column
 * @returns {string}
 */
function elementsInTwoColumnsWithRestriction(restriction) {
  return `
    <div style="display: flex; gap: 40px; margin: 50px;">
      <div style="width: 300px;">
        <ve-content-area id="left" colPos="0" columnName="Left" target="1">${draggableElement(1)}${draggableElement(2)}</ve-content-area>
      </div>
      <div style="width: 300px;">
        <ve-content-area id="right" colPos="1" columnName="Right" target="1" ${restriction}>${draggableElement(3, {colPos: 1, CType: 'image'})}${draggableElement(4, {colPos: 1, CType: 'image'})}</ve-content-area>
      </div>
    </div>
    <div style="height: 400px;"></div>`;
}

for (const [name, restriction] of [
  ['does not allow the type of the element', 'disallowedContentTypes="header, text"'],
  ['allows only other types', 'allowedContentTypes="header, image"'],
]) {
  test(`ve-content-element does not move into a column under the mouse that ${name}`, async () => {
    const page = await openPageWithDragAndDrop(elementsInTwoColumnsWithRestriction(restriction));

    // in the right column, on the bottom of element 4 (150px..230px), 10px above the line after element 2
    await dragTo(page, 1, {x: 540, y: 230});
    const lines = await getDropLines(page);
    await page.mouse.up();

    assert.deepEqual(lines.map(({name, isTarget}) => ({name, isTarget})), [{name: 'after tt_content:2', isTarget: true}]);
    assert.deepEqual(await getChildrenOfAreas(page, ['left', 'right']), {
      left: ['tt_content:2', 'tt_content:1'],
      right: ['tt_content:3', 'tt_content:4'],
    });
    assert.deepEqual(await page.evaluate(async () => {
      const {dataHandlerStore} = await import('@typo3/visual-editor/Frontend/stores/data-handler-store');
      return dataHandlerStore.cmdArray.map(cmd => cmd.tt_content[1].move.update.colPos);
    }), [0]);
    await page.close();
  });
}

test('ve-content-element moves to the drop line nearest to the mouse, also over an element of the site that stops the drag events', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);
  // for example the upload form of a site, which takes the files that are dropped on it
  await page.evaluate(() => {
    const form = document.getElementById('area').parentElement;
    for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
      form.addEventListener(type, event => event.stopPropagation());
    }
  });

  // in element 3 (250px..330px), 20px above the line after it
  await dragTo(page, 1, {x: 250, y: 320});
  const target = (await getDropLines(page)).find(line => line.isTarget)?.name;
  await page.mouse.up();

  assert.equal(target, 'after tt_content:3');
  assert.deepEqual(await getOrderAndChanges(page), {order: ['tt_content:2', 'tt_content:3', 'tt_content:1'], changes: 1});
  await page.close();
});

/**
 * @param {import('playwright').Page} page
 * @param {{x: number, y: number}} point
 * @returns {Promise<string>} the drop effect of the dragover event at the point, the browser shows it at the mouse
 */
async function getDropEffectAt(page, point) {
  await page.evaluate(() => {
    window.addEventListener('dragover', (event) => {
      window.lastDropEffect = event.dataTransfer.dropEffect;
    }, {once: true});
  });
  await moveDragTo(page, point);
  return page.evaluate(() => window.lastDropEffect);
}

test('ve-content-element shows at the mouse that it cannot be dropped on its own place, and that it can be moved to a line', async () => {
  const page = await openPageWithDragAndDrop(elementsInColumn);

  // on element 2 (150px..230px)
  await dragTo(page, 2, {x: 250, y: 190});
  const onItself = await getDropEffectAt(page, {x: 250, y: 190});
  const nearLine = await getDropEffectAt(page, {x: 250, y: 380});
  await page.mouse.up();

  assert.deepEqual({onItself, nearLine}, {onItself: 'none', nearLine: 'move'});
  await page.close();
});

// a slider in a container: the frame of the slider is 300px wide and shows only the first slide, the second slide is
// cut off at the right of the frame, from 350px to 650px
const elementsWithSlider = `
  <div style="margin: 50px; width: 300px;">
    <ve-content-area id="area" colPos="0" columnName="Main" target="1">
      ${draggableElement(1)}
      ${draggableElement(2, {style: 'margin-bottom: 20px;', content: `
        <div style="overflow: hidden;">
          <div style="display: flex; width: 600px;">
            <div style="width: 300px;">
              <ve-content-area id="slide1" colPos="200" columnName="Slide 1" target="1" tx_container_parent="2">${draggableElement(3, {colPos: 200})}</ve-content-area>
            </div>
            <div style="width: 300px;">
              <ve-content-area id="slide2" colPos="201" columnName="Slide 2" target="1" tx_container_parent="2">${draggableElement(4, {colPos: 201})}</ve-content-area>
            </div>
          </div>
        </div>`})}
    </ve-content-area>
  </div>
  <div style="height: 400px;"></div>`;

test('ve-content-element does not move to a drop line that is cut off, for example on a slide that a slider does not show', async () => {
  const page = await openPageWithDragAndDrop(elementsWithSlider);
  const slide2 = await page.locator('#slide2').boundingBox();

  // right of the frame of the slider, on the cut-off slide 2, near the line after element 4
  await dragTo(page, 1, {x: 500, y: slide2.y + slide2.height - 10});
  const target = (await getDropLines(page)).find(line => line.isTarget)?.name;
  await page.mouse.up();

  assert.equal(target, 'after tt_content:3');
  assert.deepEqual(await getChildrenOfAreas(page, ['area', 'slide1', 'slide2']), {
    area: ['tt_content:2'],
    slide1: ['tt_content:3', 'tt_content:1'],
    slide2: ['tt_content:4'],
  });
  await page.close();
});

/**
 * Counts the listeners of drag events on the window of the backend and on the window of the page in its frame.
 *
 * @param {import('playwright').Page} page with the backend, see openPageInBackend()
 * @returns {Promise<() => Promise<{page: number, backend: number}>>}
 */
async function listenerCounter(page) {
  const session = await page.context().newCDPSession(page);
  // the scripts of a page run in the default context of its frame
  const contextIds = new Map();
  session.on('Runtime.executionContextCreated', ({context}) => {
    if (!context.auxData.isDefault) {
      return;
    }
    contextIds.set(context.auxData.frameId, context.id);
  });
  await session.send('Runtime.enable');
  const {frameTree} = await session.send('Page.getFrameTree');
  const count = async (contextId) => {
    const {result} = await session.send('Runtime.evaluate', {expression: 'window', contextId});
    const {listeners} = await session.send('DOMDebugger.getEventListeners', {objectId: result.objectId});
    return listeners.filter(listener => ['dragover', 'dragleave', 'drop'].includes(listener.type)).length;
  };
  return async () => ({
    page: await count(contextIds.get(frameTree.childFrames[0].frame.id)),
    backend: await count(contextIds.get(frameTree.frame.id)),
  });
}

test('ve-content-element moves once on each drop of two drags one after the other, and removes the listeners after each drag', async () => {
  const {page, frame} = await openPageInBackend(elementsInColumn);
  const countListeners = await listenerCounter(page);
  const before = await countListeners();

  // the frame starts 100px from the left: near the line after the last element, at 340px in the frame; the doc header
  // lies over element 1
  await dragTo(page, 2, {x: 350, y: 380}, frame);
  const whileDragged = await countListeners();
  await page.mouse.up();
  const afterFirstDrop = await countListeners();
  // the moved element slides to its new place
  await page.waitForTimeout(500);
  await dragTo(page, 3, {x: 350, y: 380}, frame);
  await page.mouse.up();
  const afterSecondDrop = await countListeners();
  const moves = await frame.evaluate(async () => {
    const {dataHandlerStore} = await import('@typo3/visual-editor/Frontend/stores/data-handler-store');
    return dataHandlerStore.cmdArray.map(cmd => Object.entries(cmd.tt_content).map(([uid, actions]) => `${Object.keys(actions)} ${uid}`).join());
  });

  assert.ok(whileDragged.page > before.page, 'the page listens to the drag');
  assert.ok(whileDragged.backend > before.backend, 'the backend listens to the drag');
  assert.deepEqual(afterFirstDrop, before);
  assert.deepEqual(afterSecondDrop, before);
  assert.deepEqual(moves, ['move 2', 'move 3']);
  assert.deepEqual(await frame.evaluate(() => [...document.getElementById('area').children].map(child => child.id)), ['tt_content:1', 'tt_content:2', 'tt_content:3']);
  await page.close();
});
