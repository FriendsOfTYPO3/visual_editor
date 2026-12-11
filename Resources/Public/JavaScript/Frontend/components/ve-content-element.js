import {css, html, LitElement} from 'lit';
import {lll} from '@typo3/core/lit-helper.js';
import {dragInProgressStore} from '@typo3/visual-editor/Frontend/stores/drag-store';
import {onMessage, sendMessage} from '@typo3/visual-editor/Shared/iframe-messaging';
import {openModal} from '@typo3/visual-editor/Frontend/components/ve-iframe-popup';
import {confirmInModal} from '@typo3/visual-editor/Frontend/confirm-in-modal';
import {dataHandlerStore} from '@typo3/visual-editor/Frontend/stores/data-handler-store';
import {calculateAllDebounced} from '@typo3/visual-editor/Frontend/auto-no-overlap';
import {getAriaRole} from '@typo3/visual-editor/Frontend/get-aria-role';
import {getAddAboveUidPid} from '@typo3/visual-editor/Frontend/components/add-above-target';
import {shouldHideContentElement} from '@typo3/visual-editor/Frontend/components/should-hide-content-element';
import {syncContentElementMoved} from '@typo3/visual-editor/Frontend/components/sync-content-element-moved';
import {showHiddenActive} from '@typo3/visual-editor/Shared/local-stores';
import '@typo3/visual-editor/Frontend/components/ve-appearance-menu';
import {CUTOUT_PADDING_BLOCK, CUTOUT_PADDING_INLINE, FIELD_SELECTOR, snapToScreenPixel} from '@typo3/visual-editor/Frontend/cutout-geometry';

const HOVER_LEAVE_DELAY = 50; // ms

// the badge of a hidden element, see .border.hidden::after
const BADGE_SIZE = 28; // px
const BADGE_INSET = 8; // px
// the badge goes away when the pointer comes this near, so the editor sees the content under it
const BADGE_NEAR_DISTANCE = 40; // px

/**
 * The browser sends no mouse events during a drag. At the end of a drag, Chromium sends mouseover events for the
 * position where the drag started, not for the position of the drop. The next mousemove event has the correct position.
 */
let isMousePositionStale = false;
dragInProgressStore.addEventListener('change', () => {
  if (dragInProgressStore.value) {
    return;
  }
  isMousePositionStale = true;
});
document.addEventListener('mousemove', () => {
  isMousePositionStale = false;
}, {capture: true, passive: true});

/**
 * @extends {HTMLElement}
 */
/**
 * @param changedProperties {Map<PropertyKey, unknown>}
 * @param properties {string[]}
 * @return {boolean}
 */
function hasAnyChanged(changedProperties, properties) {
  for (const property of properties) {
    if (changedProperties.has(property)) {
      return true;
    }
  }
  return false;
}

/**
 * The smallest rectangle around all the rectangles, on pixels of the screen, so the frames and their cut-outs in the
 * spotlight do not end in the middle of a pixel.
 *
 * @param rects {DOMRect[]}
 * @return {DOMRect}
 */
function snappedUnion(rects) {
  const left = snapToScreenPixel(Math.min(...rects.map(rect => rect.left)));
  const top = snapToScreenPixel(Math.min(...rects.map(rect => rect.top)));
  const right = snapToScreenPixel(Math.max(...rects.map(rect => rect.right)));
  const bottom = snapToScreenPixel(Math.max(...rects.map(rect => rect.bottom)));
  return new DOMRect(left, top, right - left, bottom - top);
}

/**
 * Positions a frame from the padding box of the element, inside its border.
 *
 * @param element {HTMLElement}
 * @param rect {DOMRect} in the viewport
 * @return {{top: number, left: number, width: number, height: number}}
 */
