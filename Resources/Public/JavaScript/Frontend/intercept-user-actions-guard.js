import {lll} from '@typo3/core/lit-helper.js';
import Modal from '@typo3/backend/modal.js';
import Severity from '@typo3/backend/severity.js';
import {ModuleStateStorage} from '@typo3/backend/storage/module-state-storage.js';
import {onMessage, sendMessage} from '@typo3/visual-editor/Shared/iframe-messaging';

export class InterceptUserActionsGuard {
  constructor(dataHandlerStore) {
    this.dataHandlerStore = dataHandlerStore;

    window.addEventListener('beforeunload', (event) => {
      if (this.dataHandlerStore.changesCount) {
        event.preventDefault();
      }
    });

    top.TYPO3.Backend.consumerScope.attach(this);
    window.addEventListener('pagehide', () => top.TYPO3.Backend.consumerScope.detach(this), {once: true});
  }

  /**
   * @param interactionRequest  {{ concernsTypes(possible: string[]): any }}
   * @return {Promise<void>}
   */
  async consume(interactionRequest) {
    if (!interactionRequest.concernsTypes(['typo3.setUrl', 'typo3.beforeSetUrl', 'typo3.refresh'])) {
      return;
    }

    const hasChanges = this.dataHandlerStore.changesCount > 0;
    if (!hasChanges) {
      return;
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const keepEditing = () => {
        if (settled) {
          return;
        }
        settled = true;
        // the page tree selects the clicked page before it asks: select the edited page again
        ModuleStateStorage.update('web', window.veInfo.pageId);
        reject();
      };
      const buttons = [
        {
          text: lll('buttons.confirm.close_without_save.no'),
          btnClass: 'btn-default',
          trigger: (_e, modal) => {
            modal.hideModal();
            keepEditing();
          },
        },
        {
          text: lll('buttons.confirm.close_without_save.yes'),
          btnClass: 'btn-warning',
          trigger: (_e, modal) => {
            settled = true;
            modal.hideModal();
            this.dataHandlerStore.reset();
            resolve();
          },
        },
      ];

      const noErrors = this.dataHandlerStore.invalidCount === 0;
      if (noErrors) {
        buttons.push({
          text: lll('buttons.confirm.save_and_close'),
          btnClass: 'btn-primary',
          trigger: async (_e, modal) => {
            settled = true;
            modal.hideModal();
            sendMessage('doSave');
            const unsubscribe = onMessage('saveEnded', () => {
              unsubscribe();
              resolve();
            });
          },
        });
      }

      const modal = Modal.confirm(
        lll('label.confirm.close_without_save.title'),
        lll('label.confirm.close_without_save.content'),
        Severity.warning,
        buttons,
      );
      // closing the modal (close button, Escape) also keeps editing
      modal.addEventListener('typo3-modal-hidden', keepEditing);
    });
  }
}
