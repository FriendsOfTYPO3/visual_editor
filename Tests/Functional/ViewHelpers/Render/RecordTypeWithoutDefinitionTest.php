<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\ViewHelpers\Render;

use Generator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequest;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequestContext;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

use function html_entity_decode;
use function json_decode;
use function preg_match;

use const JSON_THROW_ON_ERROR;

final class RecordTypeWithoutDefinitionTest extends FunctionalTestCase
{
    protected array $coreExtensionsToLoad = [
        'rte_ckeditor',
    ];

    protected array $testExtensionsToLoad = [
        __DIR__ . '/../../Fixtures/Extensions/backend_user_session',
        __DIR__ . '/../../Fixtures/Extensions/record_type_without_definition',
        'typo3conf/ext/visual_editor',
    ];

    protected array $configurationToUseInTestInstance = [
        'RTE' => [
            'Presets' => [
                've_main_schema' => 'EXT:visual_editor/Tests/Functional/ViewHelpers/Render/Fixtures/RteMainSchema.yaml',
                've_default_type' => 'EXT:visual_editor/Tests/Functional/ViewHelpers/Render/Fixtures/RteDefaultType.yaml',
                've_page_tsconfig' => 'EXT:visual_editor/Tests/Functional/ViewHelpers/Render/Fixtures/RtePageTsConfig.yaml',
            ],
        ],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__ . '/Fixtures/record_type_without_definition.csv');
        $this->get(SiteWriter::class)->write('test', [
            'rootPageId' => 1,
            'base' => 'https://example.com/',
            'languages' => [
                [
                    'languageId' => 0,
                    'title' => 'English',
                    'locale' => 'en_US.UTF-8',
                    'base' => '/',
                ],
            ],
        ]);
        $this->setUpFrontendRootPage(1, ['EXT:visual_editor/Tests/Functional/ViewHelpers/Render/Fixtures/record_type_without_definition.typoscript']);
    }

    #[Test]
    public function fieldOfRecordTypeWithoutDefinitionIsEditableWithLabelOfTheMainSchema(): void
    {
        $content = $this->requestPageInEditMode('https://example.com/');

        self::assertStringContainsString('<ve-content-element', $content);
        self::assertStringNotContainsString('Header of the default type', $content);
        self::assertMatchesRegularExpression('/<ve-editable-text [^>]* name="[^"]*: Header"/', $content);
    }

    #[Test]
    #[DataProvider('richTextConfigurationDataProvider')]
    public function richTextOfRecordTypeWithoutDefinitionUsesTheConfigurationOfTheDataHandler(string $url, string $expectedToolbarItem): void
    {
        $content = $this->requestPageInEditMode($url);

        self::assertSame(1, preg_match('/<ve-editable-rich-text [^>]* options="([^"]*)"/', $content, $matches));
        $options = json_decode(html_entity_decode($matches[1] ?? ''), true, 512, JSON_THROW_ON_ERROR);
        self::assertSame([$expectedToolbarItem], $options['toolbar']['items']);
    }

    public static function richTextConfigurationDataProvider(): Generator
    {
        yield 'preset of the main schema, not of the type "0"' => [
            'url' => 'https://example.com/',
            'expectedToolbarItem' => 'bold',
        ];
        yield 'preset of the type "0" in the page TSconfig' => [
            'url' => 'https://example.com/page-tsconfig',
            'expectedToolbarItem' => 'underline',
        ];
    }

    private function requestPageInEditMode(string $url): string
    {
        // The frontend backend user authentication of the core initializes the language service of the backend user,
        // the one of the testing framework does not.
        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->create('en');

        $response = $this->executeFrontendSubRequest(
            (new InternalRequest($url))->withQueryParameters(['editMode' => 1]),
            (new InternalRequestContext())->withBackendUserId(1),
        );

        self::assertSame(200, $response->getStatusCode());
        return (string)$response->getBody();
    }
}
