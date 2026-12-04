import {sortTheNodesThroughTheShadowRootsAndSlots} from '@typo3/visual-editor/Frontend/sort-the-nodes-through-the-shadow-roots-and-slots';

/**
 * @type {Record<'ve-drag-handle'|'ve-drop-zone', HTMLElement[]>}
 */
let globalLists = {};

/**
 * @param element {HTMLElement}
 * @param group {'ve-drag-handle'|'ve-drop-zone'}
 */
export function autoNoOverlap(element, group) {
  if (!element) {
    throw new Error('Element must be specified for autoNoOverlap');
  }
  if (!group) {
    throw new Error('Group must be specified for autoNoOverlap');
  }
  globalLists[group] = globalLists[group] || [];
  globalLists[group].push(element);
  calculateAllDebounced();
}

/**
 * @param element {HTMLElement}
 * @param htmlElements {HTMLElement[]}
 */
function findConcealedElements(element, htmlElements) {
  if (htmlElements.length === 0) {
    return [];
  }
  const concealedElements = [];
  const elementRect = element.getBoundingClientRect();
  for (const htmlElement of htmlElements) {
    const htmlElementRect = htmlElement.getBoundingClientRect();
    const isConcealed = !(
      elementRect.right < htmlElementRect.left
      || elementRect.left > htmlElementRect.right
      || elementRect.bottom < htmlElementRect.top
      || elementRect.top > htmlElementRect.bottom
    );
    if (isConcealed) {
      concealedElements.push(htmlElement);
    }
  }
  return concealedElements;
}

/**
 * An element that fades out is still visible for a short time, but it goes away. The elements that stay must not move
 * away from it: an element under the mouse keeps its position, and with it the empty space.
 *
 * @param element {HTMLElement}
 * @return {boolean}
 */
function isFadingOut(element) {
  for (const animation of element.getAnimations()) {
    if (!(animation instanceof CSSTransition)) {
      continue;
    }
    if (animation.transitionProperty !== 'opacity') {
      continue;
    }
    const keyframes = animation.effect.getKeyframes();
    if (parseFloat(keyframes[keyframes.length - 1].opacity) !== 0) {
      continue;
    }
    return true;
  }
  return false;
}

/**
 * An element under the mouse keeps its position, so that it does not move away from the mouse. The other elements
 * still move away from it.
 *
 * @param element {HTMLElement}
 * @return {boolean}
 */
function isUnderMouse(element) {
  return element.matches(':hover');
}

/**
 * @param list {HTMLElement[]}
 */
function calculate(list) {
  const orderedList = sortTheNodesThroughTheShadowRootsAndSlots(list)
    .reverse()
    .filter(element => !isFadingOut(element));
  if (orderedList.length === 0) {
    return;
  }
  // let index = orderedList.length;
  for (const htmlElement of orderedList) {
    // if (group === 've-drop-zone') {
    //   htmlElement.innerHTML = '' + (index--); // only for debugging
    // }
    if (isUnderMouse(htmlElement)) {
      continue;
    }
    htmlElement.style.setProperty('--auto-no-overlap-padding', '0px');
  }
  for (const htmlElementIndex in orderedList) {
    const htmlElement = orderedList[htmlElementIndex];
    const candidates = orderedList.slice(Number(htmlElementIndex) + 1, orderedList.length);
    const listOfConcealedElements = findConcealedElements(htmlElement, candidates);
    // if (listOfConcealedElements.length >= 2) {
    //   debugger;
    // }
    for (const concealedElement of listOfConcealedElements) {
      if (isUnderMouse(concealedElement)) {
        continue;
      }
      const requiredPadding = concealedElement.getBoundingClientRect().top - htmlElement.getBoundingClientRect().top + concealedElement.getBoundingClientRect().height;

      const currentPadding = parseFloat(concealedElement.style.getPropertyValue('--auto-no-overlap-padding')) || 0;

      // the element moves as a whole, so the space adds to the current space
      if (requiredPadding <= 0) {
        continue; // do not lower the padding again
      }
      const newPadding = (currentPadding + requiredPadding) + 'px';
      concealedElement.style.setProperty('--auto-no-overlap-padding', newPadding);
    }
  }
}

export const calculateAllDebounced = () => {
  clearTimeout(calculateAllDebounced._timeout);
  calculateAllDebounced._timeout = setTimeout(() => {
    // really calculate all groups
    for (const group in globalLists) {
      globalLists[group] = globalLists[group].filter(element => element.isConnected);
      calculate(globalLists[group]);
    }
  }, 50);
};

// on window resize, recalculate
window.addEventListener('resize', calculateAllDebounced);

// on DOM changes and visibility toggles, recalculate
const observer = new MutationObserver(() => {
  // immediate
  calculateAllDebounced();
  // after animations are done:
  setTimeout(calculateAllDebounced, 310);
});
observer.observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden'],
});
