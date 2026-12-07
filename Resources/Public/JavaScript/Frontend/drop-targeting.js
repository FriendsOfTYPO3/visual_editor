/**
 * While a content element is dragged, the drop zone nearest to the mouse pointer is the target, so the editor does
 * not have to hit a drop zone. The drop zones of the innermost content area under the pointer come first: an element
 * dragged over a column of a container goes into that column.
 *
 * Lines that lie on top of each other are spread one below the other (coincident-lines.js). Near such a group, the
 * nearest line of the group is the target, also when it is not in the content area under the pointer.
 *
 * usage:
 * ```js
 *    // inside dragStart event handler:
 *    initDropTargeting(event);
 * ```
 */

import {LINE_SPREAD, NO_SHIFT, spreadCoincidentLines} from './components/ve-drop-zone/coincident-lines.js';
import {getInsetToScreen} from './components/ve-drop-zone/drop-line.js';
import {sortTheNodesThroughTheShadowRootsAndSlots} from './sort-the-nodes-through-the-shadow-roots-and-slots.js';

// the space between the end of a horizontal line and the edge of the screen
const SCREEN_MARGIN = 4;

/** @type {Set<import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone>} */
const dropZones = new Set();

/**
 * The drop zones in the order of the document, see spreadLines()
 *
 * @type {import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone[]}
 */
let orderedDropZones = [];

/**
 * @typedef {Object} CuttingAncestor
 * @property {Element} element an ancestor with an overflow other than "visible", for example the frame of a slider
 * @property {boolean} x true when it cuts off the line at its left and right edge
 * @property {boolean} y true when it cuts off the line at its top and bottom edge
 */

/**
 * The ancestors that cut off the line of each drop zone, see findCuttingAncestors()
 *
 * @type {Map<import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone, CuttingAncestor[]>}
 */
let cuttingAncestors = new Map();

/**
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone} dropZone
 */
export function registerDropZone(dropZone) {
  dropZones.add(dropZone);
}

/**
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone} dropZone
 */
export function unregisterDropZone(dropZone) {
  dropZones.delete(dropZone);
}

/**
 * @template T
 * @typedef {Object} DropCandidate
 * @property {T|null} dropZone null for the place of the dragged element: dropping it there leaves it where it is
 * @property {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line').Rect} line
 * @property {object} area the content area the dragged element goes into
 * @property {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line').Rect} areaRect
 * @property {number} areaDepth how many content areas the area is in
 * @property {number|string|null} [group] the lines of a group lie on top of each other before they are spread
 */

/**
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line').Rect} rect
 * @param {number} x
 * @param {number} y
 * @returns {number} 0 when the point is in the rect
 */
function distance(rect, x, y) {
  const dx = Math.max(rect.left - x, 0, x - rect.right);
  const dy = Math.max(rect.top - y, 0, y - rect.bottom);
  return Math.hypot(dx, dy);
}

/**
 * @template T
 * @param {DropCandidate<T>[]} candidates
 * @param {number} x
 * @param {number} y
 * @returns {DropCandidate<T>|null}
 */
function findNearest(candidates, x, y) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const candidate of candidates) {
    const candidateDistance = distance(candidate.line, x, y);
    if (candidateDistance < nearestDistance) {
      nearest = candidate;
      nearestDistance = candidateDistance;
    }
  }
  return nearest;
}

/**
 * The band of a group: from half the spacing above its top line to half the spacing below its bottom line, as wide as
 * its lines together.
 *
 * @template T
 * @param {DropCandidate<T>[]} candidates
 * @returns {Map<number|string, import('@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line').Rect>}
 */
function getBandsOfGroups(candidates) {
  const bands = new Map();
  for (const candidate of candidates) {
    const group = candidate.group ?? null;
    if (group === null) {
      continue;
    }
    const middle = candidate.line.top + candidate.line.height / 2;
    const band = bands.get(group) ?? {left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity};
    band.left = Math.min(band.left, candidate.line.left);
    band.right = Math.max(band.right, candidate.line.right);
    band.top = Math.min(band.top, middle - LINE_SPREAD.spacing / 2);
    band.bottom = Math.max(band.bottom, middle + LINE_SPREAD.spacing / 2);
    bands.set(group, band);
  }
  return bands;
}

/**
 * @template T
 * @param {DropCandidate<T>[]} candidates
 * @param {number} x
 * @param {number} y
 * @returns {DropCandidate<T>[]} the lines of the groups whose band the pointer is in
 */
