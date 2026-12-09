<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\EventListener;

use Generator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequest;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequestContext;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

final class PolicyMutatedEventListenerWithoutPolicyTest extends FunctionalTestCase
{
    protected array $coreExtensionsToLoad = [
        'rte_ckeditor',
    ];

    protected array $testExtensionsToLoad = [
        __DIR__ . '/../Fixtures/Extensions/backend_user_session',
        'typo3conf/ext/visual_editor',
    ];

    protected array $configurationToUseInTestInstance = [
        'SYS' => [
            'features' => [
                'security.frontend.enforceContentSecurityPolicy' => false,
                'security.frontend.reportContentSecurityPolicy' => false,
            ],
        ],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__ . '/../Service/Fixtures/edit_mode_assets.csv');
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
        $this->setUpFrontendRootPage(1, ['EXT:visual_editor/Tests/Functional/Service/Fixtures/edit_mode_assets.typoscript']);
    }

    public static function editModeDataProvider(): Generator
    {
        yield 'outside edit mode' => ['queryParameters' => []];
        yield 'in edit mode' => ['queryParameters' => ['editMode' => 1]];
    }

    /**
     * @param array<string, int> $queryParameters
     */
    #[Test]
    #[DataProvider('editModeDataProvider')]
    public function siteWithoutPolicyGetsNoPolicy(array $queryParameters): void
    {
        // The frontend backend user authentication of the core initializes the language service of the backend user,
        // the one of the testing framework does not.
        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->create('en');

        $response = $this->executeFrontendSubRequest(
            (new InternalRequest('https://example.com/'))->withQueryParameters($queryParameters),
            (new InternalRequestContext())->withBackendUserId(1),
        );

        self::assertSame(200, $response->getStatusCode());
        self::assertFalse($response->hasHeader('Content-Security-Policy'));
        self::assertFalse($response->hasHeader('Content-Security-Policy-Report-Only'));
    }
}
