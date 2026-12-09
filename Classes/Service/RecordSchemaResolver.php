<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Service;

use TYPO3\CMS\Core\Domain\RecordInterface;
use TYPO3\CMS\Core\Schema\Capability\FieldCapability;
use TYPO3\CMS\Core\Schema\Capability\TcaSchemaCapability;
use TYPO3\CMS\Core\Schema\Exception\UndefinedFieldException;
use TYPO3\CMS\Core\Schema\TcaSchema;
use TYPO3\CMS\Core\Schema\TcaSchemaFactory;

final readonly class RecordSchemaResolver
{
    public function __construct(
        private TcaSchemaFactory $tcaSchemaFactory,
    ) {
    }

    /**
     * Gives the schema for the table data (for example the title) and for the field of a record.
     * Follows DataHandler::resolveFieldConfigurationAndRespectColumnsOverrides() of TYPO3 v14, also on TYPO3 v13:
     * the sub schema of the record type if it has the field, else the main schema.
     * For a capability, the main schema gives the name of the field.
     *
     * @throws UndefinedFieldException
     */
    public function getSchemaForField(RecordInterface $record, string|TcaSchemaCapability $field): TcaSchema
    {
        $schema = $this->tcaSchemaFactory->get($record->getMainType());
        $fieldName = $field instanceof TcaSchemaCapability ? $this->getFieldNameOfCapability($schema, $field) : $field;
        $recordType = $record->getRecordType() ?? '';
        if (!$schema->hasSubSchema($recordType)) {
            return $schema;
        }

        $subSchema = $schema->getSubSchema($recordType);
        if (!$subSchema->hasField($fieldName)) {
            return $schema;
        }

        return $subSchema;
    }

    /**
     * @throws UndefinedFieldException
     */
    private function getFieldNameOfCapability(TcaSchema $schema, TcaSchemaCapability $capability): string
    {
        // getCapability() does not check if the table has the capability.
        if (!$schema->hasCapability($capability)) {
            throw new UndefinedFieldException(
                'The table "' . $schema->getName() . '" does not have the capability "' . $capability->name . '".',
                1796813847,
            );
        }

        $fieldCapability = $schema->getCapability($capability);
        if (!$fieldCapability instanceof FieldCapability) {
            throw new UndefinedFieldException(
                'The capability "' . $capability->name . '" of the table "' . $schema->getName() . '" does not name a field.',
                1796813848,
            );
        }

        return $fieldCapability->getFieldName();
    }
}
