<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\Service;

use Generator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\Domain\RecordFactory;
use TYPO3\CMS\Core\Domain\RecordInterface;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Core\Schema\Capability\TcaSchemaCapability;
use TYPO3\CMS\Core\Schema\Exception\UndefinedFieldException;
use TYPO3\CMS\Core\Schema\TcaSchemaFactory;
use TYPO3\CMS\VisualEditor\Service\RecordSchemaResolver;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

final class RecordSchemaResolverTest extends FunctionalTestCase
{
    protected array $coreExtensionsToLoad = [
        'rte_ckeditor',
    ];

    protected array $testExtensionsToLoad = [
        'typo3conf/ext/visual_editor',
    ];

    /**
     * @param array<string, mixed> $ctrl
     * @param array<string, array<string, mixed>> $types
     */
    #[Test]
    #[DataProvider('resolverDataProvider')]
    public function resolvesLikeTheDataHandler(
        array $ctrl,
        array $types,
        string $field,
        string $expectedSchemaName,
        string $expectedLabel,
    ): void {
        $record = $this->createRecord($ctrl, $types);
        $schema = $this->get(RecordSchemaResolver::class)->getSchemaForField($record, $field);

        self::assertSame($expectedSchemaName, $schema->getName());
        self::assertSame($expectedLabel, $schema->getField($field)->getLabel());
    }

    public static function resolverDataProvider(): Generator
    {
        yield 'own type' => [
            'ctrl' => ['type' => 'record_type'],
            'types' => ['custom' => self::type('Label of type custom'), '0' => self::type('Label of type 0'), '1' => self::type('Label of type 1')],
            'field' => 'title',
            'expectedSchemaName' => 'tx_visualeditor_test.custom',
            'expectedLabel' => 'Label of type custom',
        ];
        yield 'main schema for a field that the own type does not have' => [
            'ctrl' => ['type' => 'record_type'],
            'types' => ['custom' => self::type('Label of type custom')],
            'field' => 'subtitle',
            'expectedSchemaName' => 'tx_visualeditor_test',
            'expectedLabel' => 'Subtitle of the main schema',
        ];
        yield 'main schema for a record type without definition, not type 0' => [
            'ctrl' => ['type' => 'record_type'],
            'types' => ['other' => self::type('Label of type other'), '0' => self::type('Label of type 0'), '1' => self::type('Label of type 1')],
            'field' => 'title',
            'expectedSchemaName' => 'tx_visualeditor_test',
            'expectedLabel' => 'Label of the main schema',
        ];
        yield 'main schema for a record type without definition, not type 1' => [
            'ctrl' => ['type' => 'record_type'],
            'types' => ['other' => self::type('Label of type other'), '1' => self::type('Label of type 1')],
            'field' => 'title',
            'expectedSchemaName' => 'tx_visualeditor_test',
            'expectedLabel' => 'Label of the main schema',
        ];
        yield 'main schema for a table without type field' => [
            'ctrl' => [],
            'types' => ['1' => ['showitem' => 'title']],
            'field' => 'title',
            'expectedSchemaName' => 'tx_visualeditor_test',
            'expectedLabel' => 'Label of the main schema',
        ];
    }

    #[Test]
    public function fieldThatTheTableDoesNotHaveThrowsExceptionOfTheCore(): void
    {
        $record = $this->createRecord(['type' => 'record_type'], ['custom' => self::type('Label of type custom')]);

        $this->expectException(UndefinedFieldException::class);
        $this->expectExceptionCode(1661615151);

        $this->get(RecordSchemaResolver::class)->getSchemaForField($record, 'unknown')->getField('unknown');
    }

    #[Test]
    #[DataProvider('typeOfRelatedRecordDataProvider')]
    public function typeOfRelatedRecordResolvesLikeTheDataHandler(int $fileUid, string $expectedRecordType, string $expectedSchemaName): void
    {
        if ((new Typo3Version())->getMajorVersion() < 14) {
            self::markTestSkipped('TYPO3 v13 does not give a record the type of a related record.');
        }

        $this->importCSVDataSet(__DIR__ . '/Fixtures/related_record_type.csv');
        $record = $this->get(RecordFactory::class)->createRawRecord('sys_file_reference', [
            'uid' => 1,
            'pid' => 1,
            'uid_local' => $fileUid,
            'alternative' => 'Alternative text',
        ]);

        $schema = $this->get(RecordSchemaResolver::class)->getSchemaForField($record, 'alternative');

        self::assertSame($expectedRecordType, $record->getRecordType());
        self::assertSame($expectedSchemaName, $schema->getName());
        self::assertTrue($schema->hasField('alternative'));
    }

