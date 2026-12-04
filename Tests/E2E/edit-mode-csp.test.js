import {after, before, describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

/**
 * Opens the pages of the sites in Fixtures/sites in the backend module of the Visual Editor,
 * with the Content Security Policy that TYPO3 sends, and checks that
 * - the editor works without CSP violations,
 * - inline scripts without nonce or hash are still blocked,
 * - the policy outside edit mode does not change.
 *
 * Start it with Build/Scripts/runTests.sh -s e2e, which prepares and serves the TYPO3 instance.
 */

const baseUrl = process.env.E2E_BASE_URL || 'http://127.0.0.1:8080';
const instance = JSON.parse(readFileSync(new URL('../../public/typo3temp/var/tests/e2e-instance.json', import.meta.url), 'utf8'));
// The test backend user of Fixtures/database.csv
const username = 'e2e-admin';
const password = 'e2e-password';

/**
 * The sites of each CSP mode, see Fixtures/sites. TYPO3 v13 has no hashes for assets.
 */
const sitesOfMode = {
  nonce: [
    {identifier: 'default', rootPageId: 1, siteScripts: ['__siteAssetScript', '__siteNonceScript']},
    {identifier: 'nonce', rootPageId: 2, siteScripts: ['__siteAssetScript', '__siteNonceScript']},
  ],
  hash: [
    {identifier: 'hash', rootPageId: 3, siteScripts: ['__siteAssetScript', '__siteHashScript'], minimumTypo3MajorVersion: 14},
  ],
};
const modes = (process.env.E2E_CSP_MODE || Object.keys(sitesOfMode).join(',')).split(',');

const injectedScriptSample = 'window.__injectedScript = true;';
const injectedHandlerSample = 'window.__injectedHandler = true;';

let browser;
let storageState;

/**
 * Records the CSP violations of each frame, before the scripts of the page run.
 */
function recordViolations() {
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', (event) => {
    window.__cspViolations.push({
      directive: event.effectiveDirective,
      blockedURI: event.blockedURI,
      sample: event.sample,
      sourceFile: event.sourceFile,
    });
  }, true);
}

/**
 * @param {import('playwright').BrowserContext} context
 */
