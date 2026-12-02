<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Configuration;

use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use SplFileInfo;

final class JavaScriptImportMap
{
    /**
     * @return array<string, string>
     */
    public static function fromDirectory(string $directory): array
    {
        $importMap = [];
        $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($directory));
        foreach ($iterator as $file) {
            assert($file instanceof SplFileInfo);
            if (!$file->isFile()) {
                continue;
            }

            $importPath = self::getImportPath($directory, $file->getPathname());
            $importMap['@typo3/visual-editor/' . $importPath] = 'EXT:visual_editor/Resources/Public/JavaScript/' . $importPath . '.js';
        }

        return $importMap;
    }

    /**
     * On Windows the iterator returns backslashes for files in subfolders,
     * so both paths are compared with forward slashes only.
     */
    public static function getImportPath(string $directory, string $pathname): string
    {
        $directory = rtrim(self::normalizeSeparators($directory), '/') . '/';
        $importPath = str_replace($directory, '', self::normalizeSeparators($pathname));
        return str_replace('.js', '', $importPath);
    }

    private static function normalizeSeparators(string $path): string
    {
        return str_replace('\\', '/', $path);
    }
}
