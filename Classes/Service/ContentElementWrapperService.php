<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Service;

use Psr\Http\Message\ServerRequestInterface;
use Symfony\Component\DependencyInjection\Attribute\Autoconfigure;
use TYPO3\CMS\Core\Authentication\BackendUserAuthentication;
use TYPO3\CMS\Core\Domain\Record;
use TYPO3\CMS\Core\Domain\RecordFactory;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Core\Schema\Capability\TcaSchemaCapability;
use TYPO3\CMS\Core\Schema\Field\FieldTypeInterface;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use TYPO3Fluid\Fluid\Core\ViewHelper\TagBuilder;
use UnexpectedValueException;

use function json_encode;

use const JSON_THROW_ON_ERROR;

#[Autoconfigure(public: true)]
final readonly class ContentElementWrapperService
{
    public function __construct(
        private RecordFactory $recordFactory,
        private EditModeService $editModeService,
        private RecordSchemaResolver $recordSchemaResolver,
        private LocalizationService $localizationService,
        private AppearanceFieldsService $appearanceFieldsService,
        private Typo3Version $typo3Version,
    ) {
    }

    /**
     * @param array<string, mixed> $data the raw database row
     */
    public function wrapContentElementHtml(string $table, array $data, string $content, ServerRequestInterface $request): string
    {
        if (!$this->editModeService->isEditMode($request)) {
            return $content;
        }

        $this->editModeService->init($request);

        $canModifyRecord = true;
        /** @var BackendUserAuthentication $beUser */
        $beUser = $GLOBALS['BE_USER'];
        if (!$beUser->check('tables_modify', $table)) {
            $canModifyRecord = false; // no edit rights
        }

        if ($table === 'tt_content' && !$beUser->check('explicit_allowdeny', 'tt_content:CType:' . $data['CType'])) {
            $canModifyRecord = false;
            // no access to this content element type
        }

        $record = $this->recordFactory->createResolvedRecordFromDatabaseRow($table, $data);
        if (!$record instanceof Record) {
            throw new UnexpectedValueException('Record array must be a ' . Record::class, 1772465047);
        }

        $schema = $this->recordSchemaResolver->getSchemaForField($record, TcaSchemaCapability::RestrictionDisabledField);
        $hiddenField = $schema->getCapability(TcaSchemaCapability::RestrictionDisabledField)->getField();
        $hiddenFieldName = $this->canEditField($hiddenField, $record, $beUser) ? $hiddenField->getName() : '';

        $tag = GeneralUtility::makeInstance(TagBuilder::class, 've-content-element', $content);
        $tag->forceClosingTag(true);
        $tag->addAttribute('elementName', $this->getContentTypeLabel($record));
        $tag->addAttribute('CType', $record->get('CType'));
        $tag->addAttribute('table', $table);

        $uid = $record->getComputedProperties()->getLocalizedUid() ?: $record->getComputedProperties()->getVersionedUid() ?: $record->getUid();
        $tag->addAttribute('id', $table . ':' . $uid);
        $tag->addAttribute('uid', (string)$uid);
        $tag->addAttribute('scrollPositionId', $table . ':' . $record->getUid());
        $tag->addAttribute('pid', (string)$record->getPid());
        $tag->addAttribute('colPos', $record->get('colPos'));
        $tag->addAttribute('hiddenFieldName', $hiddenFieldName);
        if ($canModifyRecord) {
            $tag->addAttribute('canModifyRecord', 'true');

            // TODO remove the version check if TYPO3 v14 is the minimum requirement
            if ($this->typo3Version->getMajorVersion() >= 14) {
                $appearanceFields = $this->appearanceFieldsService->getFields($record, $data, $request);
                if ($appearanceFields !== []) {
                    $tag->addAttribute('appearanceFields', json_encode($appearanceFields, JSON_THROW_ON_ERROR));
                }
            }
        }

        if (!$record->getLanguageInfo()?->getTranslationParent()) {
            $tag->addAttribute('canBeMoved', 'true');
        }

        if ($record->getSystemProperties()?->isDisabled()) {
            $tag->addAttribute('isHidden', 'true');
        }

        if ($record->has('tx_container_parent')) {
            // EXT:container compatibility
            $tag->addAttribute('tx_container_parent', $record->getRawRecord()->get('tx_container_parent'));
            // TODO (test with sys_language_uid > 1) (test with workspace) possibly we need to find the correct overlay uid
        }

        return $tag->render();
    }

    private function canEditField(FieldTypeInterface $field, Record $record, BackendUserAuthentication $beUser): bool
    {
        if (!$field->supportsAccessControl()) {
            return true;
        }

        return $beUser->check('non_exclude_fields', $record->getMainType() . ':' . $field->getName());
    }

    private function getContentTypeLabel(Record $record): string
    {
        $recordType = $record->getRecordType() ?? '';
        foreach ($GLOBALS['TCA']['tt_content']['columns']['CType']['config']['items'] as $item) {
            if ($item['value'] === $recordType && isset($item['label'])) {
                return $this->localizationService->tryTranslation($item['label']);
            }
        }

        return $recordType;
    }
}