    public static function typeOfRelatedRecordDataProvider(): Generator
    {
        // Only the type of images has the field "alternative".
        yield 'sub schema for the type of an image' => [
            'fileUid' => 1,
            'expectedRecordType' => '2',
            'expectedSchemaName' => 'sys_file_reference.2',
        ];
        yield 'main schema for the type of a video' => [
            'fileUid' => 2,
            'expectedRecordType' => '4',
            'expectedSchemaName' => 'sys_file_reference',
        ];
    }

    #[Test]
    public function capabilityGivesTheSchemaOfItsField(): void
    {
        $record = $this->createRecord(
            ['type' => 'record_type', 'enablecolumns' => ['disabled' => 'hidden']],
            ['custom' => ['showitem' => 'record_type,hidden', 'columnsOverrides' => ['hidden' => ['label' => 'Hidden of type custom']]]],
        );

        $schema = $this->get(RecordSchemaResolver::class)->getSchemaForField($record, TcaSchemaCapability::RestrictionDisabledField);

        self::assertSame('tx_visualeditor_test.custom', $schema->getName());
        self::assertSame('Hidden of type custom', $schema->getField('hidden')->getLabel());
    }

    #[Test]
    public function capabilityThatTheTableDoesNotHaveThrowsException(): void
    {
        $record = $this->createRecord(['type' => 'record_type'], ['custom' => self::type('Label of type custom')]);

        $this->expectException(UndefinedFieldException::class);
        $this->expectExceptionCode(1796813847);
        $this->expectExceptionMessage('The table "tx_visualeditor_test" does not have the capability "RestrictionDisabledField".');

        $this->get(RecordSchemaResolver::class)->getSchemaForField($record, TcaSchemaCapability::RestrictionDisabledField);
    }

    #[Test]
    public function capabilityWithoutFieldThrowsException(): void
    {
        $record = $this->createRecord(['type' => 'record_type', 'readOnly' => true], ['custom' => self::type('Label of type custom')]);

        $this->expectException(UndefinedFieldException::class);
        $this->expectExceptionCode(1796813848);
        $this->expectExceptionMessage('The capability "AccessReadOnly" of the table "tx_visualeditor_test" does not name a field.');

        $this->get(RecordSchemaResolver::class)->getSchemaForField($record, TcaSchemaCapability::AccessReadOnly);
    }

    /**
     * @param array<string, mixed> $ctrl
     * @param array<string, array<string, mixed>> $types
     */
    private function createRecord(array $ctrl, array $types): RecordInterface
    {
        $GLOBALS['TCA']['tx_visualeditor_test'] = [
            'ctrl' => ['title' => 'Test', ...$ctrl],
            'columns' => [
                'record_type' => ['label' => 'Type', 'config' => ['type' => 'input']],
                'title' => ['label' => 'Label of the main schema', 'config' => ['type' => 'input']],
                'subtitle' => ['label' => 'Subtitle of the main schema', 'config' => ['type' => 'input']],
                'hidden' => ['label' => 'Hidden of the main schema', 'config' => ['type' => 'check']],
            ],
            'types' => $types,
        ];
        $this->get(TcaSchemaFactory::class)->rebuild($GLOBALS['TCA']);
        return $this->get(RecordFactory::class)->createRawRecord('tx_visualeditor_test', [
            'uid' => 1,
            'pid' => 1,
            'record_type' => 'custom',
            'title' => 'Title',
            'subtitle' => 'Subtitle',
            'hidden' => 0,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private static function type(string $titleLabel): array
    {
        return [
            'showitem' => 'record_type,title',
            'columnsOverrides' => [
                'title' => ['label' => $titleLabel],
            ],
        ];
    }
}
