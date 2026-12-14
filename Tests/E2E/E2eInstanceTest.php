<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\E2E;

use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\Core\Environment;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

use function dirname;
use function file_put_contents;
use function json_encode;
use function var_export;

use const JSON_THROW_ON_ERROR;

/**
 * Prepares the TYPO3 instance for the end-to-end tests in Tests/E2E/*.test.js.
 * Build/Scripts/runTests.sh -s e2e serves the instance with the PHP web server after this test.
 */
final class E2eInstanceTest extends FunctionalTestCase
{
    /**
     * Root page and TypoScript of each site in Fixtures/sites.
     * The sites have the same host and different paths, thus the backend shows all of them in its iframe.
     */
    private const SITES = [
        'default' => ['rootPageId' => 1, 'typoScript' => 'nonce.typoscript'],
        'nonce' => ['rootPageId' => 2, 'typoScript' => 'nonce.typoscript'],
        'hash' => ['rootPageId' => 3, 'typoScript' => 'hash.typoscript'],
        'languages' => ['rootPageId' => 4, 'typoScript' => 'nonce.typoscript'],
    ];

    protected array $coreExtensionsToLoad = [
        'rte_ckeditor',
    ];

    protected array $testExtensionsToLoad = [
        'typo3conf/ext/visual_editor',
    ];

    /**
     * A linked folder stays after the test, other site configurations are removed in tearDown().
     */
    protected array $pathsToLinkInTestInstance = [
        'typo3conf/ext/visual_editor/Tests/E2E/Fixtures/sites' => 'typo3conf/sites',
    ];

    protected array $configurationToUseInTestInstance = [
        'SYS' => [
            'features' => [
                'security.frontend.enforceContentSecurityPolicy' => true,
            ],
        ],
    ];

    #[Test]
    public function instanceIsPrepared(): void
    {
        // The registry entry of the session token is in the fixture, because each backend login writes it.
        // The test files log in at the same time. Without the entry, two logins can try to insert it, and one fails.
        $this->importCSVDataSet(__DIR__ . '/Fixtures/database.csv');
        foreach (self::SITES as $site) {
            $this->setUpFrontendRootPage($site['rootPageId'], [
                'EXT:visual_editor/Tests/E2E/Fixtures/page.typoscript',
                'EXT:visual_editor/Tests/E2E/Fixtures/' . $site['typoScript'],
            ]);
        }

        $this->removeExtensionForInternalRequests();

        $information = [
            'instancePath' => Environment::getPublicPath(),
            'typo3MajorVersion' => (new Typo3Version())->getMajorVersion(),
        ];
        // Build/Scripts/runTests.sh reads the file in public/typo3temp/var/tests/, the parent folder of the instance
        $informationFile = dirname(Environment::getPublicPath()) . '/e2e-instance.json';
        self::assertNotFalse(file_put_contents($informationFile, json_encode($information, JSON_THROW_ON_ERROR)));
    }

    /**
     * The middlewares of ext:json_response need the context of an internal request of the testing framework,
     * thus they break the requests of the browser.
     */
    private function removeExtensionForInternalRequests(): void
    {
        $packageStatesFile = Environment::getConfigPath() . '/PackageStates.php';
        $packageStates = require $packageStatesFile;
        unset($packageStates['packages']['json_response']);
        self::assertNotFalse(file_put_contents($packageStatesFile, '<?php' . "\n" . 'return ' . var_export($packageStates, true) . ';' . "\n"));
        GeneralUtility::rmdir(Environment::getVarPath() . '/cache', true);
    }
}