function getLinesOfGroupsUnderPointer(candidates, x, y) {
  const bands = getBandsOfGroups(candidates);
  const lines = [];
  for (const candidate of candidates) {
    const band = bands.get(candidate.group ?? null);
    if (!band) {
      continue;
    }
    if (distance(band, x, y) > 0) {
      continue;
    }
    lines.push(candidate);
  }
  return lines;
}

/**
 * @template T
 * @param {DropCandidate<T>[]} candidates in the order of the document: of two lines at the same distance, the first one
 *   is the target
 * @param {number} x
 * @param {number} y
 * @returns {T|null}
 */
export function findDropTarget(candidates, x, y) {
  const linesOfGroups = getLinesOfGroupsUnderPointer(candidates, x, y);
  if (linesOfGroups.length > 0) {
    return findNearest(linesOfGroups, x, y).dropZone;
  }

  let innermost = null;
  for (const candidate of candidates) {
    if (distance(candidate.areaRect, x, y) > 0) {
      continue;
    }
    if (innermost && candidate.areaDepth <= innermost.areaDepth) {
      continue;
    }
    innermost = candidate;
  }
  const pool = innermost ? candidates.filter(candidate => candidate.area === innermost.area) : candidates;
  return findNearest(pool, x, y)?.dropZone ?? null;
}

/**
 * @param {Element} area
 * @returns {number}
 */
function getDepth(area) {
  let depth = 0;
  for (let ancestor = area.parentElement?.closest('ve-content-area'); ancestor; ancestor = ancestor.parentElement?.closest('ve-content-area')) {
    depth++;
  }
  return depth;
}

/**
 * @param {Element} area
 * @param {DOMRect} line
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone|null} dropZone
 * @returns {DropCandidate<import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone>}
 */
function createCandidate(area, line, dropZone) {
  return {dropZone, line, area, areaRect: area.getBoundingClientRect(), areaDepth: getDepth(area), group: dropZone?.shift.group ?? null};
}

/**
 * @param {Element} element
 * @returns {Element|null} the parent in the tree that the browser draws, also through slots and shadow roots
 */
function getDrawnParent(element) {
  if (element.assignedSlot) {
    return element.assignedSlot;
  }
  if (element.parentElement) {
    return element.parentElement;
  }
  return element.getRootNode().host ?? null;
}

/**
 * @param {CSSStyleDeclaration} style
 * @returns {{x: boolean, y: boolean}|null} the axes in which the element cuts off its content
 */
function getCutAxes(style) {
  // the overflow does not apply to an element without a box or to an inline box
  if (style.display === 'contents') {
    return null;
  }
  if (style.display === 'inline') {
    return null;
  }
  const axes = {x: style.overflowX !== 'visible', y: style.overflowY !== 'visible'};
  if (axes.x) {
    return axes;
  }
  if (axes.y) {
    return axes;
  }
  return null;
}

/**
 * @param {string} position of a box in the ancestor
 * @param {CSSStyleDeclaration} ancestorStyle
 * @returns {boolean} true when the ancestor cannot cut off the box: an absolutely positioned box is placed in its
 *   nearest positioned ancestor
 */
function isPlacedOutside(position, ancestorStyle) {
  if (position !== 'absolute') {
    return false;
  }
  return ancestorStyle.position === 'static';
}

/**
 * The line of a drop zone is placed in the host of the drop zone, and the host does not cut it off: ve-content-element
 * resets its overflow, and the line at the start of a content area is in the area.
 *
 * @param {Element} host
 * @returns {CuttingAncestor[]}
 */
function findCuttingAncestors(host) {
  const ancestors = [];
  let position = getComputedStyle(host).position;
  for (let element = getDrawnParent(host); element; element = getDrawnParent(element)) {
    // a fixed box is placed on the screen, its ancestors do not cut it off
    if (position === 'fixed') {
      break;
    }
    // the overflow of the body applies to the viewport, which the page scrolls in
    if (element === document.body) {
      break;
    }
    const style = getComputedStyle(element);
    if (isPlacedOutside(position, style)) {
      continue;
    }
    position = style.position;
    const axes = getCutAxes(style);
    if (!axes) {
      continue;
    }
    ancestors.push({element, ...axes});
  }
  return ancestors;
}

/**
 * Finds the ancestors once when the drag starts and when the size of an element changes, because the styles of all
 * ancestors take too much time on each dragover event.
 */
function findAllCuttingAncestors() {
  cuttingAncestors = new Map();
  for (const dropZone of dropZones) {
    cuttingAncestors.set(dropZone, findCuttingAncestors(dropZone.getRootNode().host));
  }
}

