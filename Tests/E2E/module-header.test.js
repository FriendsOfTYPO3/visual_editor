import {after, before, describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {baseUrl, instance, logIn, open, waitForEditor} from './backend.js';

/**
 * Opens the backend module of the Visual Editor on a small and on a large screen
 * and checks the space that the buttons in the header of the module use.
 * The site has a translation, thus the header also shows the selection of the language view.
 *
 * Start it with Build/Scripts/runTests.sh -s e2e, which prepares and serves the TYPO3 instance.
 */

const site = {identifier: 'languages', rootPageId: 4};
const smallScreen = {width: 390, height: 844};
const largeScreen = {width: 1440, height: 900};

/**
 * The buttons of the Visual Editor with a label, by their role and accessible name.
 * Without workspaces, there is no autosave button.
 */
const buttonsWithLabel = [
  {selector: 've-backend-save-button', role: 'button', name: 'Save'},
  {selector: 've-spotlight-toggle', role: 'switch', name: 'Spotlight'},
  {selector: 've-show-empty-toggle', role: 'switch', name: 'Show empty'},
  {selector: 've-show-hidden-toggle', role: 'switch', name: 'Show hidden'},
];

// TYPO3 v13 and v14 use different classes for the bar with the buttons of the module
const buttonBarSelector = ':is(.module-docheader-buttons, .module-docheader-bar-buttons)';

let browser;
let storageState;

/**
 * On a small screen, the backend shows its menu and the page tree over or beside the module.
 * Hides them, thus the module gets the width of the screen. TYPO3 v13 and v14 use different buttons for it.
 *
 * @param {import('playwright').Page} page
 */
async function hideMenuAndPageTree(page) {
  if (await page.locator('.scaffold-modulemenu-expanded').count() > 0) {
    await page.click('.t3js-topbar-button-modulemenu');
  }
  const hidePageTree = page.locator('.scaffold-content-navigation-switcher-close, typo3-backend-content-navigation-toggle[action="collapse"]');
  if (await hidePageTree.isVisible()) {
    await hidePageTree.click();
  }
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

/**
 * @param {{width: number, height: number}} viewport
 */
async function openModule(viewport) {
  const context = await browser.newContext({storageState, viewport});
  const page = await context.newPage();
  const moduleUrl = `${baseUrl}/typo3/module/web/edit?id=${site.rootPageId}`;
  const frame = await open(page, moduleUrl, () => waitForEditor(page, site.identifier));
  const moduleFrame = frame.parentFrame();
  for (const button of buttonsWithLabel) {
    await moduleFrame.locator(`${button.selector}:defined`).waitFor();
  }
  return {context, page, moduleFrame};
}

/**
 * Counts the rows of the visible buttons in the bar: a button that starts below the buttons before it starts a new row.
 *
 * @param {string} selector
 */
function countRowsOfButtons(selector) {
  const boxes = [...document.querySelector(selector).querySelectorAll('.btn')]
    .filter(button => button.checkVisibility())
    .map(button => button.getBoundingClientRect())
    .sort((a, b) => a.top - b.top);
  let rows = 0;
  let bottomOfRow = -Infinity;
  for (const box of boxes) {
    if (box.top < bottomOfRow) {
      continue;
    }
    rows++;
    bottomOfRow = box.bottom;
  }
  return rows;
}

/**
 * Returns the widths of the buttons with a label and of the button that shows the page, which has only an icon.
 *
 * @param {import('playwright').Frame} moduleFrame
 */
async function widthsOfButtons(moduleFrame) {
  const iconButton = await moduleFrame.locator(`${buttonBarSelector} [data-dispatch-action="TYPO3.WindowManager.localOpen"]`).boundingBox();
  const widths = {};
  for (const button of buttonsWithLabel) {
    widths[button.name] = (await moduleFrame.locator(button.selector).boundingBox()).width;
  }
  return {iconButton: iconButton.width, widths};
}

before(async () => {
  browser = await chromium.launch();
  storageState = await logIn(browser);
});

after(async () => {
  await browser?.close();
});

describe(`header of the backend module, TYPO3 v${instance.typo3MajorVersion}`, () => {
  describe('on a small screen', () => {
    let context;
    let moduleFrame;

    before(async () => {
      let page;
      ({context, page, moduleFrame} = await openModule(smallScreen));
      await hideMenuAndPageTree(page);
    });

    after(async () => {
      await context?.close();
    });

    test('the buttons fit in two rows', async () => {
      const rows = await moduleFrame.evaluate(countRowsOfButtons, buttonBarSelector);
      assert.ok(rows <= 2, `${rows} rows`);
    });

    test('the module does not scroll horizontally', async () => {
      const {scrollWidth, innerWidth} = await moduleFrame.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert.ok(scrollWidth <= innerWidth, `${scrollWidth} <= ${innerWidth}`);
    });

    test('the buttons show only their icon', async () => {
      const {iconButton, widths} = await widthsOfButtons(moduleFrame);
      for (const [name, width] of Object.entries(widths)) {
        assert.ok(width <= iconButton + 1, `${name}: ${width} <= ${iconButton}`);
      }
    });

    test('the buttons keep their accessible name', async () => {
      for (const button of buttonsWithLabel) {
        assert.ok(await moduleFrame.getByRole(button.role, {name: button.name, exact: true}).isVisible(), button.name);
      }
    });
  });

  describe('on a large screen', () => {
    let context;
    let moduleFrame;

    before(async () => {
      ({context, moduleFrame} = await openModule(largeScreen));
    });

    after(async () => {
      await context?.close();
    });

    test('the buttons show their label', async () => {
      const {iconButton, widths} = await widthsOfButtons(moduleFrame);
      for (const [name, width] of Object.entries(widths)) {
        assert.ok(width > iconButton + 1, `${name}: ${width} > ${iconButton}`);
      }
    });
  });
});
