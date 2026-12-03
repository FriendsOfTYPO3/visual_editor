/**
 * @typedef {Object} Rect
 * @property {number} left
 * @property {number} top
 * @property {number} right
 * @property {number} bottom
 * @property {number} width
 * @property {number} height
 */

/**
 * Where the line of a drop zone goes, relative to the box it is positioned in. A horizontal line has a width, a
 * vertical line has a height, a box has both.
 *
 * @typedef {Object} DropLinePlacement
 * @property {'horizontal'|'vertical'|'box'} shape
 * @property {number} left
 * @property {number} top
 * @property {number} [width]
 * @property {number} [height]
 */

// rounding of the browser: boxes that touch can overlap by a fraction of a pixel
const TOLERANCE = 1;

/**
 * Side by side: elements one below the other can overlap a little, for example with a negative margin.
 *
 * @param {Rect} a
 * @param {Rect} b
 * @returns {boolean}
 */
function isInSameRow(a, b) {
  const isBeside = b.left >= a.right - TOLERANCE || b.right <= a.left + TOLERANCE;
  return isBeside && b.top < a.bottom - TOLERANCE && b.bottom > a.top + TOLERANCE;
}

/**
 * The line after an element: in the middle of the gap to the next element. Beside the element when the elements of
 * the content area are in a row (for example a grid of cards), below it otherwise.
 *
 * @param {{left: number, top: number}} origin the corner of the box the line is positioned in
 * @param {Rect} element
 * @param {Rect|null} next the next element in the content area
 * @param {Rect|null} previous the previous element in the content area
 * @returns {DropLinePlacement}
 */
export function placeLineAfter(origin, element, next, previous) {
  const nextInRow = next && isInSameRow(element, next) ? next : null;
  const previousInRow = previous && isInSameRow(element, previous) ? previous : null;

  if (nextInRow || previousInRow) {
    let x;
    if (nextInRow) {
      // the next element is on the right (left to right) or on the left (right to left)
      x = nextInRow.left >= element.right - TOLERANCE ?
        element.right + (nextInRow.left - element.right) / 2
        : element.left - (element.left - nextInRow.right) / 2;
    } else {
      // the last element of a row: on the side away from the previous element
      x = previousInRow.right <= element.left + TOLERANCE ? element.right : element.left;
    }
    return {shape: 'vertical', left: x - origin.left, top: element.top - origin.top, height: element.height};
  }

  const y = next && next.top >= element.bottom ? element.bottom + (next.top - element.bottom) / 2 : element.bottom;
  return {shape: 'horizontal', left: element.left - origin.left, top: y - origin.top, width: element.width};
}

/**
 * Where the label of a line goes, relative to the line: on the middle of the part of the line on the screen, and
 * completely on the screen.
 *
 * @param {Rect} line
 * @param {{width: number, height: number}} label
 * @param {{width: number, height: number}} screen
 * @param {number} margin the space between the label and the edge of the screen
 * @returns {{left: number, top: number}} the center of the label
 */
export function placeLabel(line, label, screen, margin) {
  const middleOnScreen = (start, end, size) => (Math.max(start, 0) + Math.min(end, size)) / 2;
  const keepOnScreen = (center, labelSize, size) => Math.min(Math.max(center, margin + labelSize / 2), size - margin - labelSize / 2);

  const x = keepOnScreen(middleOnScreen(line.left, line.right, screen.width), label.width, screen.width);
  const y = keepOnScreen(middleOnScreen(line.top, line.bottom, screen.height), label.height, screen.height);
  return {left: x - line.left, top: y - line.top};
}

/**
 * The line at the start of a content area: before its first element, or the whole area when it is empty.
 *
 * @param {{left: number, top: number}} origin the corner of the box the line is positioned in
 * @param {Rect} area
 * @param {Rect|null} first the first element in the content area
 * @param {Rect|null} second the second element in the content area
 * @returns {DropLinePlacement}
 */
export function placeLineAtStart(origin, area, first, second) {
  if (!first) {
    return {shape: 'box', left: area.left - origin.left, top: area.top - origin.top, width: area.width, height: area.height};
  }

  if (second && isInSameRow(first, second)) {
    const x = second.left >= first.right - TOLERANCE ?
      first.left - (first.left - area.left) / 2
      : first.right + (area.right - first.right) / 2;
    return {shape: 'vertical', left: x - origin.left, top: first.top - origin.top, height: first.height};
  }

  const y = first.top - (first.top - area.top) / 2;
  return {shape: 'horizontal', left: first.left - origin.left, top: y - origin.top, width: first.width};
}
