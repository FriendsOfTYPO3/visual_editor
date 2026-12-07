import test from 'node:test';
import assert from 'node:assert/strict';
import {getInsetToScreen, placeLabel, placeLineAfter, placeLineAtStart} from './drop-line.js';

/**
 * @param {number} left
 * @param {number} top
 * @param {number} width
 * @param {number} height
 */
function rect(left, top, width, height) {
  return {left, top, width, height, right: left + width, bottom: top + height};
}

const origin = {left: 100, top: 1000};

test('placeLineAfter puts the line in the middle of the gap to the element below', () => {
  // element 100..300 wide, 1000..1100 high, next element 20px below
  assert.deepEqual(placeLineAfter(origin, rect(100, 1000, 200, 100), rect(100, 1120, 200, 50), null), {
    shape: 'horizontal', left: 0, top: 110, width: 200,
  });
});

test('placeLineAfter puts the line on the bottom edge of the last element', () => {
  assert.deepEqual(placeLineAfter(origin, rect(100, 1000, 200, 100), null, rect(100, 900, 200, 80)), {
    shape: 'horizontal', left: 0, top: 100, width: 200,
  });
});

test('placeLineAfter puts the line between two elements in a row', () => {
  // cards with a gap of 30px
  assert.deepEqual(placeLineAfter(origin, rect(100, 1000, 200, 300), rect(330, 1000, 200, 300), null), {
    shape: 'vertical', left: 215, top: 0, height: 300,
  });
});

test('placeLineAfter puts the line on the right edge of the last element in a row', () => {
  assert.deepEqual(placeLineAfter(origin, rect(330, 1000, 200, 300), rect(100, 1330, 200, 300), rect(100, 1000, 200, 300)), {
    shape: 'vertical', left: 430, top: 0, height: 300,
  });
});

test('placeLineAfter puts the line on the left of an element in a row from right to left', () => {
  assert.deepEqual(placeLineAfter(origin, rect(330, 1000, 200, 300), rect(100, 1000, 200, 300), null), {
    shape: 'vertical', left: 215, top: 0, height: 300,
  });
});

test('placeLineAfter sees elements that touch by a fraction of a pixel as one below the other', () => {
  assert.equal(placeLineAfter(origin, rect(100, 1000, 200, 100.4), rect(100, 1100, 200, 50), null).shape, 'horizontal');
});

test('placeLineAfter sees elements that overlap with a negative margin as one below the other', () => {
  // the next element starts 4px above the bottom of the element
  assert.deepEqual(placeLineAfter(origin, rect(100, 1000, 200, 135), rect(100, 1131, 200, 43), null), {
    shape: 'horizontal', left: 0, top: 135, width: 200,
  });
});

test('placeLineAtStart fills an empty content area', () => {
  assert.deepEqual(placeLineAtStart(origin, rect(100, 1000, 600, 40), null, null), {
    shape: 'box', left: 0, top: 0, width: 600, height: 40,
  });
});

test('placeLineAtStart puts the line in the middle of the space above the first element', () => {
  assert.deepEqual(placeLineAtStart(origin, rect(100, 1000, 600, 400), rect(120, 1020, 560, 100), rect(120, 1140, 560, 100)), {
    shape: 'horizontal', left: 20, top: 10, width: 560,
  });
});

test('placeLineAtStart puts the line left of the first element when the elements are in a row', () => {
  assert.deepEqual(placeLineAtStart(origin, rect(100, 1000, 600, 400), rect(120, 1020, 200, 300), rect(350, 1020, 200, 300)), {
    shape: 'vertical', left: 10, top: 20, height: 300,
  });
});

const screen = {width: 1000, height: 800};
const label = {width: 200, height: 20};

test('placeLabel puts the label on the middle of the line', () => {
  assert.deepEqual(placeLabel(rect(100, 300, 600, 4), label, screen, 8), {left: 300, top: 2});
});

test('placeLabel keeps the label on the screen for a line at the edge of the screen', () => {
  // the middle of the line is 78px from the right edge, but the label needs 100px plus the margin
  assert.deepEqual(placeLabel(rect(920, 0, 4, 600), label, screen, 8), {left: -28, top: 300});
});

test('placeLabel puts the label on the middle of the part of a long line on the screen', () => {
  // a line beside a tall element, from 200px above to 2000px below the top of the screen
  assert.deepEqual(placeLabel(rect(500, -200, 4, 2200), label, screen, 8), {left: 2, top: 600});
});

test('getInsetToScreen does not shorten a line on the screen', () => {
  assert.deepEqual(getInsetToScreen({left: 50, right: 750}, 800, 4), {left: 0, right: 0});
});

test('getInsetToScreen shortens a line as wide as the screen, so its ends are on the screen', () => {
  assert.deepEqual(getInsetToScreen({left: 0, right: 800}, 800, 4), {left: 4, right: 4});
});

test('getInsetToScreen shortens a line that goes out of the screen on one side', () => {
  assert.deepEqual(getInsetToScreen({left: -100, right: 300}, 800, 4), {left: 104, right: 0});
});

test('getInsetToScreen does not shorten a line that is not on the screen', () => {
  assert.deepEqual(getInsetToScreen({left: -300, right: -100}, 800, 4), {left: 0, right: 0});
});
