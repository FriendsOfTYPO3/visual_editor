<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\EventListener;

use Generator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\CMS\Core\Core\Environment;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Scope;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequest;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequestContext;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

use function copy;
use function file_exists;
use function in_array;
use function preg_match;
use function preg_quote;
use function preg_replace;
use function preg_replace_callback;
use function unlink;

final class PolicyMutatedEventListenerTest extends FunctionalTestCase
{
    private const SCRIPT_HASH = "'sha256-VwUvEVQZWEjMXlMEqNdsYaQvIAnnVcCWywPS/PQf590='";

    private const STYLE_HASH = "'sha256-V9peKTbL3Rd+jUzJ75RWOP690xJYPvrLxXLPCQZCDA0='";

    private const STYLE_ATTRIBUTE_HASH = "'sha256-Zx3RGgTDcwEbaQlx/VSIsRocwluop7Ktk53YyFztgN0='";

    private const FIXTURE_HASHES = [self::SCRIPT_HASH, self::STYLE_HASH, self::STYLE_ATTRIBUTE_HASH];

    private const DEFAULT_REPORT_URI = 'report-uri https://example.com/@http-reporting?csp=report&requestTime={time}&requestHash={hash}';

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
        // The scopes keep the site object of the previous test, with the csp.yaml of that test.
        Scope::reset();
        $this->importCSVDataSet(__DIR__ . '/../Service/Fixtures/edit_mode_assets.csv');
    }

    /**
     * In edit mode, the policy only gets what the editor needs:
     * a nonce for scripts, 'unsafe-inline' for styles, and 'self' or data: for images, fonts and fetch requests.
     * The hashes of the import map and of the assets come from TYPO3 itself.
     */
    public static function policyDataProvider(): Generator
    {
        yield 'default policy of the core' => [
            'cspFixture' => null,
            'expectedWithoutEditMode' => "default-src 'self'; "
                . "script-src 'self' 'report-sample'; "
                . "style-src-attr 'unsafe-inline' 'report-sample'; "
                . "img-src 'self' data: *.ytimg.com *.vimeocdn.com; "
                . "base-uri 'self'; "
                . "frame-src 'self' *.youtube-nocookie.com *.youtube.com *.vimeo.com; "
                . self::DEFAULT_REPORT_URI,
            'expectedInEditMode' => "default-src 'self'; "
                . "script-src 'self' 'nonce-{nonce}' 'report-sample'; "
                . "style-src-attr 'unsafe-inline' 'report-sample'; "
                . "img-src 'self' data: *.ytimg.com *.vimeocdn.com; "
                . "base-uri 'self'; "
                . "frame-src 'self' *.youtube-nocookie.com *.youtube.com *.vimeo.com; "
                . "script-src-elem 'self' 'nonce-{nonce}' 'sha256-{collected}' 'report-sample'; "
                . "style-src 'self' 'unsafe-inline' 'report-sample'; "
                . self::DEFAULT_REPORT_URI,
        ];
        yield 'strict policy with nonce, hash, strict-dynamic and reporting URL' => [
            'cspFixture' => 'csp_strict.yaml',
            'expectedWithoutEditMode' => "default-src 'self'; "
                . "script-src 'self' 'strict-dynamic' " . self::SCRIPT_HASH . " 'report-sample'; "
                . "style-src 'self' 'report-sample'; "
                . "img-src 'self' https://images.example.com; "
                . "object-src 'none'; "
                . "base-uri 'self'; "
                . "frame-ancestors 'self'; "
                . 'upgrade-insecure-requests; '
                . 'report-uri https://csp-report.example.com/report',
            'expectedInEditMode' => "default-src 'self'; "
                . "script-src 'self' 'nonce-{nonce}' 'strict-dynamic' " . self::SCRIPT_HASH . " 'report-sample'; "
                . "style-src 'self' 'unsafe-inline' 'report-sample'; "
                . "img-src 'self' https://images.example.com data:; "
                . "object-src 'none'; "
                . "base-uri 'self'; "
                . "frame-ancestors 'self'; "
                . 'upgrade-insecure-requests; '
                . "script-src-elem 'self' 'nonce-{nonce}' 'strict-dynamic' " . self::SCRIPT_HASH . " 'sha256-{collected}' 'report-sample'; "
                . 'report-uri https://csp-report.example.com/report',
        ];
        yield 'restrictive policy with default-src none and Trusted Types' => [
            'cspFixture' => 'csp_restrictive.yaml',
            'expectedWithoutEditMode' => "default-src 'none'; "
                . "script-src 'self' " . self::SCRIPT_HASH . " 'report-sample'; "
                . "style-src 'self' " . self::STYLE_HASH . " 'report-sample'; "
                . "style-src-elem 'self' 'report-sample'; "
                . "style-src-attr 'unsafe-hashes' " . self::STYLE_ATTRIBUTE_HASH . " 'report-sample'; "
                . "frame-ancestors 'none'; "
                . "trusted-types 'none'; "
                . "require-trusted-types-for 'script'; "
                . self::DEFAULT_REPORT_URI,
            'expectedInEditMode' => "default-src 'none'; "
                . "script-src 'self' 'nonce-{nonce}' " . self::SCRIPT_HASH . " 'report-sample'; "
                . "style-src 'self' 'unsafe-inline' 'report-sample'; "
                . "style-src-attr 'unsafe-hashes' 'unsafe-inline' 'report-sample'; "
                . "frame-ancestors 'self'; "
                . 'trusted-types lit-html ckeditor5; '
                . "script-src-elem 'self' 'nonce-{nonce}' " . self::SCRIPT_HASH . " 'sha256-{collected}' 'report-sample'; "
                . "img-src 'self' data:; "
                . "font-src 'self'; "
                . "connect-src 'self'; "
                . self::DEFAULT_REPORT_URI,
        ];
        // TYPO3 v14 collects the hashes of the assets, if the site uses hashes.
        $collectedAssetHash = (new Typo3Version())->getMajorVersion() >= 14 ? " 'sha256-{collected}'" : '';
        yield 'policy with hashes instead of nonces' => [
            'cspFixture' => 'csp_hash.yaml',
            'expectedWithoutEditMode' => "default-src 'none'; "
                . "script-src 'self' " . self::SCRIPT_HASH . " 'report-sample'; "
                . "style-src 'self' " . self::STYLE_HASH . " 'report-sample'; "
                . "require-trusted-types-for 'script'; "
                . self::DEFAULT_REPORT_URI,
            'expectedInEditMode' => "default-src 'none'; "
                . "script-src 'self' " . self::SCRIPT_HASH . " 'nonce-{nonce}' 'report-sample'; "
                . "style-src 'self' 'unsafe-inline' 'report-sample'; "
                . "script-src-elem 'self' " . self::SCRIPT_HASH . " 'sha256-{collected}' 'nonce-{nonce}'" . $collectedAssetHash . " 'report-sample'; "
                . "img-src 'self' data:; "
                . "font-src 'self'; "
                . "connect-src 'self'; "
                . self::DEFAULT_REPORT_URI,
        ];
    }

    #[Test]
    #[DataProvider('policyDataProvider')]
    public function policyIsNotChangedOutsideEditMode(?string $cspFixture, string $expectedWithoutEditMode, string $expectedInEditMode): void
    {
        $this->setUpSite($cspFixture);

        $response = $this->executeRequest(false);

        self::assertSame($expectedWithoutEditMode, $this->normalizedPolicy($response));
    }

    #[Test]
    #[DataProvider('policyDataProvider')]
    public function policyGetsOnlyWhatTheEditorNeedsInEditMode(?string $cspFixture, string $expectedWithoutEditMode, string $expectedInEditMode): void
    {
        $this->setUpSite($cspFixture);

        $response = $this->executeRequest(true);

        self::assertSame($expectedInEditMode, $this->normalizedPolicy($response));
    }

    public static function cspFixtureDataProvider(): Generator
    {
        foreach (self::policyDataProvider() as $name => $data) {
            yield $name => ['cspFixture' => $data['cspFixture']];
        }
    }

    #[Test]
    #[DataProvider('cspFixtureDataProvider')]
    public function inlineScriptOfTheEditorGetsTheNonceOfThePolicyInEditMode(?string $cspFixture): void
    {
        $this->setUpSite($cspFixture);

        $response = $this->executeRequest(true);

        $policy = $response->getHeaderLine('Content-Security-Policy');
        if (preg_match("/script-src [^;]*'nonce-([^']+)'/", $policy, $matches) !== 1) {
            self::fail('The script-src directive has no nonce: ' . $policy);
        }

        self::assertMatchesRegularExpression(
            '/<script[^>]* nonce="' . preg_quote($matches[1], '/') . '"[^>]*>\\s*window\\.TYPO3 = /',
            (string)$response->getBody(),
        );
    }

    private function setUpSite(?string $cspFixture): void
    {
        $siteFolder = Environment::getConfigPath() . '/sites/test';
        GeneralUtility::mkdir_deep($siteFolder);
        if (file_exists($siteFolder . '/csp.yaml')) {
            unlink($siteFolder . '/csp.yaml');
        }

        if ($cspFixture !== null) {
            copy(__DIR__ . '/Fixtures/' . $cspFixture, $siteFolder . '/csp.yaml');
        }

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

    private function executeRequest(bool $editMode): ResponseInterface
    {
        // The frontend backend user authentication of the core initializes the language service of the backend user,
        // the one of the testing framework does not.
        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->create('en');
        $request = new InternalRequest('https://example.com/');
        if ($editMode) {
            $request = $request->withQueryParameters(['editMode' => 1]);
        }

        $response = $this->executeFrontendSubRequest($request, (new InternalRequestContext())->withBackendUserId(1));
        self::assertSame(200, $response->getStatusCode());
        return $response;
    }

    private function normalizedPolicy(ResponseInterface $response): string
    {
        $policy = $response->getHeaderLine('Content-Security-Policy');
        $policy = (string)preg_replace("/'nonce-[^']+'/", "'nonce-{nonce}'", $policy);
        $policy = (string)preg_replace_callback(
            "/'sha256-[^']+'/",
            static fn(array $matches): string => in_array($matches[0], self::FIXTURE_HASHES, true) ? $matches[0] : "'sha256-{collected}'",
            $policy,
        );
        return (string)preg_replace('/requestTime=\\d+&requestHash=[0-9a-f]+/', 'requestTime={time}&requestHash={hash}', $policy);
    }
}
