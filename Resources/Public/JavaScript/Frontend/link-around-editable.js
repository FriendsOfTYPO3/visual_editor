/**
 * A link around an editable field does not open on left click, so that the click starts editing.
 * The middle mouse button or Ctrl/Cmd + left click opens the link in the same tab.
 *
 * @param {HTMLElement} element
 * @returns {() => void} removes the event listeners again
 */
export function handleLinkAroundEditable(element) {
  const onMousedown = event => openLinkOnMousedown(element, event);
  const onMouseover = () => getClosestAnchor(element)?.removeAttribute('href');
  const onMouseout = () => restoreHref(getClosestAnchor(element));
  const onContextmenu = () => showHrefForContextmenu(getClosestAnchor(element));

  element.addEventListener('mousedown', onMousedown);
  element.addEventListener('mouseover', onMouseover);
  element.addEventListener('mouseout', onMouseout);
  element.addEventListener('contextmenu', onContextmenu);

  return () => {
    element.removeEventListener('mousedown', onMousedown);
    element.removeEventListener('mouseover', onMouseover);
    element.removeEventListener('mouseout', onMouseout);
    element.removeEventListener('contextmenu', onContextmenu);
  };
}

/**
 * Keeps the original href attribute, because the href property gives an absolute URL.
 *
 * @param {HTMLElement} element
 * @returns {HTMLAnchorElement|null}
 */
function getClosestAnchor(element) {
  const aTag = element.closest('a');
  if (!(aTag instanceof HTMLAnchorElement)) {
    return null;
  }
  if (aTag.dataset.veHref !== undefined) {
    return aTag;
  }

  const href = aTag.getAttribute('href');
  if (href === null) {
    return null;
  }
  aTag.dataset.veHref = href;
  return aTag;
}

/**
 * @param {HTMLAnchorElement|null} aTag
 */
function restoreHref(aTag) {
  if (!aTag) {
    return;
  }
  aTag.setAttribute('href', aTag.dataset.veHref);
}

/**
 * @param {MouseEvent} event
 * @returns {boolean}
 */
function isOpenLinkClick(event) {
  if (event.button === 1) {
    return true;
  }
  if (event.button !== 0) {
    return false;
  }
  return event.ctrlKey || event.metaKey;
}

/**
 * @param {HTMLElement} element
 * @param {MouseEvent} event
 */
function openLinkOnMousedown(element, event) {
  if (!isOpenLinkClick(event)) {
    return;
  }
  const aTag = getClosestAnchor(element);
  if (!aTag) {
    return;
  }

  event.preventDefault();
  restoreHref(aTag);
  const target = aTag.target;
  aTag.target = '_self';
  aTag.click();

  setTimeout(() => {
    aTag.target = target;
    aTag.removeAttribute('href');
  });
}

/**
 * The context menu of the browser shows the link entries only while the link has a href.
 *
 * @param {HTMLAnchorElement|null} aTag
 */
function showHrefForContextmenu(aTag) {
  if (!aTag) {
    return;
  }
  restoreHref(aTag);
  setTimeout(() => aTag.removeAttribute('href'));
}
