import {css, html, LitElement, render} from 'lit';
import {lll} from '@typo3/core/lit-helper.js';
import {classMap} from 'lit/directives/class-map.js';
import {styleMap} from 'lit/directives/style-map.js';
import {onMessage, sendMessage} from '@typo3/visual-editor/Shared/iframe-messaging';
import {dragInProgressStore} from '@typo3/visual-editor/Frontend/stores/drag-store';
import {flipInsertBefore} from '@typo3/visual-editor/Frontend/flip-insert-before';
import {dataHandlerStore} from '@typo3/visual-editor/Frontend/stores/data-handler-store';
import {confirmInModal} from '@typo3/visual-editor/Frontend/confirm-in-modal';
import {registerDropZone, unregisterDropZone} from '@typo3/visual-editor/Frontend/drop-targeting';
import {DROP_ZONE_LABEL_FIT_DEFAULTS, fitDropZoneLabel, getVariantText} from '@typo3/visual-editor/Frontend/components/ve-drop-zone/label-fitting';
import {placeLabel, placeLineAfter, placeLineAtStart} from '@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line';
import {NO_SHIFT} from '@typo3/visual-editor/Frontend/components/ve-drop-zone/coincident-lines';

// the label on the line of the target: shorter variants of the text before a smaller font
const LABEL = {
  // as wide as the line, but at least this wide, also on a vertical line
  minWidth: 320,
  paddingInline: 10,
  fontSize: 13,
  minFontSize: 12,
  screenMargin: 8,
};

/**
 * @param {number|undefined} value
 * @returns {string|undefined}
 */
const px = value => value === undefined ? undefined : `${value}px`;

/**
 * @param {Element} element a child of a content area
 * @returns {boolean}
 */
function isShownContentElement(element) {
  if (element.localName !== 've-content-element') {
    return false;
  }
  return !element.classList.contains('ve-hidden');
}

/**
 * @extends {HTMLElement}
 */
export class VeDropZone extends LitElement {
  static properties = {
    table: {type: String},

    target: {type: Number},
    colPos: {type: Number},
    allowedContentTypes: {type: String},
    disallowedContentTypes: {type: String},
    columnName: {type: String},
    tx_container_parent: {type: Number},

    show: {type: Boolean, state: true, attribute: false},
    isTarget: {type: Boolean, state: true, attribute: false},
    isDimmed: {type: Boolean, state: true, attribute: false},
    placement: {type: Object, state: true, attribute: false},
    shift: {type: Object, state: true, attribute: false},
    error: {type: String, state: true, attribute: false},
    labelFit: {type: Object, state: true, attribute: false},
  };

  get uid() {
    return this.target < 0 ? -this.target : 0;
  }

  get isTop() {
    return this.target >= 0;
  }

  shouldShow() {
    const data = dragInProgressStore.value;
    if (!data) {
      return false;
    }

    if (data.uid === this.uid && data.table === this.table) {
      return false;
    }

    if (this.allowedContentTypes) {
      if (!this.allowedContentTypes.split(',').map(type => type.trim()).includes(data.CType)) {
        return false;
      }
    }
    if (this.disallowedContentTypes) {
      if (this.disallowedContentTypes.split(',').map(type => type.trim()).includes(data.CType)) {
        return false;
      }
    }

    if (this.isAnyOfMyParents(data.table, data.uid)) {
      return false;
    }

    const firstParent = findFirstParent(['ve-content-element', 've-content-area'], this);
    if (!firstParent) {
      this.error = 'ERROR: Cannot find parent <ve-content-element> or <ve-content-area> for drop zone';
      throw new Error(this.error);
    }

    switch (firstParent.tagName.toLowerCase()) {
      case 've-content-element':
        // my parent is a ve-content-element and the nextSibling of that is the dragged element => do not show drop zone (return false)
        if (firstParent.nextSibling) {
          const nextSibling = firstParent.nextElementSibling;
          if (nextSibling && nextSibling.tagName.toLowerCase() === 've-content-element') {
            if (nextSibling.table === data.table && nextSibling.uid === data.uid) {
              return false;
            }
          }
        }
        break;
      case 've-content-area':
        // my parent is a ve-content-area and the firstSibling is the dragged element => do not show drop zone (return false)
        if (firstParent.firstChild) {
          const firstChild = firstParent.firstElementChild;
          if (firstChild && firstChild.tagName.toLowerCase() === 've-content-element') {
            if (firstChild.table === data.table && firstChild.uid === data.uid) {
              return false;
            }
          }
        }
        break;
    }

    return true;
  }

