/**
 * While a content element is dragged, the drop zone nearest to the mouse pointer is the target, so the editor does
 * not have to hit a drop zone. The drop zones of the innermost content area under the pointer come first: an element
 * dragged over a column of a container goes into that column.
 *
 * usage:
 * ```js
 *    // inside dragStart event handler:
 *    initDropTargeting(event);
 * ```
 */

/** @type {Set<import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone>} */
const dropZones = new Set();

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
 * @returns {T|null}
 */
export function findDropTarget(candidates, x, y) {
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

  let nearest = null;
  let nearestDistance = Infinity;
  for (const candidate of pool) {
    const candidateDistance = distance(candidate.line, x, y);
    if (candidateDistance < nearestDistance) {
      nearest = candidate;
      nearestDistance = candidateDistance;
    }
  }
  return nearest?.dropZone ?? null;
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
  return {dropZone, line, area, areaRect: area.getBoundingClientRect(), areaDepth: getDepth(area)};
}

/**
 * @param {Element} draggedElement
 * @returns {DropCandidate<import('@typo3/visual-editor/Frontend/components/ve-drop-zone').VeDropZone>[]}
 */
function getCandidates(draggedElement) {
  // the dragged element itself: the editor sees no line and can drop it on its own place
  const candidates = [createCandidate(draggedElement.parentElement, draggedElement.getBoundingClientRect(), null)];
  for (const dropZone of dropZones) {
    if (!dropZone.show) {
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
    candidates.push(createCandidate(dropZone.contentArea, line, dropZone));
  }
  return candidates;
}

function updatePlacements() {
  for (const dropZone of dropZones) {
    dropZone.updatePlacement();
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
    target?.placeLabel();
    // allows the drop anywhere on the page
    event.preventDefault();
    event.dataTransfer.dropEffect = event.ctrlKey ? 'copy' : 'move';
  };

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

  const resizeObserver = new ResizeObserver(updatePlacements);

  const stop = () => {
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('drop', onDrop);
    resizeObserver.disconnect();
    setTarget(null);
  };

  window.addEventListener('dragover', onDragOver);
  window.addEventListener('drop', onDrop);
  // the line of a drop zone is in the gap between the element of the drop zone and the next element
  for (const dropZone of dropZones) {
    resizeObserver.observe(dropZone.getRootNode().host);
  }
  event.target.addEventListener('dragend', stop, {once: true});
}
