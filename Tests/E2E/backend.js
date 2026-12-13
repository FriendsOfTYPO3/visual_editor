import {readFileSync} from 'node:fs';

/**
 * Helpers for the end-to-end tests in Tests/E2E/*.test.js, which open the backend of the TYPO3 instance.
 */

export const baseUrl = process.env.E2E_BASE_URL || 'http://127.0.0.1:8080';
export const instance = JSON.parse(readFileSync(new URL('../../public/typo3temp/var/tests/e2e-instance.json', import.meta.url), 'utf8'));
// The test backend user of Fixtures/database.csv
const username = 'e2e-admin';
const password = 'e2e-password';

/**
 * Opens the URL and waits until the page is ready.
 * Chromium stops all requests if a network interface of the host changes, e.g. when a container starts.
 * Then the page is opened again, because it does not load completely.
 *
 * @template T
 * @param {import('playwright').Page} page
 * @param {string} url
 * @param {() => Promise<T>} waitUntilReady
 * @param {string[]} consoleErrors
 * @returns {Promise<T>}
 */
export async function open(page, url, waitUntilReady, consoleErrors = []) {
  for (let attempt = 1; ; attempt++) {
    let networkChanged = false;
    const onRequestFailed = (request) => {
      networkChanged ||= request.failure()?.errorText === 'net::ERR_NETWORK_CHANGED';
    };
    page.on('requestfailed', onRequestFailed);
    consoleErrors.length = 0;
    try {
      await page.goto(url);
      return await waitUntilReady();
    } catch (error) {
      if (!networkChanged) {
        throw error;
      }
      if (attempt === 3) {
        throw error;
      }
    } finally {
      page.off('requestfailed', onRequestFailed);
    }
  }
}

/**
 * @param {URL} url
 */
function isUrlAfterLogin(url) {
  if (url.pathname === '/typo3/') {
    return false;
  }

  return !url.pathname.startsWith('/typo3/login');
}

/**
 * @param {URL} url
 * @param {string} siteIdentifier
 */
export function isUrlInEditMode(url, siteIdentifier) {
  if (url.pathname !== `/${siteIdentifier}/`) {
    return false;
  }

  return url.searchParams.has('editMode');
}

/**
 * Until the response of its first document arrives, a frame has an empty URL.
 * In TYPO3 v13, the backend can add the iframe of the module after the load event of the backend.
 *
 * @param {import('playwright').Frame} frame
 * @param {string} siteIdentifier
 */
function isFrameInEditMode(frame, siteIdentifier) {
  const url = frame.url();
  if (!URL.canParse(url)) {
    return false;
  }

  return isUrlInEditMode(new URL(url), siteIdentifier);
}

/**
 * Logs in the test backend user and returns the state of the browser context with the session.
 *
 * @param {import('playwright').Browser} browser
 */
export async function logIn(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await open(page, baseUrl + '/typo3/', async () => {
    await page.fill('#t3-username', username);
    await page.fill('#t3-password', password);
    await page.click('#t3-login-submit');
    // after the login, the backend opens its start module
    await page.waitForURL(isUrlAfterLogin);
  });
  const state = await context.storageState();
  await context.close();
  return state;
}

/**
 * Returns the frame with the page in edit mode, after the editor has started in it.
 * The module of the Visual Editor can load again after the start, e.g. to add the selected languages to its URL,
 * thus a frame that is detached in the meantime is searched again.
 *
 * @param {import('playwright').Page} page
 * @param {string} siteIdentifier
 */
export async function waitForEditor(page, siteIdentifier) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const frame = page.frames().find(candidate => isFrameInEditMode(candidate, siteIdentifier));
    if (!frame) {
      await page.waitForTimeout(100);
      continue;
    }
    try {
      await frame.waitForSelector('ve-editable-rich-text .ck-editor__editable', {timeout: 1000});
    } catch {
      continue;
    }
    if (!frame.isDetached()) {
      return frame;
    }
  }
  const frameUrls = page.frames().map(frame => frame.url()).join(', ');
  throw new Error(`The editor does not start in the page of site ${siteIdentifier}, frames: ${frameUrls}`);
}
