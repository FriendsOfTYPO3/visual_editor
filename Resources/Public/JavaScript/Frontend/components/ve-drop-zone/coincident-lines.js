/**
 * In a tight layout (containers without padding, columns without gap, elements without margin), the lines of different
 * drop zones lie on top of each other: on the border of two containers, the end of the columns of the upper container,
 * the line after the upper container and the start of the columns of the lower container. Such lines are spread one
 * below the other, in the order of the document, so that the editor sees and reaches each of them.
 */

/**
 * A horizontal drop line, on the screen.
 *
 * @typedef {Object} HorizontalLine
 * @property {number} y the middle of the line
 * @property {number} left
 * @property {number} right
 * @property {number} depth how many content areas the content area of the line is in
 */

/**
 * How far a line moves from the place that drop-line.js gives it.
 *
 * @typedef {Object} LineShift
 * @property {number|null} group the lines that lie on top of each other have the same group, a line that is alone has null
 * @property {number} top down, or up when negative
 * @property {number} left how far the left end moves to the right
 * @property {number} right how far the right end moves to the left
 */

export const LINE_SPREAD = {
  // lines this near to each other lie on top of each other
  tolerance: 3,
  // the distance between two spread lines
  spacing: 10,
  // a spread line is shorter at each end by this value for each content area it is in
  insetPerDepth: 4,
};

/** @type {LineShift} */
export const NO_SHIFT = Object.freeze({group: null, top: 0, left: 0, right: 0});

// rounding of the browser: lines that touch can overlap by a fraction of a pixel
const TOUCH_TOLERANCE = 1;

/**
 * @param {HorizontalLine} a
 * @param {HorizontalLine} b
 * @returns {boolean} false for lines side by side, also when they touch
 */
function overlapsHorizontally(a, b) {
  return Math.min(a.right, b.right) - Math.max(a.left, b.left) > TOUCH_TOLERANCE;
}

/**
 * @param {HorizontalLine} a
 * @param {HorizontalLine} b
 * @param {number} tolerance
 * @returns {boolean}
 */
function isOnTopOf(a, b, tolerance) {
  if (Math.abs(a.y - b.y) > tolerance) {
    return false;
  }
  return overlapsHorizontally(a, b);
}

/**
 * Lines on top of each other are in one group, also through an other line: the line after a container is on top of the
 * ends of its two columns, so the ends of the columns are in its group.
 *
 * @param {HorizontalLine[]} lines in the order of the document
 * @param {number} tolerance
 * @returns {number[][]} the indexes of the lines of each group, in the order of the document
 */
export function groupCoincidentLines(lines, tolerance) {
  const parents = lines.map((line, index) => index);
  const findRoot = (index) => {
    while (parents[index] !== index) {
      index = parents[index];
    }
    return index;
  };

  for (let a = 0; a < lines.length; a++) {
    for (let b = a + 1; b < lines.length; b++) {
      if (!isOnTopOf(lines[a], lines[b], tolerance)) {
        continue;
      }
      parents[findRoot(b)] = findRoot(a);
    }
  }

  /** @type {Map<number, number[]>} */
  const groups = new Map();
  for (const index of lines.keys()) {
    const root = findRoot(index);
    if (!groups.has(root)) {
      groups.set(root, []);
    }
    groups.get(root).push(index);
  }
  return [...groups.values()];
}

/**
 * Gives each line of a group a slot: one below the last line before it that it overlaps. Lines side by side, for
 * example the ends of two columns, get the same slot.
 *
 * @param {HorizontalLine[]} lines the lines of a group, in the order of the document
 * @returns {number[]} the slot of each line, 0 is the top
 */
export function assignSlots(lines) {
  /** @type {number[]} */
  const slots = [];
  for (const [index, line] of lines.entries()) {
    let slot = 0;
    for (let earlier = 0; earlier < index; earlier++) {
      if (!overlapsHorizontally(lines[earlier], line)) {
        continue;
      }
      slot = Math.max(slot, slots[earlier] + 1);
    }
    slots.push(slot);
  }
  return slots;
}

/**
 * @param {HorizontalLine} line
 * @param {number} insetPerDepth
 * @returns {number}
 */
function getInset(line, insetPerDepth) {
  // a short line keeps at least half of its length
  return Math.min(line.depth * insetPerDepth, (line.right - line.left) / 4);
}

/**
 * @param {HorizontalLine[]} lines in the order of the document
 * @param {{tolerance: number, spacing: number, insetPerDepth: number}} options
 * @returns {LineShift[]} the shift of each line
 */
export function spreadCoincidentLines(lines, {tolerance, spacing, insetPerDepth} = LINE_SPREAD) {
  /** @type {LineShift[]} */
  const shifts = lines.map(() => NO_SHIFT);
  for (const [group, indexes] of groupCoincidentLines(lines, tolerance).entries()) {
    if (indexes.length < 2) {
      continue;
    }
    const members = indexes.map(index => lines[index]);
    const slots = assignSlots(members);
    const middleSlot = Math.max(...slots) / 2;
    const ys = members.map(line => line.y);
    const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
    for (const [position, index] of indexes.entries()) {
      const line = lines[index];
      const inset = getInset(line, insetPerDepth);
      const y = middle + (slots[position] - middleSlot) * spacing;
      shifts[index] = {group, top: y - line.y, left: inset, right: inset};
    }
  }
  return shifts;
}
