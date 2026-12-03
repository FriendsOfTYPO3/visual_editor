<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Unit\Configuration;

use Generator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use TYPO3\CMS\VisualEditor\Configuration\JavaScriptImportMap;

final class JavaScriptImportMapTest extends TestCase
{
    #[Test]
    #[DataProvider('importPathDataProvider')]
    public function getImportPathReturnsPathRelativeToDirectoryWithoutExtension(string $directory, string $pathname, string $expected): void
    {
        self::assertSame($expected, JavaScriptImportMap::getImportPath($directory, $pathname));
    }

    /**
     * @return Generator<string, array{directory: string, pathname: string, expected: string}>
     */
    public static function importPathDataProvider(): Generator
    {
        yield 'unix file in subfolder' => [
            'directory' => '/var/www/visual_editor/Configuration/../Resources/Public/JavaScript/',
            'pathname' => '/var/www/visual_editor/Configuration/../Resources/Public/JavaScript/Backend/aggregate-editor-states.js',
            'expected' => 'Backend/aggregate-editor-states',
        ];
        yield 'windows file in subfolder with backslashes from the iterator' => [
            'directory' => 'C:\\xampp\\htdocs\\visual_editor\\Configuration/../Resources/Public/JavaScript/',
            'pathname' => 'C:\\xampp\\htdocs\\visual_editor\\Configuration/../Resources/Public/JavaScript\\Backend\\aggregate-editor-states.js',
            'expected' => 'Backend/aggregate-editor-states',
        ];
        yield 'windows file in nested subfolder' => [
            'directory' => 'C:\\xampp\\htdocs\\visual_editor\\Configuration/../Resources/Public/JavaScript/',
            'pathname' => 'C:\\xampp\\htdocs\\visual_editor\\Configuration/../Resources/Public/JavaScript\\Frontend\\components\\ve-editable-text.js',
            'expected' => 'Frontend/components/ve-editable-text',
        ];
        yield 'windows file in top folder' => [
            'directory' => 'C:\\xampp\\htdocs\\visual_editor\\Configuration/../Resources/Public/JavaScript/',
            'pathname' => 'C:\\xampp\\htdocs\\visual_editor\\Configuration/../Resources/Public/JavaScript\\main.js',
            'expected' => 'main',
        ];
        yield 'directory without trailing slash' => [
            'directory' => '/var/www/visual_editor/Resources/Public/JavaScript',
            'pathname' => '/var/www/visual_editor/Resources/Public/JavaScript/Shared/helper.js',
            'expected' => 'Shared/helper',
        ];
    }

    #[Test]
    public function fromDirectoryMapsEveryFileInSubfolders(): void
    {
        $importMap = JavaScriptImportMap::fromDirectory(__DIR__ . '/Fixtures/JavaScript/');
        ksort($importMap);

        self::assertSame(
            [
                '@typo3/visual-editor/Backend/Nested/deep-module' => 'EXT:visual_editor/Resources/Public/JavaScript/Backend/Nested/deep-module.js',
                '@typo3/visual-editor/Backend/aggregate-editor-states' => 'EXT:visual_editor/Resources/Public/JavaScript/Backend/aggregate-editor-states.js',
                '@typo3/visual-editor/Frontend/spotlight-overlay' => 'EXT:visual_editor/Resources/Public/JavaScript/Frontend/spotlight-overlay.js',
            ],
            $importMap
        );
    }
}
