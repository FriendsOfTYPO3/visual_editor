<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\ViewHelpers\Render;

use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequest;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequestContext;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

final class RichTextPresetTest extends FunctionalTestCase
{
    protected array $coreExtensionsToLoad = [
        'rte_ckeditor',
    ];

    protected array $testExtensionsToLoad = [
        __DIR__ . '/../../Fixtures/Extensions/backend_user_session',
        'typo3conf/ext/visual_editor',
    ];

    protected array $configurationToUseInTestInstance = [
        'RTE' => [
            'Presets' => [
                'without_external_plugins' => 'EXT:visual_editor/Tests/Functional/ViewHelpers/Render/Fixtures/RteWithoutExternalPlugins.yaml',
            ],
        ],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__ . '/Fixtures/rich_text_preset.csv');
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
        $this->setUpFrontendRootPage(1, ['EXT:visual_editor/Tests/Functional/ViewHelpers/Render/Fixtures/rich_text_preset.typoscript']);
    }

    #[Test]
    public function richTextIsEditableWithPresetWithoutExternalPlugins(): void
    {
        $request = (new InternalRequest('https://example.com/'))->withQueryParameters(['editMode' => 1]);
        $context = (new InternalRequestContext())->withBackendUserId(1);
        // The frontend backend user authentication of the core initializes the language service of the backend user,
        // the one of the testing framework does not.
        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->create('en');

        $response = $this->executeFrontendSubRequest($request, $context);

        self::assertSame(200, $response->getStatusCode());
        $content = (string)$response->getBody();
        self::assertStringContainsString('<ve-editable-rich-text', $content);
        self::assertStringContainsString('Rich text', $content);
    }
}
