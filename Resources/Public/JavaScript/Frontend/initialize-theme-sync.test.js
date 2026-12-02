import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

/**
 * Runs the theme sync in a page in an iframe of a backend page, because it observes the backend window.
 */

const javaScriptRoot = fileURLToPath(new URL('../', import.meta.url));

// counts the listeners for the color scheme of the backend that are not removed
const backendHtml = `<!doctype html>
<html lang="en">
<head>
  <script>
    window.activeColorSchemeListeners = 0;
    window.activeObservers = 0;
    window.loads = 0;
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = matchMedia(query);
      const addEventListener = list.addEventListener.bind(list);
      const removeEventListener = list.removeEventListener.bind(list);
      list.addEventListener = (...args) => {
        window.activeColorSchemeListeners++;
        addEventListener(...args);
      };
      list.removeEventListener = (...args) => {
        window.activeColorSchemeListeners--;
        removeEventListener(...args);
      };
      return list;
    };
  </script>
</head>
<body><iframe src="/page"></iframe></body>
</html>`;

// counts the observers of the backend document that are not disconnected
const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <script type="module">
    window.MutationObserver = class extends MutationObserver {
      observe(...args) {
        window.parent.activeObservers++;
        this.counted = true;
        super.observe(...args);
      }

      disconnect() {
        if (this.counted) {
          window.parent.activeObservers--;
          this.counted = false;
        }
        super.disconnect();
      }
    };
    const {initializeThemeSync} = await import('/visual-editor/Frontend/initialize-theme-sync');
    initializeThemeSync();
    window.parent.loads++;
  </script>
</head>
<body>Page</body>
</html>`;

let browser;

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
});

/**
 * @param {string} path
 * @returns {Promise<{contentType: string, body: string}|null>}
 */
async function resolvePath(path) {
  if (path === '/') {
    return {contentType: 'text/html', body: backendHtml};
  }
  if (path === '/page') {
    return {contentType: 'text/html', body: pageHtml};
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

test('the theme sync removes its listeners from the backend window when the page in the iframe reloads', async () => {
  const page = await browser.newPage();
  await page.route('http://theme-sync.test/**', async (route) => {
    const resource = await resolvePath(new URL(route.request().url()).pathname);
    if (resource === null) {
      return route.fulfill({status: 404});
    }
    return route.fulfill(resource);
  });
  await page.goto('http://theme-sync.test/');
  await page.waitForFunction(() => window.loads === 1);

  // like a save or a navigation in the visual editor: the backend window stays, the page in the iframe reloads
  for (const loads of [2, 3, 4]) {
    await page.evaluate(() => document.querySelector('iframe').contentWindow.location.reload());
    await page.waitForFunction(expected => window.loads === expected, loads);
  }

  const active = await page.evaluate(() => ({listeners: window.activeColorSchemeListeners, observers: window.activeObservers}));
  assert.deepEqual(active, {listeners: 1, observers: 1});
  await page.close();
});