/**
 * @param {DOMRect} line
 * @param {CuttingAncestor[]} ancestors
 * @returns {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line').Rect|null} the part of the line
 *   that the ancestors do not cut off, null when no part of it shows
 */
function getVisiblePart(line, ancestors) {
  let {left, top, right, bottom} = line;
  for (const ancestor of ancestors) {
    const rect = ancestor.element.getBoundingClientRect();
    // the padding box: without the border and the scroll bar
    const box = {left: rect.left + ancestor.element.clientLeft, top: rect.top + ancestor.element.clientTop};
    if (ancestor.x) {
      left = Math.max(left, box.left);
      right = Math.min(right, box.left + ancestor.element.clientWidth);
    }
    if (ancestor.y) {
      top = Math.max(top, box.top);
      bottom = Math.min(bottom, box.top + ancestor.element.clientHeight);
    }
  }
  if (right <= left) {
    return null;
  }
  if (bottom <= top) {
    return null;
  }
  return {left, top, right, bottom, width: right - left, height: bottom - top};
}

/**
 * @param {Element} draggedElement
 * @returns {DropCandidate<import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone>[]}
 */
function getCandidates(draggedElement) {
  // the dragged element itself: the editor sees no line and can drop it on its own place
  const candidates = [createCandidate(draggedElement.parentElement, draggedElement.getBoundingClientRect(), null)];
  for (const dropZone of orderedDropZones) {
    if (!dropZone.show) {
      continue;
    }
    if (!dropZones.has(dropZone)) {
      continue;
    }
    const line = dropZone.getLineRect();
    if (!line) {
      continue;
    }
    // the line of a drop zone in a hidden element has no box
    if (line.width === 0 && line.height === 0) {
      continue;
    }
    // for example on a slide that a slider does not show
    const visibleLine = getVisiblePart(line, cuttingAncestors.get(dropZone) ?? []);
    if (!visibleLine) {
      continue;
    }
    candidates.push(createCandidate(dropZone.contentArea, visibleLine, dropZone));
  }
  return candidates;
}

/**
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/coincident-lines').HorizontalLine} line
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/coincident-lines').LineShift} shift
 * @returns {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/coincident-lines').LineShift} the shift, with
 *   the ends of the line on the screen
 */
function keepOnScreen(line, shift) {
  const shiftedLine = {left: line.left + shift.left, right: line.right - shift.right};
  const inset = getInsetToScreen(shiftedLine, document.documentElement.clientWidth, SCREEN_MARGIN);
  return {...shift, left: shift.left + inset.left, right: shift.right + inset.right};
}

/**
 * Spreads the lines that lie on top of each other one below the other, in the order of the document, and keeps the
 * ends of the lines on the screen.
 */
function spreadLines() {
  orderedDropZones = sortTheNodesThroughTheShadowRootsAndSlots([...dropZones]);
  const spreadDropZones = [];
  const lines = [];
  for (const dropZone of orderedDropZones) {
    const line = dropZone.getHorizontalLine();
    if (!line) {
      dropZone.shift = NO_SHIFT;
      continue;
    }
    spreadDropZones.push(dropZone);
    lines.push({...line, depth: getDepth(dropZone.contentArea)});
  }
  const shifts = spreadCoincidentLines(lines);
  for (const [index, dropZone] of spreadDropZones.entries()) {
    dropZone.shift = keepOnScreen(lines[index], shifts[index]);
  }
}

function updatePlacements() {
  for (const dropZone of dropZones) {
    dropZone.updatePlacement();
  }
  spreadLines();
  findAllCuttingAncestors();
}

/**
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone} dropZone
 * @param {number|null} targetGroup
 * @returns {boolean} true for a spread line in a different group than the target
 */
function isAwayFromTarget(dropZone, targetGroup) {
  if (dropZone.shift.group === null) {
    return false;
  }
  return dropZone.shift.group !== targetGroup;
}

/**
 * The spread lines lie on the content. Only the lines of the group of the target show fully, because the editor selects
 * one of them.
 *
 * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone|null} target
 */
function dimLinesAwayFromTarget(target) {
  const targetGroup = target?.shift.group ?? null;
  for (const dropZone of orderedDropZones) {
    dropZone.isDimmed = isAwayFromTarget(dropZone, targetGroup);
  }
}