  constructor() {
    super();
    this.isTarget = false;
    this.isDimmed = false;
    this.placement = null;
    this.shift = NO_SHIFT;
    this.labelFit = {
      variant: 'full',
      fontSize: LABEL.fontSize,
      lineCount: 1,
      hidden: false,
    };
    this.onDragInProgressChange = this.#onDragInProgressChange.bind(this);
  }

  connectedCallback() {
    super.connectedCallback();

    dragInProgressStore.addEventListener('change', this.onDragInProgressChange);
    registerDropZone(this);
  }

  disconnectedCallback() {
    dragInProgressStore.removeEventListener('change', this.onDragInProgressChange);
    unregisterDropZone(this);

    super.disconnectedCallback();
  }

  willUpdate(changedProperties) {
    if (!this.isTarget) {
      return;
    }
    if (changedProperties.has('isTarget')) {
      this.labelFit = this.#fitLabel();
      return;
    }
    if (changedProperties.has('placement')) {
      this.labelFit = this.#fitLabel();
      return;
    }
    if (changedProperties.has('shift')) {
      this.labelFit = this.#fitLabel();
    }
  }

  updated(changedProperties) {
    if (!this.isTarget) {
      return;
    }
    if (changedProperties.has('isTarget')) {
      this.placeLabel();
      return;
    }
    if (changedProperties.has('placement')) {
      this.placeLabel();
      return;
    }
    if (changedProperties.has('shift')) {
      this.placeLabel();
    }
  }

  /**
   * Keeps the label of the target on the screen, also while the page scrolls.
   */
  placeLabel() {
    const label = this.shadowRoot.querySelector('.label');
    if (!label) {
      return;
    }
    const screen = {width: document.documentElement.clientWidth, height: document.documentElement.clientHeight};
    const size = {width: label.offsetWidth, height: label.offsetHeight};
    const {left, top} = placeLabel(this.getLineRect(), size, screen, LABEL.screenMargin);
    label.style.left = `${left}px`;
    label.style.top = `${top}px`;
  }

  /**
   * @return {Element} the content area the dragged element goes into
   */
  get contentArea() {
    const host = this.getRootNode().host;
    return host.localName === 've-content-area' ? host : host.parentElement;
  }

  /**
   * @return {DOMRect|null}
   */
  getLineRect() {
    return this.shadowRoot?.querySelector('.dropArea')?.getBoundingClientRect() ?? null;
  }

  /**
   * @return {{y: number, left: number, right: number}|null} the horizontal line on the screen, without its shift
   */
  getHorizontalLine() {
    if (!this.show) {
      return null;
    }
    if (this.placement?.shape !== 'horizontal') {
      return null;
    }
    const origin = this.#getOrigin();
    const left = origin.left + this.placement.left;
    return {y: origin.top + this.placement.top, left, right: left + this.placement.width};
  }