function relativeToPaddingBox(element, rect) {
  const elementRect = element.getBoundingClientRect();
  return {
    top: rect.top - elementRect.top - element.clientTop,
    left: rect.left - elementRect.left - element.clientLeft,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * @param element {HTMLElement}
 * @param prefix {string}
 * @param rect {{top: number, left: number, width: number, height: number}|null} null removes the properties
 */
function setRectProperties(element, prefix, rect) {
  const properties = {
    [`${prefix}-top`]: rect ? `${rect.top}px` : null,
    [`${prefix}-left`]: rect ? `${rect.left}px` : null,
    [`${prefix}-width`]: rect ? `${rect.width}px` : null,
    [`${prefix}-height`]: rect ? `${rect.height}px` : null,
  };
  for (const [name, value] of Object.entries(properties)) {
    if (value === null) {
      element.style.removeProperty(name);
    } else {
      element.style.setProperty(name, value);
    }
  }
}

export class VeContentElement extends LitElement {
  #isObservingColumns = false;
  /** @type {HTMLElement[]} */
  #observedColumns = [];

  static properties = {
    id: {type: String},
    elementName: {type: String},
    CType: {type: String},
    table: {type: String},
    uid: {type: Number},
    pid: {type: Number},
    colPos: {type: Number},
    tx_container_parent: {type: Number},
    scrollPositionId: {type: String},
    isHidden: {type: Boolean},
    hiddenFieldName: {type: String},
    canModifyRecord: {type: Boolean},
    canBeMoved: {type: Boolean},
    appearanceFields: {type: Array},

    showHidden: {type: Boolean, state: true, attribute: false},
    isHovered: {type: Boolean, state: true, attribute: false},
    isFocusVisibleWithin: {type: Boolean, state: true, attribute: false},
    isPointerNearBadge: {type: Boolean, state: true, attribute: false},
    hasActiveDescendant: {type: Boolean, state: true, attribute: false},
    isActionBarInside: {type: Boolean, state: true, attribute: false},
    dragInProgress: {type: Boolean, state: true, attribute: false},
    isDragged: {type: Boolean, state: true, attribute: false},
    isDragOver: {type: Boolean, state: true, attribute: false},
  };

  get editContentUrl() {
    return window.veInfo.editContentUrl
      .replace('__TABLE__', this.table)
      .replace('__UID__', this.uid);
  }

  get editContentContextualUrl() {
    return window.veInfo.editContentContextualUrl
      ?.replace('__TABLE__', this.table)
      ?.replace('__UID__', this.uid);
  }

  /**
   * @param {MouseEvent} event
   */
  _openEdit(event) {
    // if clicked with middle mouse button or ctrl/cmd key, open in new tab
    if (event.button === 1 || event.ctrlKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    sendMessage('openInMiddleFrame', this.editContentUrl);
  }

  async _toggleHidden() {
    if (this.hiddenFieldName) {
      dataHandlerStore.setData(this.table, this.uid, this.hiddenFieldName, !this.isHidden);
      this.isHidden = !this.isHidden;
    }
  }

  async _delete() {
    // the element disappears at once and can only be restored by discarding all changes of the page
    const isConfirmed = await confirmInModal(
      lll('frontend.deleteContentElement'),
      lll('frontend.confirmDelete'),
      lll('frontend.confirmDelete.delete'),
      lll('frontend.confirmDelete.cancel'),
    );
    if (!isConfirmed) {
      return;
    }
    dataHandlerStore.addCmd(this.table, this.uid, 'delete', 1);
    if (window.veInfo.languageId === 0 && this.table === 'tt_content' && this.scrollPositionId) {
      sendMessage('contentElementDeleted', {
        table: this.table,
        scrollPositionId: this.scrollPositionId,
      }, 'parent');
    }
    this.remove();
  }

  _addAbove() {
    const newContentUrl = window.veInfo.newContentUrl
      .replace('__COL_POS__', this.colPos)
      .replace('__UID_PID__', getAddAboveUidPid(this))
      .replace('__TX_CONTAINER_PARENT__', this.tx_container_parent);

    openModal(newContentUrl, lll('frontend.addContentElement') + ' ' + this.parentElement.columnName, 'large', 'ajax');
  }

  constructor() {
    super();
    this.onDragInProgressChange = this.#onDragInProgressChange.bind(this);
    this.onShowHiddenChange = this.#onShowHiddenChange.bind(this);
    this.onPointerMove = this.#onPointerMove.bind(this);
    this.onPointerLeave = this.#onPointerLeave.bind(this);
    this.onScroll = this.#updateBadge.bind(this);
    this.onScrollForActionBar = this.#updateActionBar.bind(this);
    this.frameRect = null;
    this.pointer = null;
    this.unsubscribeSyncContentElementDeleted = null;
    this.unsubscribeSyncContentElementMoved = null;
    this.showHidden = showHiddenActive.get();
    this.isFocusVisibleWithin = false;
    this.isDragged = false;
    this.isDragOver = false;
    this.resizeObserver = new ResizeObserver(() => this.#updateFrameAndColumns());
    this.addEventListener('mouseenter', () => {
      if (isMousePositionStale) {
        return;
      }
      clearTimeout(this.leaveTimer);
      this.isHovered = true;
      setTimeout(calculateAllDebounced);
    });
    this.addEventListener('mouseover', () => this.#onMouseOver());
    // the mouseover events before the first mousemove after a drag are ignored, see isMousePositionStale
    this.addEventListener('mousemove', () => this.#onMouseOver());
    this.addEventListener('mouseleave', () => {
      // short grace period, so the pointer can cross the gap between the element and its action bar
      this.leaveTimer = setTimeout(() => {
        this.isHovered = false;
        setTimeout(calculateAllDebounced);
      }, HOVER_LEAVE_DELAY);
    });
    this.addEventListener('focusin', (event) => {
      // a click also focuses an image, and the edit sidebar gives the focus back when it closes
      this.isFocusVisibleWithin = event.composedPath()[0].matches(':focus-visible');
    });
    this.addEventListener('focusout', () => {
      this.isFocusVisibleWithin = false;
    });
    // during a drag, the browser sends no mouse events
    this.addEventListener('dragenter', () => {
      this.isDragOver = true;
    });
    this.addEventListener('dragleave', (event) => {
      // from one part of this element to an other part
      if (this.contains(event.relatedTarget)) {
        return;
      }
      this.isDragOver = false;
    });
  }

  connectedCallback() {
    super.connectedCallback();

    this.resizeObserver.observe(this);
    // a moved element is connected again, and it does not see a change of isHidden then
    if (this.isHidden) {
      this.#startFollowingPointer();
      this.#followScroll();
    }

    dragInProgressStore.addEventListener('change', this.onDragInProgressChange);
    showHiddenActive.addEventListener('change', this.onShowHiddenChange);
    this.unsubscribeSyncContentElementDeleted = onMessage('syncContentElementDeleted',
      /**
        * @param detail {{languageId: number, table: string, scrollPositionId: string}}
       */
      (detail) => {
        if (detail.languageId !== 0) {
          return;
        }
        if (detail.table !== this.table) {
          return;
        }
        if (detail.scrollPositionId !== this.scrollPositionId) {
          return;
        }
        // dataHandlerStore.addCmd(this.table, this.uid, 'delete', 1); TOOD decide if we want this delete action to be visible
        this.remove();
      });
    this.unsubscribeSyncContentElementMoved = onMessage('syncContentElementMoved',
      /**
        * @param detail {{languageId: number, table: string, scrollPositionId: string}}
       */
      (detail) => {
        if (detail.table !== this.table) {
          return;
        }
        if (detail.scrollPositionId !== this.scrollPositionId) {
          return;
        }
        syncContentElementMoved(detail);
      });

    if (this.parentElement.tagName.toLowerCase() !== 've-content-area') {
      let message = 'parent of ve-content-element must be ve-content-area, found ' + this.parentElement.tagName.toLowerCase();
      message += '\n' + 'drag and drop is disabled for this element.';
      console.warn(message);
    }
  }

  disconnectedCallback() {
    clearTimeout(this.leaveTimer);
    this.resizeObserver.disconnect();
    this.#isObservingColumns = false;
    this.#observedColumns = [];
    dragInProgressStore.removeEventListener('change', this.onDragInProgressChange);
    showHiddenActive.removeEventListener('change', this.onShowHiddenChange);
    this.#stopFollowingPointer();
    window.removeEventListener('scroll', this.onScrollForActionBar, {capture: true});
    this.unsubscribeSyncContentElementDeleted?.();
    this.unsubscribeSyncContentElementDeleted = null;
    this.unsubscribeSyncContentElementMoved?.();
    this.unsubscribeSyncContentElementMoved = null;

    super.disconnectedCallback();
  }

  #onMouseOver() {
    if (isMousePositionStale) {
      return;
    }
    clearTimeout(this.leaveTimer);
    if (this.isHovered) {
      return;
    }
    this.isHovered = true;
    setTimeout(calculateAllDebounced);
  }

  /**
   * The frame shows on hover and on a visible focus. The stripes of a hidden element always cover its area.
   *
   * @return {boolean}
   */
  #hasFrameArea() {
    if (this.isHidden) {
      return true;
    }
    return this.isHovered || this.isFocusVisibleWithin;
  }

  /**
   * The hover frame, the action bar and the stripes of a hidden element are positioned through custom properties on this element.
   * The frame covers the whole element and the cut-outs of the spotlight around its fields: the bounding box of the
   * fields of this element (not of nested content elements), plus the cut-out padding, which can stick out of the
   * element. Without fields it is the whole element.
   */
  #updateFrame() {
    const frame = this.#getFrameClientRect();
    this.frameRect = frame ? relativeToPaddingBox(this, frame) : null;
    setRectProperties(this, '--_ve-frame', this.frameRect);
  }

  /**
   * @return {DOMRect|null} the frame in the viewport
   */
  #getFrameClientRect() {
    const hostRect = this.getBoundingClientRect();
    const rects = this.#getFieldCutOutRects();
    // the parts without fields belong to the element as well, for example a background or a text that is not editable
    if (hostRect.width > 0 || hostRect.height > 0) {
      rects.push(hostRect);
    }
    if (!rects.length) {
      return null;
    }
    return snappedUnion(rects);
  }

  /**
   * The frame of a column of this container covers the column and the frames of the content elements in it, which can
   * stick out of the column around their fields. So the column visually contains its content elements.
   * The columns show while this container is active, see editable.css.
   *
   * @return {Map<HTMLElement, {top: number, left: number, width: number, height: number}>} empty while the columns do not show
   */
  #measureColumns() {
    const rects = new Map();
    if (!this.#hasActiveColumns()) {
      return rects;
    }
    for (const column of this.#getOwnColumns()) {
      rects.set(column, this.#computeColumnRect(column));
    }
    return rects;
  }

  /**
   * @param rects {Map<HTMLElement, {top: number, left: number, width: number, height: number}>}
   */
  #setColumnProperties(rects) {
    for (const [column, rect] of rects) {
      setRectProperties(column, '--_ve-column', rect);
    }
  }

  /**
   * The columns of this container, not of a container in it.
   *
   * @return {HTMLElement[]}
   */
  #getOwnColumns() {
    const columns = [];
    for (const column of this.querySelectorAll('ve-content-area')) {
      if (column.closest('ve-content-element') !== this) {
        continue;
      }
      columns.push(column);
    }
    return columns;
  }

  /**
   * A column can grow without its container, for example when the columns do not stretch to the height of the
   * container. So the container observes the size of its columns while they show.
   */
  #observeColumnsOnChange() {
    const hasActiveColumns = this.#hasActiveColumns();
    if (hasActiveColumns === this.#isObservingColumns) {
      return;
    }
    this.#isObservingColumns = hasActiveColumns;
    if (!hasActiveColumns) {
      this.#unobserveColumns();
      return;
    }
    this.#observedColumns = this.#getOwnColumns();
    for (const column of this.#observedColumns) {
      this.resizeObserver.observe(column);
    }
  }

  #unobserveColumns() {
    for (const column of this.#observedColumns) {
      this.resizeObserver.unobserve(column);
    }
    this.#observedColumns = [];
  }

  /**
   * The columns of a container show while the container is under the mouse or has the keyboard focus. During a drag,
   * the browser sends no mouse events, so the columns show while the drag is over the container.
   *
   * @return {boolean}
   */
  #hasActiveColumns() {
    if (this.dragInProgress) {
      return this.isDragOver;
    }
    return this.isHovered || this.isFocusVisibleWithin;
  }

  /**
   * @param column {HTMLElement}
   * @return {{top: number, left: number, width: number, height: number}}
   */
  #computeColumnRect(column) {
    const rects = [column.getBoundingClientRect()];
    for (const element of column.children) {
      if (!(element instanceof VeContentElement)) {
        continue;
      }
      const frame = element.#getFrameClientRect();
      if (!frame) {
        continue;
      }
      rects.push(frame);
    }
    return relativeToPaddingBox(column, snappedUnion(rects));
  }

  /**
   * The cut-outs of the spotlight around the fields of this element, not of nested content elements.
   *
   * @return {DOMRect[]}
   */
  #getFieldCutOutRects() {
    const rects = [];
    for (const field of this.querySelectorAll(FIELD_SELECTOR)) {
      if (field.closest('ve-content-element') !== this) {
        continue;
      }
      const rect = field.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        continue;
      }
      rects.push(new DOMRect(rect.left - CUTOUT_PADDING_INLINE, rect.top - CUTOUT_PADDING_BLOCK, rect.width + 2 * CUTOUT_PADDING_INLINE, rect.height + 2 * CUTOUT_PADDING_BLOCK));
    }
    return rects;
  }

  /**
   * @param changedProperties {Map<PropertyKey, unknown>}
   */
  willUpdate(changedProperties) {
    this.#followPointerOnChange(changedProperties);
    this.#resetPointerStateOnDrag(changedProperties);
  }

  /**
   * During a drag, the browser sends no mouse events: the element under the mouse at the start of the drag stays
   * hovered until the mouse moves after the drop. The next mouse event after the drop sets the hover again.
   *
   * @param changedProperties {Map<PropertyKey, unknown>}
   */
  #resetPointerStateOnDrag(changedProperties) {
    if (!changedProperties.has('dragInProgress')) {
      return;
    }
    // a drop ends the drag without a dragleave event
    if (!this.dragInProgress) {
      this.isDragOver = false;
      return;
    }
    clearTimeout(this.leaveTimer);
    this.isHovered = false;
  }

  /**
   * After the render, because the fields of the element are only on the page when the first render puts the slot
   * into the shadow root. The browser draws the page after this, so the frame does not show at an old position.
   *
   * @param changedProperties {Map<PropertyKey, unknown>}
   */
  #updateFrameOnChange(changedProperties) {
    if (!hasAnyChanged(changedProperties, ['isHovered', 'isFocusVisibleWithin', 'isHidden', 'isDragOver', 'dragInProgress'])) {
      return;
    }
    this.#updateFrameAndColumns();
  }

  /**
   * First all measurements, then all changes, so the browser does not compute the layout again between them.
   * #updateFrame() measures the frame before it changes it.
   */
  #updateFrameAndColumns() {
    const columnRects = this.#measureColumns();
    // a container under a drag shows its columns, but no frame
    if (!this.#hasFrameArea()) {
      this.#setColumnProperties(columnRects);
      return;
    }
    this.#updateFrame();
    this.#setColumnProperties(columnRects);
    this.#updateActionBar();
  }

  /**
   * The action bar belongs on the top edge of the frame. When the viewport does not show that place, for example for
   * an element at the top of the page or for a long element, the action bar goes into the frame, at the top of the
   * viewport. So the editor can always reach it.
   */
  #updateActionBar() {
    const actionBar = this.renderRoot.querySelector('.action-bar');
    if (!actionBar) {
      return;
    }
    const frame = this.frameRect ?? {top: 0, height: this.clientHeight};
    // the top of the padding box of this element in the viewport, the frame is positioned from it
    const originTop = this.getBoundingClientRect().top + this.clientTop;
    // with the space of auto-no-overlap.js
    const actionBarStyle = getComputedStyle(actionBar);
    const actionBarHeight = actionBar.offsetHeight + parseFloat(actionBarStyle.marginTop) + parseFloat(actionBarStyle.marginBottom);
    if (originTop + frame.top >= actionBarHeight) {
      this.isActionBarInside = false;
      return;
    }
    const top = Math.min(Math.max(frame.top, -originTop), frame.top + frame.height - actionBarHeight);
    this.style.setProperty('--_ve-action-bar-top', `${top}px`);
    this.isActionBarInside = true;
  }

  /**
   * The page scrolls the action bar out of the viewport, see #updateActionBar.
   */
  #followScroll() {
    if (!this.#hasFrameArea()) {
      window.removeEventListener('scroll', this.onScrollForActionBar, {capture: true});
      return;
    }
    window.addEventListener('scroll', this.onScrollForActionBar, {passive: true, capture: true});
  }

  /**
   * Only the frame of the innermost content element under the pointer or with the focus is cut out of the spotlight.
   * The frame of a container would cut out the full container.
   */
  #updateAncestors() {
    for (let ancestor = this.parentElement?.closest('ve-content-element'); ancestor; ancestor = ancestor.parentElement?.closest('ve-content-element')) {
      if (!(ancestor instanceof VeContentElement)) {
        continue;
      }
      ancestor.hasActiveDescendant = ancestor.#hasActiveDescendantElement();
    }
  }

  /**
   * @return {boolean}
   */
  #hasActiveDescendantElement() {
    for (const element of this.querySelectorAll('ve-content-element')) {
      if (element.isHovered) {
        return true;
      }
      if (element.isFocusVisibleWithin) {
        return true;
      }
    }
    return false;
  }

  /**
   * Only a hidden element has a badge, so only a hidden element follows the pointer.
   *
   * @param changedProperties {Map<PropertyKey, unknown>}
   */
  #followPointerOnChange(changedProperties) {
    if (!changedProperties.has('isHidden')) {
      return;
    }
    if (!this.isHidden) {
      this.#stopFollowingPointer();
      return;
    }
    this.#startFollowingPointer();
  }

  #startFollowingPointer() {
    window.addEventListener('pointermove', this.onPointerMove, {passive: true});
    // the page scrolls the badge to the pointer or away from it, without a move of the pointer
    window.addEventListener('scroll', this.onScroll, {passive: true, capture: true});
    document.documentElement.addEventListener('pointerleave', this.onPointerLeave);
  }

  #stopFollowingPointer() {
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('scroll', this.onScroll, {capture: true});
    document.documentElement.removeEventListener('pointerleave', this.onPointerLeave);
    this.pointer = null;
    this.isPointerNearBadge = false;
  }

  /**
   * @param event {PointerEvent}
   */
  #onPointerMove(event) {
    this.pointer = {x: event.clientX, y: event.clientY};
    this.#updateBadge();
  }

  #onPointerLeave() {
    this.pointer = null;
    this.#updateBadge();
  }

  #updateBadge() {
    this.isPointerNearBadge = this.#isPointerNearBadge();
  }

  /**
   * @return {boolean}
   */
  #isPointerNearBadge() {
    if (this.pointer === null) {
      return false;
    }
    // "Show hidden" is off, so the element and its badge are not on the page
    if (this.hideBecauseHidden) {
      return false;
    }
    return this.#isNearBadge(this.pointer.x, this.pointer.y);
  }

  /**
   * The badge is in the top right corner of the area of the frame.
   *
   * @param x {number}
   * @param y {number}
   * @return {boolean}
   */
  #isNearBadge(x, y) {
    const host = this.getBoundingClientRect();
    const frame = this.frameRect ?? {top: 0, left: 0, width: this.clientWidth};
    const top = host.top + this.clientTop + frame.top + BADGE_INSET;
    const right = host.left + this.clientLeft + frame.left + frame.width - BADGE_INSET;
    const distanceX = Math.max(right - BADGE_SIZE - x, 0, x - right);
    const distanceY = Math.max(top - y, 0, y - top - BADGE_SIZE);
    return Math.hypot(distanceX, distanceY) <= BADGE_NEAR_DISTANCE;
  }

  #onShowHiddenChange() {
    this.showHidden = showHiddenActive.get();
  }

  #onDragInProgressChange() {
    if (!dragInProgressStore.value) {
      this.dragInProgress = false;
      this.isDragged = false;
    }
    setTimeout(() => {
      // delay the dragInProgress set to true, so the drag handle can be "screenshot". (to create the drag ghost image) (otherwise the drag will immediately end in chromium based browsers)
      const drag = dragInProgressStore.value;
      this.dragInProgress = !!drag;
      this.isDragged = !!drag && drag.table === this.table && drag.uid === this.uid;
    });
  }

  /**
   * Flashes the element after it was moved, so the editor sees where it landed.
   */
  showLanding() {
    this.classList.add('ve-landed');
    // the animations of the site in the element end here too
    const onAnimationEnd = (event) => {
      if (event.animationName !== 'landed') {
        return;
      }
      this.renderRoot.removeEventListener('animationend', onAnimationEnd);
      this.classList.remove('ve-landed');
    };
    this.renderRoot.addEventListener('animationend', onAnimationEnd);
  }

  get hasContentAreaAsParent() {
    // a deleted element renders once more after it was removed from the page, then it has no parent
    return this.parentElement?.tagName.toLowerCase() === 've-content-area';
  }

  /**
   * Whether this element should be visually hidden because the editor turned off
   * "Show hidden".
   * @return {boolean}
   */
  get hideBecauseHidden() {
    return shouldHideContentElement({
      showHidden: this.showHidden,
      isHidden: this.isHidden,
      hasUnsavedHiddenChange: !!this.hiddenFieldName && dataHandlerStore.hasChangedData(this.table, this.uid, this.hiddenFieldName),
    });
  }

  /**
   * @param changedProperties {Map<PropertyKey, unknown>}
   */
  firstUpdated(changedProperties) {
    // overwrite pid attribute of parent ve-content-area to ensure it is correct even if slide=-1 is used
    if (this.hasContentAreaAsParent) {
      this.parentElement.setAttribute('target', this.pid);
    }

    if (this.hiddenFieldName) {
      dataHandlerStore.setInitialData(this.table, this.uid, this.hiddenFieldName, !!this.isHidden);
    }

    /** @type {HTMLElement} */
    const element = this;
    if (element.getAttribute('was')) {
      // already processed
      return;
    }

    if (element.childElementCount !== 1) {
      console.warn(element, 've-content-element: Expected exactly one child element, found ' + element.childElementCount);
      return;
    }
    const notAllowedChildTags = ['style', 'script', 'iframe'];
    const firstChildTagName = element.firstElementChild.tagName.toLowerCase();
    if (firstChildTagName.includes('-') || notAllowedChildTags.includes(firstChildTagName)) {
      console.warn(element, 've-content-element: Child element cannot be <' + firstChildTagName + '> please wrap it in a div or similar.');
      return;
    }

    const child = element.firstElementChild;
    element.setAttribute('was', child.tagName.toLowerCase());
    const role = getAriaRole(child.tagName.toLowerCase());
    if (role && !element.hasAttribute('role')) {
      element.setAttribute('role', role);
    }
    const properties = Object.keys(element.constructor.properties).map(prop => prop.toLowerCase());
    for (const attributeName of child.getAttributeNames()) {
      if (!properties.includes(attributeName.toLowerCase())) {
        element.setAttribute(attributeName, child.getAttribute(attributeName));
      }
    }
    // put all children of child into element and remove child
    while (child.firstChild) {
      element.appendChild(child.firstChild);
    }
    child.remove();
  }

  /**
   * @param changedProperties {Map<PropertyKey, unknown>}
   */
  updated(changedProperties) {
    this.#updateFrameOnChange(changedProperties);
    if (hasAnyChanged(changedProperties, ['isHovered', 'isFocusVisibleWithin', 'isHidden'])) {
      this.#followScroll();
    }
    if (hasAnyChanged(changedProperties, ['isHovered', 'isFocusVisibleWithin'])) {
      this.#updateAncestors();
    }
    // the spotlight cuts a hole around the visible action bar and frame, so it needs to know when that changes
    if (hasAnyChanged(changedProperties, ['isHovered', 'isFocusVisibleWithin', 'isHidden', 'hasActiveDescendant', 'isActionBarInside'])) {
      window.dispatchEvent(new CustomEvent('ve-spotlight-refresh'));
    }
    // hide the whole element when "Show hidden" is off and this element is hidden
    this.classList.toggle('ve-hidden', this.hideBecauseHidden);
    // editable.css shows the columns of an active container
    this.classList.toggle('ve-active', this.#hasActiveColumns());
    this.#observeColumnsOnChange();
    this.classList.toggle('ve-dragged', this.isDragged);
    // an open appearance menu is closed together with the action bar
    if (!this.isHovered && !this.isFocusVisibleWithin) {
      this.renderRoot.querySelector('ve-appearance-menu')?.close();
    }
  }

  render() {
    const toggleIcon = this.isHidden ? 'actions-toggle-off' : 'actions-toggle-on';
    const editLabel = lll('frontend.editContentElement');
    const toggleLabel = this.isHidden ? lll('frontend.showContentElement') : lll('frontend.hideContentElement');
    const deleteLabel = lll('frontend.deleteContentElement');
    const addLabel = lll('frontend.addContentElementButton');
    const actionBar = html`
      <ve-drag-handle
        table="${this.table}" uid="${this.uid}" CType="${this.CType}"
        class="action-bar${this.isHidden ? ' hidden' : ''}${this.dragInProgress ? ' dragAndDropActive' : ''}${(this.isHovered || this.isFocusVisibleWithin) ? ' hovered' : ''}${this.isActionBarInside ? ' inside' : ''}"
        isActive="${(this.canBeMoved && this.hasContentAreaAsParent) ? 'true' : 'false'}"
        ?data-ve-cutout="${this.isHidden || this.isHovered || this.isFocusVisibleWithin}"
        role="region"
        aria-label="${lll('frontend.actionBar')}"
      >
        <span class="action-bar-headline" title="uid:${this.uid}">
                ${(this.canBeMoved && this.hasContentAreaAsParent) ? '⠿ ' : ''}${window.veInfo.showIdWithTitle ? `[${this.uid}] ` : ''}${this.elementName}
              </span>
        <!-- TODO extract button bar as separate component -->
        ${
          this.appearanceFields?.length ?
            html`<ve-appearance-menu table="${this.table}" uid="${this.uid}" .fields="${this.appearanceFields}"></ve-appearance-menu>`
            : ''
        }
        ${
          this.editContentContextualUrl ?
            html`
              <typo3-backend-contextual-record-edit-trigger
                url="${this.editContentContextualUrl}"
                edit-url="${this.editContentUrl}"
                class="button"
                title="${editLabel}"
                aria-label="${editLabel}"
              >
                <ve-icon name="actions-open"></ve-icon>
              </typo3-backend-contextual-record-edit-trigger>
            `
            : html`
              <a class="button" tabindex="0" type="button" href="${this.editContentUrl}" @click="${this._openEdit}" title="${editLabel}" aria-label="${editLabel}">
                <ve-icon name="actions-open"></ve-icon>
              </a>
            `
        }
        ${
          this.hiddenFieldName ?
            html`
              <button class="button" tabindex="0" type="button" @click="${this._toggleHidden}" title="${toggleLabel}" aria-label="${toggleLabel}">
                <ve-icon name="${toggleIcon}"></ve-icon>
              </button>
            `
            : ''
        }
        <button class="button" tabindex="0" type="button" @click="${this._delete}" title="${deleteLabel}" aria-label="${deleteLabel}">
          <ve-icon name="actions-delete"></ve-icon>
        </button>
        ${
          window.veInfo.allowNewContent ?
            html`
            <button class="button" tabindex="0" type="button" @click="${this._addAbove}" title="${addLabel}" aria-label="${addLabel}">
              <ve-icon name="actions-document-add"></ve-icon>
            </button>
          `
            : ''
        }
      </ve-drag-handle>`;

    return html`
      ${this.canModifyRecord ? actionBar : ''}
      <slot></slot><!-- slot must be top level to mitigate all CSS problems -->
      ${
        this.hasContentAreaAsParent ?
          html`
          <ve-drop-zone
            table="${this.table}"
            uid="${this.uid}"
            target="${-this.uid}"
            colPos="${this.colPos}"
            allowedContentTypes="${this.parentElement.allowedContentTypes}"
            disallowedContentTypes="${this.parentElement.disallowedContentTypes}"
            columnName="${this.parentElement.columnName}"
            tx_container_parent="${this.tx_container_parent}"
          ></ve-drop-zone>`
          : ''
      }
      <div class="border${this.isHidden ? ' hidden' : ''}${(this.isHovered || this.isFocusVisibleWithin) ? ' active' : ''}${this.isPointerNearBadge ? ' nearBadge' : ''}"></div>
      ${(this.isHovered || this.isFocusVisibleWithin) && !this.dragInProgress ? html`<div class="frame" ?data-ve-cutout="${!this.hasActiveDescendant}"></div>` : ''}
    `;
  }

  static styles = css`
    :host {
      /* CUTOUT_RADIUS, the top left corner is where the action bar attaches */
      --_ve-frame-radius: 0 5px 5px 5px;
      display: block;
      position: relative;
      /* reset overflow as this breaks the drag handle */
      overflow: initial !important;
    }

    :host(.ve-hidden) {
      display: none;
    }

    /* the element the editor drags */
    :host(.ve-dragged) {
      opacity: 0.4;
      transition: opacity 0.15s ease;
    }

    .border {
      content: '';
      position: absolute;
      top: 0;
      left: 0;
      bottom: 0;
      right: 0;
      z-index: 10;
      pointer-events: none;

      transition: 0.2s, box-shadow 0.2s, background-image 0.2s, backdrop-filter 0.2s;
    }

    /* on the area of the frame, like the cut-out of the spotlight */
    .border.hidden::before {
      content: '';
      position: absolute;
      top: var(--_ve-frame-top, 0px);
      left: var(--_ve-frame-left, 0px);
      width: var(--_ve-frame-width, 100%);
      height: var(--_ve-frame-height, 100%);
      border-radius: var(--_ve-frame-radius);
      background: var(--ve-hidden-background);
      backdrop-filter: var(--ve-hidden-filter);
      transition: opacity 0.2s;
    }

    /* the editor reads and edits the content, the badge still shows that the element is hidden */
    .border.hidden.active::before {
      opacity: 0;
    }

    .border.hidden.nearBadge::after {
      opacity: 0;
    }

    .border.hidden::after {
      content: '';
      position: absolute;
      /* in the top right corner of the area of the frame */
      top: calc(var(--_ve-frame-top, 0px) + 8px);
      left: calc(var(--_ve-frame-left, 0px) + var(--_ve-frame-width, 100%) - 36px);
      width: 28px;
      height: 28px;
      transition: opacity 0.2s;
      box-sizing: border-box;
      border-radius: 999px;
      background:
        center / 16px 16px no-repeat url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="white" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8s-2.3 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/></svg>'),
        rgba(23, 23, 23, 0.85); /* always dark: the icon is white */
      border: 1px solid rgba(217, 217, 217, 0.3);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
    }

    /* the element was moved here, see showLanding() */
    :host(.ve-landed) .border {
      animation: landed 1s ease-out;
    }

    @keyframes landed {
      from {
        box-shadow: inset 0 0 0 3px var(--ve-accent);
        background-color: color-mix(in srgb, var(--ve-accent) 16%, transparent);
      }
    }

    /* The frame covers the whole element and the spotlight cut-outs of its fields (see #updateFrame).
       The spotlight cuts out the frame as well, so the whole element under the pointer is bright. */
    .frame {
      --_ve-cutout-padding-block: 0;
      --_ve-cutout-padding-inline: 0;
      /* like the corners of the frame */
      --_ve-cutout-radius: 5px;
      --_ve-cutout-round: not-top-left;
      position: absolute;
      top: var(--_ve-frame-top, 0px);
      left: var(--_ve-frame-left, 0px);
      width: var(--_ve-frame-width, 100%);
      height: var(--_ve-frame-height, 100%);
      /* over the page, for example over a header that lies over a hero image, and below the action bar that sits on it */
      z-index: 10099;
      pointer-events: none;
      box-sizing: border-box;
      /* Drawn inside: the area around the cut-out is dimmed by the spotlight, a line outside would be dimmed with it.
         A 1px ring of alternating accent and light dashes: one of the two always stands out from the page behind it,
         light or dark. A blend mode is not reliable here, it does not see a page background painted on the canvas.
         "in srgb": Firefox renders the hard stops wrong for theme colors given as color(srgb ...) without it.
         A border and not a padding: at a scale such as 125 %, the browser rounds each edge of a padding in a different way,
         but it gives each edge of a border the same width. */
      border: 1px solid transparent;
      background: repeating-linear-gradient(in srgb 45deg, var(--_ve-frame-accent) 0 3px, var(--_ve-ring-light) 3px 6px) border-box;
      mask: linear-gradient(#000 0 0) padding-box exclude, linear-gradient(#000 0 0);
      mask-composite: exclude;
      border-radius: var(--_ve-frame-radius);
    }

    .action-bar {
      display: flex;
      align-items: center;
      opacity: 0;
      pointer-events: none;
      gap: 2px;
      position: absolute;
      /* sits on the top edge of the frame */
      bottom: calc(100% - var(--_ve-frame-top, 0px));
      left: calc(var(--_ve-frame-left, 0px) - 1px);
      background: var(--ve-button-bg);
      backdrop-filter: blur(8px);
      color: var(--ve-button-color);
      border: 0;
      box-shadow: var(--_ve-action-bar-stripe);
      padding: 3px 4px 4px;
      /* The space of auto-no-overlap.js moves the bar up, away from a different action bar that covers it.
         A margin and not a padding: when the other action bar goes away, the space shows no empty dark area. */
      margin-bottom: var(--auto-no-overlap-padding, 0px);
      /* as round as the buttons of the backend, the bottom edge sits on the frame */
      border-radius: var(--ve-button-radius) var(--ve-button-radius) 0 0;
      /* the spotlight cuts the bar out exactly: any padding would show as a light border around it */
      --_ve-cutout-padding-block: 0;
      --_ve-cutout-padding-inline: 0;
      --_ve-cutout-radius: var(--ve-button-radius);
      --_ve-cutout-round: top;
      z-index: 10100;
      font-size: 13px;
      line-height: 1.4;

      transition: opacity 0.2s ease;
    }

    /* No outline: the shadow lifts the bar off the page. The bar sits on the frame like a tab, so the shadow falls
       only to the top and to the sides, not over the content element. A clip-path on the bar itself would also cut off
       the bridge for the pointer below it. */
    .action-bar::before {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      pointer-events: none;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.06), 0 -1px 3px rgba(0, 0, 0, 0.16), 0 -2px 12px rgba(0, 0, 0, 0.12);
      clip-path: inset(-16px -16px 0 -16px);
    }

    /* The frame can reach above this element. This keeps the pointer on the action bar while it crosses that gap. */
    .action-bar::after {
      content: '';
      position: absolute;
      top: 100%;
      left: 0;
      right: 0;
      height: max(0px, calc(-1 * var(--_ve-frame-top, 0px)));
    }

    .action-bar[isActive="true"] {
      cursor: grab;
    }

    /* The action bar appears at once. The spotlight cuts a hole around it as soon as it is hovered, so a fade-in would
       show the bright page through the hole. Fading out is fine, the hole is closed by then. */
    /* in the frame at the top of the viewport, see #updateActionBar */
    .action-bar.inside {
      top: var(--_ve-action-bar-top, 0px);
      bottom: auto;
      /* the bar is placed from its top edge, so the space of auto-no-overlap.js moves the bar down */
      margin: var(--auto-no-overlap-padding, 0px) 0 0;
      border-radius: 0 0 var(--ve-button-radius) var(--ve-button-radius);
      --_ve-cutout-round: bottom;
    }

    .action-bar.inside::before {
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.06), 0 1px 3px rgba(0, 0, 0, 0.16), 0 2px 12px rgba(0, 0, 0, 0.12);
      clip-path: inset(0 -16px -16px -16px);
    }

    .action-bar.hovered {
      opacity: 1;
      pointer-events: initial;
      transition: none;
    }

    .action-bar.dragAndDropActive {
      display: none;
    }

    .action-bar.hidden {
      display: flex;
      opacity: 0.75;
      pointer-events: initial;
    }

    .action-bar-headline {
      padding: 0 0.75em 0 0.5em;
      font-weight: 600;
      letter-spacing: 0.01em;
    }

    .button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--ve-button-color);
      background: transparent;
      border: 1px solid transparent;
      border-radius: max(2px, calc(var(--ve-button-radius) - 4px));
      padding: 0.2em 0.5em;
      text-decoration: none;
      cursor: pointer;

      transition: background-color 0.15s ease, border-color 0.15s ease;
    }

    /* the icons of the buttons are as big as the ones of the layout module */
    .button ve-icon {
      font-size: 16px;
    }

    .button:hover {
      background-color: var(--ve-button-hover-bg);
    }

    .button:focus-visible {
      border-color: var(--ve-button-color);
      background-color: color-mix(in srgb, var(--ve-accent) 28%, transparent);
      outline: 2px solid var(--ve-accent);
      outline-offset: 1px;
    }
  `;
}

customElements.define('ve-content-element', VeContentElement);