/**
 * A point on the edge counts as outside, because the browser can round a point just outside the edge onto the edge.
 *
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
function isInViewport(x, y) {
  if (x <= 0) {
    return false;
  }
  if (y <= 0) {
    return false;
  }
  if (x >= window.innerWidth) {
    return false;
  }
  if (y >= window.innerHeight) {
    return false;
  }
  return true;
}

/**
 * The browser sends a dragleave event for each element that the pointer leaves. Chromium and Firefox give the element
 * that the pointer enters as relatedTarget. Safari gives no relatedTarget, then the point tells if the pointer is still
 * on the page.
 *
 * @param {DragEvent} event
 * @returns {boolean} true when the pointer leaves the page, for example the frame of the page in the TYPO3 backend
 */
function isLeavingPage(event) {
  if (event.relatedTarget) {
    return false;
  }
  return !isInViewport(event.clientX, event.clientY);
}

/**
 * @returns {Window[]} the windows around the page, for example the TYPO3 backend with the page in a frame
 */
function getAncestorWindows() {
  const ancestors = [];
  for (let frame = window; frame.parent !== frame; frame = frame.parent) {
    ancestors.push(frame.parent);
  }
  return ancestors;
}

/**
 * @param {Window} ancestor
 * @param {() => void} listener
 * @param {AbortSignal} signal
 */
function listenToDragOver(ancestor, listener, signal) {
  try {
    ancestor.addEventListener('dragover', listener, {capture: true, signal});
  } catch {
    // a window of a different origin does not give access to its events
  }
}

/**
 * @param {DragEvent} event the dragstart event
 */
export function initDropTargeting(event) {
  // the drag handle is in the shadow root of the content element
  const draggedElement = event.target.getRootNode().host;
  /** @type {import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone|null} */
  let target = null;

  const setTarget = (dropZone) => {
    if (dropZone === target) {
      return;
    }
    if (target) {
      target.isTarget = false;
    }
    target = dropZone;
    dimLinesAwayFromTarget(target);
    if (target) {
      target.isTarget = true;
    }
  };

  /**
   * @param {DragEvent} event
   */
  const onDragOver = (event) => {
    if (!event.dataTransfer.types.includes('text/ve-drag')) {
      return;
    }
    setTarget(findDropTarget(getCandidates(draggedElement), event.clientX, event.clientY));
    // the page takes the drag everywhere, the drop effect tells where a drop is possible
    event.preventDefault();
    // on the place of the dragged element, the mouse shows that a drop does nothing
    if (!target) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    target.placeLabel();
    event.dataTransfer.dropEffect = event.ctrlKey ? 'copy' : 'move';
  };

  /**
   * Outside of the page, the browser sends no dragover events, so the line of the target would stay.
   *
   * @param {DragEvent} event
   */
  const onDragLeave = (event) => {
    if (!isLeavingPage(event)) {
      return;
    }
    setTarget(null);
  };

  /**
   * Parts of the TYPO3 backend can lie over the frame of the page, for example the doc header of the module. When the
   * pointer goes onto such a part, the page gets no dragleave event that tells that the pointer left the page. The
   * dragover events then go to the backend.
   */
  const onDragOverAncestor = () => {
    setTarget(null);
  };
  const ancestorListeners = new AbortController();

  /**
   * @param {DragEvent} event
   */
  const onDrop = (event) => {
    // the page takes the drop everywhere, also on the place of the dragged element, where nothing happens
    event.preventDefault();
    const dropZone = target;
    stop();
    dropZone?.drop(event);
  };

  const resizeObserver = new ResizeObserver(() => {
    updatePlacements();
    dimLinesAwayFromTarget(target);
  });

  const stop = () => {
    window.removeEventListener('dragover', onDragOver, {capture: true});
    window.removeEventListener('dragleave', onDragLeave, {capture: true});
    window.removeEventListener('drop', onDrop, {capture: true});
    ancestorListeners.abort();
    resizeObserver.disconnect();
    setTarget(null);
    cuttingAncestors = new Map();
  };

  // the drop zones placed their lines when the drag started
  spreadLines();
  findAllCuttingAncestors();
  dimLinesAwayFromTarget(target);
  // before the scripts of the site, which can stop the events, for example the upload form of the site
  window.addEventListener('dragover', onDragOver, {capture: true});
  window.addEventListener('dragleave', onDragLeave, {capture: true});
  window.addEventListener('drop', onDrop, {capture: true});
  for (const ancestor of getAncestorWindows()) {
    listenToDragOver(ancestor, onDragOverAncestor, ancestorListeners.signal);
  }
  // the line of a drop zone is in the gap between the element of the drop zone and the next element
  for (const dropZone of dropZones) {
    resizeObserver.observe(dropZone.getRootNode().host);
  }
  event.target.addEventListener('dragend', stop, {once: true});
}
