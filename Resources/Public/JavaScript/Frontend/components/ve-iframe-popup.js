import {css, html, LitElement} from 'lit';
import {sendMessage} from '@typo3/visual-editor/Shared/iframe-messaging';

/**
 * @param {string} src
 * @param {string} title
 * @param {'medium' | 'large' | 'full'} size
 * @param {'iframe' | 'ajax'} type
 */
export function openModal(src, title, size = 'large', type = 'iframe') {
  const message = {
    src: src + '%23ve-close',
    title,
    size,
    type,
  };
  sendMessage('openModal', message);
}

/**
 * @extends {HTMLElement}
 */
export class VeIframePopup extends LitElement {
  static properties = {
    title: {type: String},
    src: {type: String},
    size: {type: String},
    type: {type: String},
  };

  static styles = css`
        /* a flex container does not show the white space around the button, and its height does not depend on the line height of the site */
        :host {
          display: inline-flex;
          padding: 5px;
        }
        /* like a small default button of the backend (btn btn-default btn-sm) */
        button {
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 0.35em;
            padding: 0.45em 0.75em;
            font-family: inherit;
            font-size: 13px;
            line-height: 1.4;
            /* the button does not show the line breaks of the template, also when the site keeps line breaks */
            white-space: normal;
            color: var(--ve-button-color);
            background-color: var(--ve-button-bg);
            border: 1px solid var(--ve-button-border-color);
            border-radius: var(--ve-button-radius);
            transition: background-color 0.15s ease-in-out, border-color 0.15s ease-in-out;
        }

        button:hover {
            background-color: var(--ve-button-hover-bg);
            /* a little darker, like the border of a hovered button of the backend */
            border-color: color-mix(in srgb, var(--ve-button-border-color) 90%, var(--ve-button-color));
        }

        button:focus-visible {
            outline: 2px solid var(--ve-accent);
            outline-offset: 2px;
        }
    `;

  constructor() {
    super();
    this.size = 'large';
    this.type = 'iframe';
  }

  _click(event) {
    event.preventDefault();
    const title = this.title;
    const size = this.size;
    const type = this.type;
    const src = this.src;
    openModal(src, title, size, type);
  }

  render() {
    return html`
            <button type="button" @click="${this._click}" title="${this.title}" aria-label="${this.title}">
              <slot></slot>
            </button>
        `;
  }
}

customElements.define('ve-iframe-popup', VeIframePopup);
