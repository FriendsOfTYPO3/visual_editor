import Modal from '@typo3/backend/modal.js';
import Severity from '@typo3/backend/severity.js';

/**
 * Asks the editor in a modal of the TYPO3 backend, so that the question has the look of the backend.
 * The modal closes also with the escape key or its close button: then the answer is false.
 *
 * @param {string} title
 * @param {string} content
 * @param {string} confirmText the label of the button that confirms
 * @param {string} cancelText
 * @returns {Promise<boolean>} true only when the editor clicks the button that confirms
 */
export function confirmInModal(title, content, confirmText, cancelText) {
  return new Promise((resolve) => {
    let isConfirmed = false;
    const modal = Modal.confirm(title, content, Severity.warning, [
      {
        text: cancelText,
        active: true,
        btnClass: 'btn-default',
        name: 'cancel',
        trigger: (_event, modal) => modal.hideModal(),
      },
      {
        text: confirmText,
        btnClass: 'btn-warning',
        name: 'ok',
        trigger: (_event, modal) => {
          isConfirmed = true;
          modal.hideModal();
        },
      },
    ]);
    modal.addEventListener('typo3-modal-hidden', () => resolve(isConfirmed));
  });
}
