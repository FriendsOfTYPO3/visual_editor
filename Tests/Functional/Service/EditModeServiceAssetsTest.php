<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\Service;

use PHPUnit\Framework\Attributes\Test;
use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequest;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequestContext;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

use function array_filter;
use function array_values;
use function preg_match;
use function preg_quote;
use function restore_error_handler;
use function set_error_handler;
use function str_contains;

use const E_USER_DEPRECATED;

final class EditModeServiceAssetsTest extends FunctionalTestCase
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
                'security.frontend.enforceContentSecurityPolicy' => true,
            ],
        ],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__ . '/Fixtures/edit_mode_assets.csv');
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

    #[Test]
    public function inlineJavaScriptOfEditModeIsAddedWithoutDeprecatedAssetOption(): void
    {
        $deprecations = [];
        set_error_handler(
            static function (int $errorNumber, string $message) use (&$deprecations): bool {
                $deprecations[] = $message;
                return true;
            },
            E_USER_DEPRECATED,
        );
        try {
            $response = $this->executeEditModeRequest();
        } finally {
            restore_error_handler();
        }

        self::assertSame(200, $response->getStatusCode());
        self::assertStringContainsString('window.veInfo = ', (string)$response->getBody());
        self::assertSame(
            [],
            array_values(array_filter($deprecations, static fn(string $message): bool => str_contains($message, '"useNonce"'))),
        );
    }

    #[Test]
    public function inlineJavaScriptOfEditModeGetsTheNonceOfTheContentSecurityPolicy(): void
    {
        $response = $this->executeEditModeRequest();

        self::assertSame(200, $response->getStatusCode());
        $policy = $response->getHeaderLine('Content-Security-Policy');
        if (preg_match("/'nonce-([^']+)'/", $policy, $matches) !== 1) {
            self::fail('The policy has no nonce: ' . $policy);
        }

        self::assertMatchesRegularExpression(
            '/<script[^>]* nonce="' . preg_quote($matches[1], '/') . '"[^>]*>\\s*window\\.TYPO3 = /',
            (string)$response->getBody(),
        );
    }

    private function executeEditModeRequest(): ResponseInterface
    {
        // The frontend backend user authentication of the core initializes the language service of the backend user,
        // the one of the testing framework does not.
        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->create('en');
        return $this->executeFrontendSubRequest(
            (new InternalRequest('https://example.com/'))->withQueryParameters(['editMode' => 1]),
            (new InternalRequestContext())->withBackendUserId(1),
        );
    }
}
