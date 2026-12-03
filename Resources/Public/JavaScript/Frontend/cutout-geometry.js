/**
 * Geometry shared by the spotlight cut-outs and the hover frame of a content element,
 * so the frame covers exactly what the spotlight cuts out around the fields.
 */

/** Space between a field and the left and right edge of its cut-out. */
export const CUTOUT_PADDING_INLINE = 8;

/** Space between a field and the top and bottom edge of its cut-out. */
export const CUTOUT_PADDING_BLOCK = 8;

/** Corner radius of a cut-out and of the hover frame. */
export const CUTOUT_RADIUS = 4;

/** The editable elements that get a cut-out. */
export const FIELD_SELECTOR = 've-editable-text, ve-editable-rich-text, img[data-veedit]';

/**
 * Moves a position in CSS pixels to the nearest edge of a pixel of the screen.
 * At a scale such as 125 %, a whole CSS pixel is not a whole pixel of the screen.
 * The spotlight and the hover frame use this function, so both end on the same pixels of the screen.
 *
 * @param {number} value
 * @returns {number}
 */
export function snapToScreenPixel(value) {
  return Math.round(value * window.devicePixelRatio) / window.devicePixelRatio;
}
