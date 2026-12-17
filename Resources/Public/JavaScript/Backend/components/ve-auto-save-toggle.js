import {html, LitElement} from 'lit';
import {onMessageDebounced} from '@typo3/visual-editor/Shared/iframe-messaging';
import {autoSaveActive} from '@typo3/visual-editor/Shared/local-stores';
import {VeBackendSaveButton} from '@typo3/visual-editor/Backend/components/ve-backend-save-button';
import {buttonLabelStyles} from '@typo3/visual-editor/Backend/components/button-label-styles';

/**
 * @extends {HTMLElement}
 */
export class VeAutoSaveToggle extends LitElement {
  static properties = {
    workspace: {type: Number},
    isWorkspaceInstalled: {type: Number},
    active: {type: Boolean},
    label: {type: String},
  };

  willUpdate(changedProperties) {
    this.classList.toggle('btn-primary', this.active);
    this.classList.toggle('active', this.active);
    this.classList.toggle('btn-default', !this.active);
    this.setAttribute('role', 'switch');
    this.setAttribute('aria-checked', String(this.active));
    this.setAttribute('aria-disabled', String(this.hasAttribute('disabled')));
    this.tabIndex = this.hasAttribute('disabled') ? -1 : 0;
    this.setAttribute('aria-label', this.label);
  }

  firstUpdated(changedProperties) {
    // default set if workspace is active
    this.active = this.workspace !== 0;

    // if user has a stored setting, use that:
    if (this.active) {
      this.active = autoSaveActive.get();
    }
  }

  constructor() {
    super();
    this.count = 0;
    this.invalidCount = 0;
    this.label = this.innerText;
    this.disposeUpdateEditorStateListener = null;
    this.onClick = this.#onClick.bind(this);
    this.onKeydown = this.#onKeydown.bind(this);
  }

  connectedCallback() {
    super.connectedCallback();

    if (!this.disposeUpdateEditorStateListener) {
      this.disposeUpdateEditorStateListener = onMessageDebounced('updateEditorState', this.#onEditorStateMessage.bind(this), 1000);
    }

    this.addEventListener('click', this.onClick);
    this.addEventListener('keydown', this.onKeydown);
  }

  disconnectedCallback() {
    this.disposeUpdateEditorStateListener?.();
    this.disposeUpdateEditorStateListener = null;
    this.removeEventListener('click', this.onClick);
    this.removeEventListener('keydown', this.onKeydown);

    super.disconnectedCallback();
  }

  render() {
    const icon = this.active ? 'actions-toggle-on' : 'actions-toggle-off';
    return html`
      <typo3-backend-icon identifier="${icon}" size="small"></typo3-backend-icon>
      <span class="label">${this.label}</span>`;
  }

  #onEditorStateMessage({count, invalidCount}) {
    this.count = count;
    this.invalidCount = invalidCount;
    if (this.active && this.count > 0 && this.invalidCount === 0) {
      this.triggerDoSave();
    }
  }

  #onClick(e) {
    if (this.hasAttribute('disabled')) {
      return;
    }

    e.preventDefault();
    this.active = !this.active;

    autoSaveActive.set(this.active);

    if (this.active && this.count > 0 && this.invalidCount === 0) {
      this.triggerDoSave();
    }
  }

  triggerDoSave() {
    const element = document.querySelector('ve-backend-save-button');
    if (!(element instanceof VeBackendSaveButton)) {
      throw new Error('ve-backend-save-button is missing, could not autosave');
    }
    element.doSave({notify: false});
  }

  #onKeydown(e) {
    if (this.hasAttribute('disabled') || (e.key !== 'Enter' && e.key !== ' ')) {
      return;
    }
    e.preventDefault();
    this.#onClick(e);
  }

  static styles = buttonLabelStyles;
}

customElements.define('ve-auto-save-toggle', VeAutoSaveToggle);
