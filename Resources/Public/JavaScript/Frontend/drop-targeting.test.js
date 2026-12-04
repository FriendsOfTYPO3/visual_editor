import test from 'node:test';
import assert from 'node:assert/strict';
import {findDropTarget} from './drop-targeting.js';

/**
 * @param {number} left
 * @param {number} top
 * @param {number} width
 * @param {number} height
 */
function rect(left, top, width, height) {
  return {left, top, width, height, right: left + width, bottom: top + height};
}

// a page column 0..1000 wide, with a container whose column is 100..900 wide and 200..600 high
const page = {name: 'page', rect: rect(0, 0, 1000, 2000), depth: 0};
const column = {name: 'column', rect: rect(100, 200, 800, 400), depth: 1};

/**
 * @param {string} dropZone
 * @param {{rect: object, depth: number}} area
 * @param {object} line
 */
function candidate(dropZone, area, line) {
  return {dropZone, line, area, areaRect: area.rect, areaDepth: area.depth};
}

const candidates = [
  candidate('after text', page, rect(0, 150, 1000, 2)),
  candidate('start of column', column, rect(100, 199, 800, 2)),
  candidate('after card', column, rect(100, 400, 800, 2)),
  candidate('after container', page, rect(0, 650, 1000, 2)),
];

test('findDropTarget takes the nearest drop zone, without hitting it', () => {
  assert.equal(findDropTarget(candidates, 500, 1200), 'after container');
});

test('findDropTarget takes the drop zones of the column under the pointer first, also when one of the page is nearer', () => {
  // at the bottom of the column: 48px above "after container", 188px below "after card"
  assert.equal(findDropTarget(candidates, 500, 590), 'after card');
});

test('findDropTarget takes the drop zones of the page outside of the column', () => {
  assert.equal(findDropTarget(candidates, 50, 405), 'after container');
});

test('findDropTarget takes the nearest drop zone when the pointer is in no content area', () => {
  assert.equal(findDropTarget(candidates.filter(({area}) => area === column), 500, 1500), 'after card');
});

test('findDropTarget finds no target without drop zones', () => {
  assert.equal(findDropTarget([], 500, 500), null);
});

test('findDropTarget finds no target when the pointer is nearest to the place of the dragged element', () => {
  // the dragged card, between the start of the column and the line after the other card
  const withDraggedCard = [...candidates, candidate(null, column, rect(100, 250, 800, 100))];

  assert.equal(findDropTarget(withDraggedCard, 500, 360), null);
  assert.equal(findDropTarget(withDraggedCard, 500, 395), 'after card');
});
