import {sendMessage} from '@typo3/visual-editor/Shared/iframe-messaging';
import {lll} from '@typo3/core/lit-helper.js';

/**
 * Returns the one highlight of the page, see ve-image-highlight in editable.css.
 *
 * @returns {HTMLElement}
 */
function getHighlight() {
  const existing = document.querySelector('ve-image-highlight');
  if (existing instanceof HTMLElement) {
    return existing;
  }

  const highlight = document.createElement('ve-image-highlight');
  highlight.setAttribute('aria-hidden', 'true');
  document.body.append(highlight);
  return highlight;
}

/**
 * Puts the highlight over the image: only the active image is the anchor of the highlight.
 *
 * @param {HTMLImageElement} image
 */
function activateImage(image) {
  for (const active of document.querySelectorAll('img[data-ve-active]')) {
    active.removeAttribute('data-ve-active');
  }
  image.setAttribute('data-ve-active', '');

  const highlight = getHighlight();
  // the anchor must come before the highlight, also an image that a script of the site adds later
  if (highlight.nextElementSibling) {
    document.body.append(highlight);
  }
  // CSS cannot give the corners of the image to another element
  highlight.style.setProperty('--ve-image-radius', getComputedStyle(image).borderRadius);
}

export function initializeImageHandling() {
  const images = document.querySelectorAll('img[data-veedit]');
  for (const image of images) {
    if (!(image instanceof HTMLImageElement)) {
      continue;
    }

    const data = JSON.parse(image.dataset.veedit);
    if (!data.editUrl) {
      return;
    }

    getHighlight();
    image.addEventListener('pointerenter', () => activateImage(image));
    image.addEventListener('focus', () => activateImage(image));

    image.setAttribute('role', 'button');
    image.setAttribute('tabindex', '0');
    image.setAttribute('aria-label', lll('frontend.editImageButton'));
    const listener = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();

      if (!data.url) {
        // We are in TYPO3 13 and need to open the url directly
        sendMessage('openInMiddleFrame', data.editUrl);
        return;
      }
      const tag = document.createElement('typo3-backend-contextual-record-edit-trigger');
      tag.setAttribute('url', data.url);
      tag.setAttribute('edit-url', data.editUrl);
      tag.click();
    };
    image.addEventListener('click', listener);
    image.addEventListener('keydown', (e) => {
      if ((e.key !== 'Enter' && e.key !== ' ')) {
        return;
      }

      listener(e);
    });
  }
}
