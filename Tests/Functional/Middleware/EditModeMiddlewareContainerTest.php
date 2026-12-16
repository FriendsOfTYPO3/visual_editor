<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\Middleware;

use DOMDocument;
use DOMElement;
use DOMXPath;
use Generator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\CMS\VisualEditor\Service\DataHandlerService;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequest;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequestContext;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

/**
 * The tx_container_parent of a column and of the content elements in it must be the value that EXT:container keeps
 * in tx_container_parent of the children. This is also the value that the page module of EXT:container uses.
 */
final class EditModeMiddlewareContainerTest extends FunctionalTestCase
{
    private const RENDERINGS = [
        'f:render.contentArea' => [
            'typoScriptFile' => 'container_parent_render_content_area.typoscript',
            'minimumTypo3Version' => 14,
        ],
        'f:mark.contentArea' => [
            'typoScriptFile' => 'container_parent_mark_content_area.typoscript',
            'minimumTypo3Version' => 13,
        ],
    ];

    protected array $coreExtensionsToLoad = [
        'rte_ckeditor',
        'workspaces',
    ];

    protected array $testExtensionsToLoad = [
        'b13/container',
        __DIR__ . '/../Fixtures/Extensions/backend_user_session',
        __DIR__ . '/../Fixtures/Extensions/container_columns',
        'typo3conf/ext/visual_editor',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__ . '/Fixtures/container_parent.csv');
        $languages = [
            [
                'languageId' => 0,
                'title' => 'English',
                'locale' => 'en_US.UTF-8',
                'base' => '/',
            ],
        ];
        foreach ([1 => 'strict', 2 => 'strict', 3 => 'strict', 4 => 'free'] as $languageId => $fallbackType) {
            $languages[] = [
                'languageId' => $languageId,
                'title' => 'Language ' . $languageId,
                'locale' => 'de_DE.UTF-8',
                'base' => '/l' . $languageId . '/',
                'fallbackType' => $fallbackType,
            ];
        }