  /**
   * @param {DragEvent} event
   */
  async drop(event) {
    const dataString = event.dataTransfer.getData('text/ve-drag');
    if (!dataString) {
      return;
    }
    event.preventDefault();
    const data = JSON.parse(dataString);

    const actionData = {
      action: 'paste',
      target: this.target,
      update: {
        colPos: this.colPos,
        ...(
          Number.isInteger(this.tx_container_parent) ?
            {tx_container_parent: this.tx_container_parent}
            : {}
        ),
      },
    };

    if (event.dataTransfer.dropEffect === 'copy') {
      // For copy we ask the user and if confirmed we do an immediate call useDataHandler
      // if not, we do nothing
      const hasChanges = dataHandlerStore.changesCount > 0;
      const isConfirmed = await confirmInModal(
        lll('frontend.copyContentElement'),
        hasChanges ? lll('frontend.confirmCopy.saveAll') : lll('frontend.confirmCopy'),
        hasChanges ? lll('frontend.confirmCopy.saveAndCopy') : lll('frontend.confirmCopy.copy'),
        lll('frontend.confirmCopy.cancel'),
      );
      if (!isConfirmed) {
        return;
      }

      dataHandlerStore.addCmd(data.table, data.uid, 'copy', actionData);

      sendMessage('doSave');
      const unsubscribe = onMessage('saveEnded', () => {
        unsubscribe();
        sendMessage('reloadFrames');
      });
      return;
    }

    dataHandlerStore.addCmd(data.table, data.uid, 'move', actionData);

    const firstParent = findFirstParent(['ve-content-element', 've-content-area'], this);

    if (!firstParent) {
      throw new Error('Cannot find parent ve-content-element or ve-content-area for drop zone');
    }
    const sourceElement = document.getElementById(data.table + ':' + data.uid);
    if (!sourceElement) {
      throw new Error('Cannot find source element for drop operation: ' + data.table + ':' + data.uid);
    }
    sourceElement.setAttribute('colPos', this.colPos);
    sourceElement.setAttribute('tx_container_parent', this.tx_container_parent);
    this.sendContentElementMoved(firstParent, sourceElement);
    sourceElement.showLanding();

    switch (firstParent.tagName.toLowerCase()) {
      case 've-content-element':
        // append after the area brick
        flipInsertBefore(firstParent.parentNode, sourceElement, firstParent.nextSibling);
        return;
      case 've-content-area':
        // append as first child of the column
        flipInsertBefore(firstParent, sourceElement, firstParent.firstChild);
        return;
    }
  }

