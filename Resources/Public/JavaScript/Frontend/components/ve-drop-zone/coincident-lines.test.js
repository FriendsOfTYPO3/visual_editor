import test from 'node:test';
import assert from 'node:assert/strict';
import {assignSlots, groupCoincidentLines, spreadCoincidentLines} from './coincident-lines.js';

/**
 * @param {number} y
 * @param {number} left
 * @param {number} right
 * @param {number} depth
 */
function line(y, left, right, depth = 0) {
  return {y, left, right, depth};
}

// the border between two containers without space, in the order of the document:
// the end of the left and of the right column of the upper container, the line after the upper container,
// and the start of the column of the lower container
const endOfLeftColumn = line(200, 0, 500, 1);
const endOfRightColumn = line(200, 500, 1000, 1);
const afterContainer = line(200, 0, 1000, 0);
const startOfColumn = line(200, 0, 1000, 1);
const border = [endOfLeftColumn, endOfRightColumn, afterContainer, startOfColumn];

test('groupCoincidentLines puts lines at the same height that overlap into one group', () => {
  assert.deepEqual(groupCoincidentLines([line(200, 0, 500), line(200, 300, 800)], 3), [[0, 1]]);
});

test('groupCoincidentLines puts lines that are farther apart than the tolerance into their own groups', () => {
  assert.deepEqual(groupCoincidentLines([line(200, 0, 500), line(204, 0, 500), line(206, 0, 500)], 3), [[0], [1, 2]]);
});

test('groupCoincidentLines puts lines at the same height that only touch into their own groups', () => {
  assert.deepEqual(groupCoincidentLines([endOfLeftColumn, endOfRightColumn], 3), [[0], [1]]);
});

test('groupCoincidentLines puts lines into one group through a line that overlaps all of them', () => {
  assert.deepEqual(groupCoincidentLines(border, 3), [[0, 1, 2, 3]]);
});

test('groupCoincidentLines keeps the order of the document in each group', () => {
  const lines = [line(100, 0, 500), line(200, 0, 500), line(100, 200, 700), line(201, 300, 400)];

  assert.deepEqual(groupCoincidentLines(lines, 3), [[0, 2], [1, 3]]);
});

test('assignSlots puts each line below the lines before it that it overlaps', () => {
  assert.deepEqual(assignSlots([line(200, 0, 1000), line(200, 0, 1000), line(200, 0, 1000)]), [0, 1, 2]);
});

test('assignSlots puts lines side by side into the same slot', () => {
  assert.deepEqual(assignSlots(border), [0, 0, 1, 2]);
});

test('spreadCoincidentLines does not move a line that is alone', () => {
  assert.deepEqual(spreadCoincidentLines([line(200, 0, 1000, 2)]), [{group: null, top: 0, left: 0, right: 0}]);
});

test('spreadCoincidentLines spreads the lines of a group around their height, in the order of the document', () => {
  const tops = spreadCoincidentLines(border).map(shift => shift.top);

  assert.deepEqual(tops, [-10, -10, 0, 10]);
});

test('spreadCoincidentLines makes the lines of a group shorter for each content area they are in', () => {
  const ends = spreadCoincidentLines(border).map(({left, right}) => [left, right]);

  assert.deepEqual(ends, [[4, 4], [4, 4], [0, 0], [4, 4]]);
});

test('spreadCoincidentLines spreads the lines of a group around the middle of their heights', () => {
  const tops = spreadCoincidentLines([line(200, 0, 1000), line(202, 0, 1000)]).map(shift => shift.top);

  assert.deepEqual(tops, [-4, 4]);
});

test('spreadCoincidentLines gives the lines of a group the same group, and other groups an other group', () => {
  const groups = spreadCoincidentLines([...border, line(500, 0, 1000), line(500, 0, 1000), line(800, 0, 1000)]).map(shift => shift.group);

  assert.equal(new Set(groups.slice(0, 4)).size, 1);
  assert.equal(new Set(groups.slice(4, 6)).size, 1);
  assert.notEqual(groups[0], groups[4]);
  assert.equal(groups[6], null);
});