        $this->get(SiteWriter::class)->write('test', [
            'rootPageId' => 1,
            'base' => 'https://example.com/',
            'languages' => $languages,
        ]);
    }

    public static function containerDataProvider(): Generator
    {
        $cases = [
            'live workspace, default language' => [
                'uri' => 'https://example.com/',
                'workspaceId' => 0,
                'containerHeader' => 'Container',
                'childHeader' => 'Child',
                'expectedContainerParent' => 1,
            ],
            'workspace version of the container and the child' => [
                'uri' => 'https://example.com/',
                'workspaceId' => 1,
                'containerHeader' => 'Container WS',
                'childHeader' => 'Child WS',
                'expectedContainerParent' => 1,
            ],
            'container and child that are new in the workspace' => [
                'uri' => 'https://example.com/',
                'workspaceId' => 1,
                'containerHeader' => 'New container WS',
                'childHeader' => 'New child WS',
                'expectedContainerParent' => 151,
            ],
            'language 1, connected mode' => [
                'uri' => 'https://example.com/l1/',
                'workspaceId' => 0,
                'containerHeader' => 'Container L1',
                'childHeader' => 'Child L1',
                'expectedContainerParent' => 1,
            ],
            'language 2, connected mode' => [
                'uri' => 'https://example.com/l2/',
                'workspaceId' => 0,
                'containerHeader' => 'Container L2',
                'childHeader' => 'Child L2',
                'expectedContainerParent' => 1,
            ],
            'language 3, free mode' => [
                'uri' => 'https://example.com/l3/',
                'workspaceId' => 0,
                'containerHeader' => 'Free container L3',
                'childHeader' => 'Free child L3',
                'expectedContainerParent' => 31,
            ],
            'language 4, connected mode, site language with fallback type free' => [
                'uri' => 'https://example.com/l4/',
                'workspaceId' => 0,
                'containerHeader' => 'Container L4',
                'childHeader' => 'Child L4',
                'expectedContainerParent' => 1,
            ],
            'workspace version in language 2, connected mode' => [
                'uri' => 'https://example.com/l2/',
                'workspaceId' => 1,
                'containerHeader' => 'Container L2 WS',
                'childHeader' => 'Child L2 WS',
                'expectedContainerParent' => 1,
            ],
            'workspace version in language 3, free mode' => [
                'uri' => 'https://example.com/l3/',
                'workspaceId' => 1,
                'containerHeader' => 'Free container L3 WS',
                'childHeader' => 'Free child L3 WS',
                'expectedContainerParent' => 31,
            ],
            'translation in language 2 of a container that is new in the workspace' => [
                'uri' => 'https://example.com/l2/',
                'workspaceId' => 1,
                'containerHeader' => 'New container L2 WS',
                'childHeader' => 'New child L2 WS',
                'expectedContainerParent' => 151,
            ],
        ];
        foreach (array_keys(self::RENDERINGS) as $rendering) {
            foreach ($cases as $name => $case) {
                yield $rendering . ': ' . $name => ['rendering' => $rendering, ...$case];
            }
        }
    }

    #[Test]
    #[DataProvider('containerDataProvider')]
    public function columnAndChildOfContainerHaveTheContainerParentOfExtContainer(
        string $rendering,
        string $uri,
        int $workspaceId,
        string $containerHeader,
        string $childHeader,
        int $expectedContainerParent,
    ): void {
        $xpath = $this->renderPage($rendering, $uri, $workspaceId);

        $column = $this->getColumn($xpath, $containerHeader);
        self::assertSame((string)$expectedContainerParent, $column->getAttribute('tx_container_parent'), 'tx_container_parent of the column');
        $child = $this->getContentElement($xpath, $childHeader, $column);
        self::assertSame((string)$expectedContainerParent, $child->getAttribute('tx_container_parent'), 'tx_container_parent of the child');
    }

    public static function moveIntoColumnDataProvider(): Generator
    {
        $cases = [
            'live workspace, default language' => [
                'uri' => 'https://example.com/',
                'workspaceId' => 0,
                'containerHeader' => 'Container',
                'elementHeader' => 'Outside',
            ],
            'workspace version of the container' => [
                'uri' => 'https://example.com/',
                'workspaceId' => 1,
                'containerHeader' => 'Container WS',
                'elementHeader' => 'Outside',
            ],
            'container that is new in the workspace' => [
                'uri' => 'https://example.com/',
                'workspaceId' => 1,
                'containerHeader' => 'New container WS',
                'elementHeader' => 'Outside',
            ],
            'language 1, connected mode' => [
                'uri' => 'https://example.com/l1/',
                'workspaceId' => 0,
                'containerHeader' => 'Container L1',
                'elementHeader' => 'Outside L1',
            ],
            'language 3, free mode' => [
                'uri' => 'https://example.com/l3/',
                'workspaceId' => 0,
                'containerHeader' => 'Free container L3',
                'elementHeader' => 'Outside L3',
            ],
            'workspace version in language 2, connected mode' => [
                'uri' => 'https://example.com/l2/',
                'workspaceId' => 1,
                'containerHeader' => 'Container L2 WS',
                'elementHeader' => 'Outside L2',
            ],
            'workspace version in language 3, free mode' => [
                'uri' => 'https://example.com/l3/',
                'workspaceId' => 1,
                'containerHeader' => 'Free container L3 WS',
                'elementHeader' => 'Outside L3',
            ],
            'translation in language 2 of a container that is new in the workspace' => [
                'uri' => 'https://example.com/l2/',
                'workspaceId' => 1,
                'containerHeader' => 'New container L2 WS',
                'elementHeader' => 'Outside L2',
            ],
        ];
        foreach (array_keys(self::RENDERINGS) as $rendering) {
            foreach ($cases as $name => $case) {
                yield $rendering . ': ' . $name => ['rendering' => $rendering, ...$case];
            }
        }
    }

    /**
     * Does the same as a drop at the start of a column: ve-drop-zone sends a move command with the attributes of the column.
     */
    #[Test]
    #[DataProvider('moveIntoColumnDataProvider')]
    public function contentElementThatIsMovedIntoColumnIsShownInColumn(
        string $rendering,
        string $uri,
        int $workspaceId,
        string $containerHeader,
        string $elementHeader,
    ): void {
        $xpath = $this->renderPage($rendering, $uri, $workspaceId);
        $column = $this->getColumn($xpath, $containerHeader);
        $element = $this->getContentElement($xpath, $elementHeader);

        $backendUser = $this->setUpBackendUser(1);
        $backendUser->setWorkspace($workspaceId);

        $errors = $this->get(DataHandlerService::class)->run([], [
            'tt_content' => [
                (int)$element->getAttribute('uid') => [
                    'move' => [
                        'action' => 'paste',
                        'target' => (int)$column->getAttribute('target'),
                        'update' => [
                            'colPos' => (int)$column->getAttribute('colpos'),
                            'tx_container_parent' => (int)$column->getAttribute('tx_container_parent'),
                        ],
                    ],
                ],
            ],
        ]);
        self::assertSame([], $errors);

        $xpath = $this->renderPage($rendering, $uri, $workspaceId);
        $this->getContentElement($xpath, $elementHeader, $this->getColumn($xpath, $containerHeader));
    }

    private function renderPage(string $rendering, string $uri, int $workspaceId): DOMXPath
    {
        $minimumTypo3Version = self::RENDERINGS[$rendering]['minimumTypo3Version'];
        if ((new Typo3Version())->getMajorVersion() < $minimumTypo3Version) {
            self::markTestSkipped($rendering . ' needs TYPO3 ' . $minimumTypo3Version);
        }

        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->create('en');
        $this->setUpFrontendRootPage(1, [
            'EXT:visual_editor/Tests/Functional/Middleware/Fixtures/container_parent.typoscript',
            'EXT:visual_editor/Tests/Functional/Middleware/Fixtures/' . self::RENDERINGS[$rendering]['typoScriptFile'],
        ]);
        $request = (new InternalRequest($uri))->withQueryParameters(['editMode' => 1]);
        $context = (new InternalRequestContext())->withBackendUserId(1)->withWorkspaceId($workspaceId);
        $content = (string)$this->executeFrontendSubRequest($request, $context)->getBody();

        $document = new DOMDocument();
        $useInternalErrors = libxml_use_internal_errors(true);
        $document->loadHTML($content);
        libxml_clear_errors();
        libxml_use_internal_errors($useInternalErrors);
        return new DOMXPath($document);
    }

    private function getColumn(DOMXPath $xpath, string $containerHeader): DOMElement
    {
        $container = $this->getSingleElement($xpath, '//ve-content-element[h2 = "' . $containerHeader . '"]', null, 'container ' . $containerHeader);
        return $this->getSingleElement($xpath, 've-content-area[@colpos = "200"]', $container, 'column of container ' . $containerHeader);
    }

    private function getContentElement(DOMXPath $xpath, string $header, ?DOMElement $column = null): DOMElement
    {
        $expression = $column === null ? '//ve-content-element[p = "' . $header . '"]' : 've-content-element[p = "' . $header . '"]';
        return $this->getSingleElement($xpath, $expression, $column, 'content element ' . $header);
    }

    private function getSingleElement(DOMXPath $xpath, string $expression, ?DOMElement $contextNode, string $description): DOMElement
    {
        $nodes = $xpath->query($expression, $contextNode);
        self::assertNotFalse($nodes);
        self::assertCount(1, $nodes, 'expected exactly one ' . $description . ' in ' . $xpath->document->saveHTML());
        $node = $nodes->item(0);
        self::assertInstanceOf(DOMElement::class, $node);
        return $node;
    }
}