async function openPage(context) {
  const page = await context.newPage();
  await page.addInitScript(recordViolations);
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', error => consoleErrors.push(error.message));
  return {page, consoleErrors};
}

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
async function open(page, url, waitUntilReady, consoleErrors = []) {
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
function isUrlInEditMode(url, siteIdentifier) {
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

async function logIn() {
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
 * Replaces the parts of the policy that change with each request.
 *
 * @param {string} policy
 */
function normalizePolicy(policy) {
  return policy
    .replace(/'nonce-[^']+'/g, '\'nonce-{nonce}\'')
    .replace(/requestTime=\d+&requestHash=[0-9a-f]+/, 'requestTime={time}&requestHash={hash}');
}

/**
 * @param {import('playwright').Frame} frame
 */
async function violationsOf(frame) {
  return frame.evaluate(() => window.__cspViolations);
}

/**
 * @param {{directive: string, sample: string}} violation
 */
function isViolationOfInjectedScript(violation) {
  if (violation.sample.startsWith(injectedScriptSample)) {
    return true;
  }

  return violation.sample.startsWith(injectedHandlerSample);
}

/**
 * @param {{directive: string, sample: string}[]} violations
 */
function withoutInjectedScripts(violations) {
  return violations.filter(violation => !isViolationOfInjectedScript(violation));
}

/**
 * Chrome names the blocked source in the message, but not the sample,
 * thus the injected inline script is recognized by its hash and the injected event handler by its type.
 *
 * @param {string} message
 * @param {string} injectedScriptHash
 */
function isErrorOfInjectedScript(message, injectedScriptHash) {
  if (message.includes(injectedScriptHash)) {
    return true;
  }

  return message.includes('inline event handler');
}

/**
 * Returns the CSP errors in the console, except one error for each injected script.
 *
 * @param {string[]} consoleErrors
 * @param {string} injectedScriptHash
 */
function unexpectedCspErrors(consoleErrors, injectedScriptHash) {
  const cspErrors = consoleErrors.filter(message => message.includes('Content Security Policy'));
  const unexpected = cspErrors.filter(message => !isErrorOfInjectedScript(message, injectedScriptHash));
  const blockedHandlers = cspErrors.filter(message => message.includes('inline event handler'));
  return [...unexpected, ...blockedHandlers.slice(1)];
}

/**
 * Returns the frame with the page in edit mode, after the editor has started in it.
 * The module of the Visual Editor can load again after the start, e.g. to add the selected languages to its URL,
 * thus a frame that is detached in the meantime is searched again.
 *
 * @param {import('playwright').Page} page
 * @param {string} siteIdentifier
 */
async function waitForEditor(page, siteIdentifier) {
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

/**
 * @param {string} text
 */
function sha256(text) {
  return 'sha256-' + createHash('sha256').update(text).digest('base64');
}

/**
 * @param {import('playwright').Frame} frame
 * @param {string[]} siteScripts
 */
async function assertScriptsOfThePage(frame, siteScripts) {
  const result = await frame.evaluate(names => ({
    siteScripts: Object.fromEntries(names.map(name => [name, window[name] === true])),
    injectedScript: window.__injectedScript,
    injectedHandler: window.__injectedHandler,
  }), siteScripts);
  assert.deepEqual(result.siteScripts, Object.fromEntries(siteScripts.map(name => [name, true])), 'the inline scripts of the site run');
  assert.equal(result.injectedScript, undefined, 'the injected inline script does not run');
  assert.equal(result.injectedHandler, undefined, 'the injected event handler does not run');

  const violations = await violationsOf(frame);
  assert.ok(
    violations.some(violation => violation.sample.startsWith(injectedScriptSample)),
    'the injected inline script is reported: ' + JSON.stringify(violations),
  );
  assert.ok(
    violations.some(violation => violation.sample.startsWith(injectedHandlerSample)),
    'the injected event handler is reported: ' + JSON.stringify(violations),
  );
}

before(async () => {
  browser = await chromium.launch();
  storageState = await logIn();
});

after(async () => {
  await browser?.close();
});

for (const mode of modes) {
  for (const site of sitesOfMode[mode] ?? []) {
    const skip = instance.typo3MajorVersion < (site.minimumTypo3MajorVersion ?? 0) ?
      `CSP mode "${mode}" needs TYPO3 v${site.minimumTypo3MajorVersion}`
      : false;

    describe(`${mode} mode, site "${site.identifier}", TYPO3 v${instance.typo3MajorVersion}`, {skip}, () => {
      const siteUrl = `${baseUrl}/${site.identifier}/`;
      const injectedScriptHash = sha256(injectedScriptSample);

      test('the policy does not change outside of edit mode', async () => {
        const anonymous = await browser.newContext();
        const loggedIn = await browser.newContext({storageState});
        try {
          const policies = {};
          for (const [name, context, url] of [
            ['visitor', anonymous, siteUrl],
            ['backend user', loggedIn, siteUrl],
          ]) {
            const response = await context.request.get(url, {maxRedirects: 0});
            assert.equal(response.status(), 200, name);
            policies[name] = normalizePolicy(response.headers()['content-security-policy'] ?? '');
          }

          assert.notEqual(policies.visitor, '', 'the site sends a policy');
          assert.equal(policies['backend user'], policies.visitor);
        } finally {
          await anonymous.close();
          await loggedIn.close();
        }
      });

      test('the scripts of the site run and injected scripts are blocked outside of edit mode', async () => {
        const context = await browser.newContext({storageState});
        try {
          const {page, consoleErrors} = await openPage(context);
          await open(page, siteUrl, () => page.waitForLoadState('load'), consoleErrors);

          await assertScriptsOfThePage(page.mainFrame(), site.siteScripts);
          assert.deepEqual(withoutInjectedScripts(await violationsOf(page.mainFrame())), [], 'no other CSP violations');
          assert.deepEqual(unexpectedCspErrors(consoleErrors, injectedScriptHash), [], 'no other CSP errors in the console');
        } finally {
          await context.close();
        }
      });

      describe('in edit mode', () => {
        let context;
        let page;
        let consoleErrors;
        let frame;
        let moduleFrame;
        let editModeResponse;

        before(async () => {
          context = await browser.newContext({storageState});
          ({page, consoleErrors} = await openPage(context));
          page.on('response', (response) => {
            if (isUrlInEditMode(new URL(response.url()), site.identifier)) {
              editModeResponse = response;
            }
          });
          // The backend opens the module in its content frame, the module shows the page in its own iframe.
          const moduleUrl = `${baseUrl}/typo3/module/web/edit?id=${site.rootPageId}`;
          frame = await open(page, moduleUrl, () => waitForEditor(page, site.identifier), consoleErrors);
          moduleFrame = frame.parentFrame();
        });

        after(async () => {
          await context?.close();
        });

        test('the page is loaded with a policy in the iframe of the backend module', () => {
          assert.ok(editModeResponse, 'the iframe loads the page in edit mode');
          assert.equal(editModeResponse.status(), 200);
          assert.ok(editModeResponse.headers()['content-security-policy'], 'the page in edit mode has a policy');
        });

        test('the custom elements of the editor are defined and upgraded', async () => {
          const elements = await frame.evaluate(() => Object.fromEntries(
            ['ve-content-element', 've-editable-text', 've-editable-rich-text', 've-icon'].map(name => [name, {
              defined: customElements.get(name) !== undefined,
              upgraded: [...document.querySelectorAll(name)].every(element => element.matches(':defined')),
            }]),
          ));
          for (const [name, element] of Object.entries(elements)) {
            assert.deepEqual(element, {defined: true, upgraded: true}, name);
          }
          assert.ok(await frame.locator('ve-content-element').count() >= 2, 'the content elements are wrapped');
        });

        test('an editable text field can be focused and changed', async () => {
          const header = frame.locator('ve-editable-text').first();
          await header.click();
          await page.keyboard.press('End');
          await page.keyboard.type(' changed');
          await frame.waitForFunction(() => document.querySelector('ve-editable-text').changed === true);
          assert.equal(await header.evaluate(element => element.value), 'Editable header changed');
        });

        test('the rich text field starts CKEditor 5 and its styles apply', async () => {
          const editable = frame.locator('ve-editable-rich-text .ck-editor__editable');
          assert.equal(await editable.getAttribute('contenteditable'), 'true');
          await editable.click();
          await page.keyboard.press('End');
          await page.keyboard.type(' typed');
          assert.match(await editable.innerText(), /Rich text typed/);

          const toolbarDisplay = await frame.locator('.ck-editor .ck-toolbar').first().evaluate(element => getComputedStyle(element).display);
          assert.equal(toolbarDisplay, 'flex', 'the CSS of CKEditor applies');
        });

        test('the action bar renders its icons', async () => {
          await frame.locator('ve-content-element').first().hover();
          const icons = await frame.locator('ve-content-element').first().evaluate(element => [
            ...element.shadowRoot.querySelectorAll('.action-bar ve-icon'),
          ].map(icon => ({
            name: icon.getAttribute('name'),
            hasSvg: icon.shadowRoot?.querySelector('.icon > svg') !== null,
            width: icon.shadowRoot?.querySelector('.icon')?.style.width,
          })));
          assert.ok(icons.length > 0, 'the action bar has icons');
          for (const icon of icons) {
            assert.deepEqual(icon, {name: icon.name, hasSvg: true, width: '1em'}, 'the icon and its inline style render');
          }
        });

        test('the spotlight overlay gets its style', async () => {
          await moduleFrame.locator('ve-spotlight-toggle').click();
          const overlay = frame.locator('.spotlight-overlay-svg');
          await overlay.waitFor({state: 'attached'});
          assert.equal(await overlay.evaluate(element => getComputedStyle(element).position), 'absolute');
          await moduleFrame.locator('ve-spotlight-toggle').click();
        });

        test('all inline styles and style elements apply', async () => {
          const blocked = await frame.evaluate(() => {
            const result = [];
            const visit = (root) => {
              for (const element of root.querySelectorAll('*')) {
                if (element.shadowRoot) {
                  visit(element.shadowRoot);
                }
                // the browser does not create a style sheet for a blocked <style> element
                if (element.tagName === 'STYLE') {
                  if (element.sheet === null) {
                    result.push('<style> ' + element.textContent.slice(0, 60));
                  }
                  continue;
                }
                // the browser keeps a blocked style attribute, but does not apply its declarations
                const style = element.getAttribute('style')?.trim() ?? '';
                if (style === '') {
                  continue;
                }
                if (element.style.cssText === '') {
                  result.push(`<${element.tagName.toLowerCase()} style="${style}">`);
                }
              }
            };
            visit(document);
            return result;
          });
          assert.deepEqual(blocked, []);
        });

        test('the scripts of the site run and injected scripts are still blocked', async () => {
          await assertScriptsOfThePage(frame, site.siteScripts);
        });

        test('there are no other CSP violations', async () => {
          assert.deepEqual(withoutInjectedScripts(await violationsOf(frame)), [], 'no other CSP violations in the page');
          assert.deepEqual(await violationsOf(moduleFrame), [], 'no CSP violations in the backend module');
          assert.deepEqual(await violationsOf(page.mainFrame()), [], 'no CSP violations in the backend');
          assert.deepEqual(unexpectedCspErrors(consoleErrors, injectedScriptHash), [], 'no other CSP errors in the console');
        });

        // The response of the module is delayed, so the search for the editor finds a frame with an empty URL.
        test('the editor is found again when the backend opens the module in a new iframe', async () => {
          await page.route(url => url.pathname === '/typo3/module/web/edit', async (route) => {
            await new Promise(resolve => setTimeout(resolve, 500));
            await route.continue();
          });
          const iframe = await moduleFrame.frameElement();
          await iframe.evaluate(element => element.replaceWith(element.cloneNode()));

          const newFrame = await waitForEditor(page, site.identifier);
          assert.notEqual(newFrame, frame);
        });
      });
    });
  }
}