  #onDragInProgressChange() {
    this.show = this.shouldShow();
    this.updatePlacement();
  }

  /**
   * Puts the line in the gap again, for example after an image above it loaded. The line is positioned in its
   * element, so it stays in the gap while the page scrolls.
   */
  updatePlacement() {
    if (!this.show) {
      return;
    }
    this.placement = this.#place();
  }

  /**
   * @return {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line').DropLinePlacement}
   */
  #place() {
    const host = this.getRootNode().host;
    const hostRect = host.getBoundingClientRect();
    const origin = this.#getOrigin();
    const elements = [...this.contentArea.children].filter(isShownContentElement);
    const rectOf = element => element?.getBoundingClientRect() ?? null;

    if (this.isTop) {
      return placeLineAtStart(origin, hostRect, rectOf(elements[0]), rectOf(elements[1]));
    }
    const index = elements.indexOf(host);
    return placeLineAfter(origin, hostRect, rectOf(elements[index + 1]), rectOf(elements[index - 1]));
  }

  /**
   * @return {{left: number, top: number}} the corner of the padding box of the host, the line is positioned in it
   */
  #getOrigin() {
    const host = this.getRootNode().host;
    const hostRect = host.getBoundingClientRect();
    return {left: hostRect.left + host.clientLeft, top: hostRect.top + host.clientTop};
  }

  /**
   * @return {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/drop-line').DropLinePlacement|null} the
   *   placement with the shift of a horizontal line, see coincident-lines.js
   */
  #getShiftedPlacement() {
    if (this.placement?.shape !== 'horizontal') {
      return this.placement;
    }
    return {
      ...this.placement,
      left: this.placement.left + this.shift.left,
      top: this.placement.top + this.shift.top,
      width: this.placement.width - this.shift.left - this.shift.right,
    };
  }

  /**
   * @return {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/label-fitting').DropZoneLabelFit}
   */
  #fitLabel() {
    const variants = this.getLabelVariants();
    const partsOfText = new Map(variants.map(variant => [getVariantText(variant), variant.parts]));
    const fit = fitDropZoneLabel(variants, {
      availableWidth: this.#getLabelMaxWidth() - LABEL.paddingInline * 2,
      availableHeight: LABEL.fontSize * DROP_ZONE_LABEL_FIT_DEFAULTS.lineHeight,
      measureText: (text, fontSize) => this.measureLabelParts(partsOfText.get(text), fontSize),
      maxFontSize: LABEL.fontSize,
      minFontSize: LABEL.minFontSize,
    });
    if (!fit.hidden) {
      return fit;
    }
    // no variant fits: the shortest one is cut
    return {variant: variants.at(-1).name, fontSize: LABEL.minFontSize, lineCount: 1, hidden: false};
  }

  /**
   * @return {number} as wide as a horizontal line, but at least LABEL.minWidth, and not wider than the screen
   */
  #getLabelMaxWidth() {
    const placement = this.#getShiftedPlacement();
    const lineWidth = placement?.shape === 'vertical' ? 0 : placement?.width ?? 0;
    const screenWidth = document.documentElement.clientWidth - LABEL.screenMargin * 2;
    return Math.min(Math.max(lineWidth, LABEL.minWidth), screenWidth);
  }

  /**
   * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/label-fitting').DropZoneLabelPart[]} parts
   * @return {import('lit').TemplateResult[]}
   */
  #renderLabelParts(parts) {
    return parts.map((part, index) => html`${index > 0 ? ' ' : ''}${part.type === 'value' ? html`<b>${part.text}</b>` : html`<small>${part.text}</small>`}`);
  }

  render() {
    if (this.error) {
      return html`
        <ve-error text="${this.error}"></ve-error>`;
    }
    const placement = this.#getShiftedPlacement();
    const shape = placement?.shape ?? 'horizontal';
    const classes = {
      dropArea: true,
      visible: this.show,
      isTarget: this.isTarget,
      dimmed: this.isDimmed,
      [shape]: true,
    };
    const position = {
      left: px(placement?.left),
      top: px(placement?.top),
      width: px(placement?.width),
      height: px(placement?.height),
    };

    const labelParts = this.getVisibleLabelParts();
    const labelStyles = {
      'font-size': `${this.labelFit.fontSize}px`,
      'line-height': `${DROP_ZONE_LABEL_FIT_DEFAULTS.lineHeight}`,
      'padding-inline': `${LABEL.paddingInline}px`,
      'max-width': `${this.#getLabelMaxWidth()}px`,
    };

    return html`
      <div class=${classMap(classes)} style=${styleMap(position)}>
        ${this.isTarget && !this.labelFit.hidden ?
          html`
            <span class="label" style=${styleMap(labelStyles)}>${this.#renderLabelParts(labelParts)}</span>`
          : ''}
      </div>
    `;
  }

  static styles = css`
    :host {
      /* No box: the content element takes the layout of the child that it replaces, for example a grid or a flex box.
         A box of the drop zone would be an item of that layout and move the items of the site. The lines are
         positioned in the padding box of the content element or the content area, see #getOrigin(). */
      display: contents;
    }

    .add-button {
      border-radius: 0.2em;
      border: black solid 1px;
      color: white;
      background: rgba(0, 0, 0, 0.5);
      padding: 0.5em;
      width: fit-content;
      cursor: pointer;
    }

    /* The line in the gap where the dragged element goes (drop-line.js). The lines of all places show while an element
       is dragged, the line of the target is thicker and has the label. The mouse pointer goes through the lines,
       drop-targeting.js finds the target. */
    .dropArea {
      --_thickness: 2px;
      display: none;
      position: absolute;
      z-index: 10000;
      pointer-events: none;
      box-sizing: border-box;
      border-radius: var(--_thickness);
      opacity: 0.8;
      transition: opacity 0.15s ease, width 0.15s ease, height 0.15s ease;

      &.visible {
        display: block;
      }

      /* accent and light dashes: one of the two always stands out from the page behind */
      &.horizontal {
        height: var(--_thickness);
        translate: 0 -50%;
        background: repeating-linear-gradient(in srgb 90deg, var(--ve-accent) 0 6px, var(--_ve-ring-light) 6px 10px);
      }

      &.vertical {
        width: var(--_thickness);
        translate: -50% 0;
        background: repeating-linear-gradient(in srgb 180deg, var(--ve-accent) 0 6px, var(--_ve-ring-light) 6px 10px);
      }

      /* an empty content area */
      &.box {
        min-height: 24px;
        border: 2px dashed var(--ve-accent);
        border-radius: 4px;
        background: color-mix(in srgb, var(--ve-accent) 6%, transparent);
      }

      /* a spread line lies on the content, see coincident-lines.js: away from the target, it does not look like
         struck-through text */
      &.dimmed {
        opacity: 0.35;
      }

      /* over the other lines, so that no line crosses its label */
      &.isTarget {
        --_thickness: 4px;
        z-index: 10001;
        opacity: 1;
        background: var(--ve-accent);
        box-shadow: 0 0 0 2px var(--_ve-ring-light);
      }

      &.box.isTarget {
        border-style: solid;
        background: color-mix(in srgb, var(--ve-accent) 14%, transparent);
      }
    }

    /* the lines fade in when the drag starts */
    @starting-style {
      .dropArea.visible {
        opacity: 0;
      }
    }

    /* on the middle of the line */
    .label {
      position: absolute;
      left: 50%;
      top: 50%;
      translate: -50% -50%;
      box-sizing: border-box;
      width: max-content;
      padding-block: 3px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      border-radius: 999px;
      background: var(--ve-accent);
      color: var(--ve-halo);
      box-shadow: 0 0 0 2px var(--_ve-ring-light), 0 4px 12px rgba(0, 0, 0, 0.25);
      animation: label-in 0.15s ease-out;
    }

    .label b,
    .labelProbe b {
      font-weight: 600;
    }

    /* measures the text of the label in the font of the page, see measureLabelParts() */
    .labelProbe {
      position: fixed;
      left: 0;
      top: 0;
      width: max-content;
      white-space: nowrap;
      visibility: hidden;
      pointer-events: none;
    }

    @keyframes label-in {
      from {
        opacity: 0;
        scale: 0.9;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .dropArea,
      .label {
        transition: none;
        animation: none;
      }
    }
  `;

  /**
   * @param {string} table
   * @param {number} uid
   * @param {HTMLElement} element
   * @returns {boolean}
   */
  isAnyOfMyParents(table, uid, element = this.parentElement || this.parentNode.host) {
    if (element.localName === 've-content-element') {
      if (element.table === table && element.uid === uid) {
        return true;
      }
    }
    const parentElement = element.parentElement;
    if (!parentElement) {
      return false;
    }
    return this.isAnyOfMyParents(table, uid, parentElement);
  }

  /**
   * @param {HTMLElement} firstParent
   * @param {HTMLElement} sourceElement
   * @return {void}
   */
  sendContentElementMoved(firstParent, sourceElement) {
    if (window.veInfo.languageId !== 0 || sourceElement.table !== 'tt_content' || !sourceElement.scrollPositionId) {
      return;
    }

    const target = this.getContentElementMovedTarget(firstParent);
    if (target.mode === 'after' && !target.targetScrollPositionId) {
      return;
    }

    sendMessage('contentElementMoved', {
      table: sourceElement.table,
      scrollPositionId: sourceElement.scrollPositionId,
      ...target,
    }, 'parent');
  }

  /**
   * @param {HTMLElement} firstParent
   * @return {{mode: 'after', targetScrollPositionId: string}|{mode: 'area-start', colPos: number, containerScrollPositionId: string|null}}
   */
  getContentElementMovedTarget(firstParent) {
    if (firstParent.tagName.toLowerCase() === 've-content-element') {
      return {
        mode: 'after',
        targetScrollPositionId: firstParent.scrollPositionId,
      };
    }

    return {
      mode: 'area-start',
      colPos: this.colPos,
      containerScrollPositionId: this.getContainerScrollPositionId(),
    };
  }

  /**
   * @return {string|null}
   */
  getContainerScrollPositionId() {
    return this.getContainerElement()?.scrollPositionId ?? null;
  }

  /**
   * In a workspace or in a translation, tx_container_parent is not the uid of the container: it is the uid of the
   * live record in the default language. Thus the container is the content element around the content area.
   *
   * @return {HTMLElement|null} the content element with the content area of this drop zone (EXT:container, EXT:flux)
   */
  getContainerElement() {
    if (!this.tx_container_parent && this.colPos <= 99) {
      return null;
    }

    return this.contentArea.parentElement?.closest('ve-content-element') ?? null;
  }

  /**
   * @param uid {number}
   * @return {string}
   */
  getComponentName(uid) {
    const element = document.querySelector('ve-content-element[id="' + this.table + ':' + uid + '"]');
    if (!element) {
      return 'element not found';
    }
    return element.getAttribute('elementName');
  }

  /**
   * @return {{type: string, text: string}|[{type: string, text: string},{type: string, text: string},{type: string, text: string},{type: string, text: string}]|[{type: string, text: string},{type: string, text: string}]|DropZoneLabelPart[]|*|*[]}
   */
  getVisibleLabelParts() {
    const variants = this.getLabelVariants();
    return variants.find(variant => variant.name === this.labelFit.variant)?.parts || [];
  }

  /**
   * @return {[{name: string, parts: *[]},{name: string, parts: *[]},{name: string, parts: [{type: string, text: *},{type: string, text: string}]}]}
   */
  getLabelVariants() {
    const afterParts = [];
    const containerParts = [];

    if (this.target < 0) {
      afterParts.push(
        {type: 'label', text: lll('frontend.after')},
        {type: 'value', text: this.getComponentName(this.target * -1)},
      );
    }
    const containerElement = this.getContainerElement();
    if (containerElement) {
      containerParts.push(
        {type: 'label', text: lll('frontend.in')},
        {type: 'value', text: containerElement.getAttribute('elementName')},
      );
    }

    const columnName = this.columnName || (this.colPos % 100);
    const columnParts = [
      {type: 'label', text: lll('frontend.inColumn')},
      {type: 'value', text: String(columnName)},
    ];

    return [
      {
        name: 'full',
        parts: [...afterParts, ...containerParts, ...columnParts],
      },
      {
        name: 'without-container',
        parts: [...afterParts, ...columnParts],
      },
      {
        name: 'column',
        parts: columnParts,
      },
    ];
  }

  /**
   * @param {import('@typo3/visual-editor/Frontend/components/ve-drop-zone/label-fitting').DropZoneLabelPart[]} parts
   * @param {number} fontSize
   * @return {number} the width of the text of the label, in the font of the page and with the bold parts
   */
  measureLabelParts(parts, fontSize) {
    if (!this.labelProbe) {
      this.labelProbe = document.createElement('span');
      this.labelProbe.className = 'labelProbe';
      this.shadowRoot.append(this.labelProbe);
    }
    this.labelProbe.style.fontSize = `${fontSize}px`;
    render(this.#renderLabelParts(parts), this.labelProbe);
    return this.labelProbe.getBoundingClientRect().width;
  }
}

/**
 * @param {string[]} tagNamesToFind
 * @param {HTMLElement} element
 * @return {HTMLElement}
 */
function findFirstParent(tagNamesToFind, element) {
  if (tagNamesToFind.includes(element.tagName.toLowerCase())) {
    return element;
  }
  const parentElement = element.parentNode;
  if (!parentElement) {
    return null;
  }
  if (parentElement instanceof ShadowRoot) {
    return findFirstParent(tagNamesToFind, parentElement.host);
  }
  return findFirstParent(tagNamesToFind, parentElement);
}

customElements.define('ve-drop-zone', VeDropZone);
