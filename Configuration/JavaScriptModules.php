<?php

declare(strict_types=1);

defined('TYPO3') || die('TYPO3 not defined.');

$importMap = [];
// Use forward slashes only, on Windows the iterator returns backslashes for files in subfolders
$javaScriptPath = str_replace('\\', '/', __DIR__ . '/../Resources/Public/JavaScript/');
$iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($javaScriptPath));
$allFiles = array_filter(iterator_to_array($iterator), fn($file) => $file->isFile());
foreach ($allFiles as $file) {
    assert($file instanceof SplFileInfo);
    $importPath = str_replace($javaScriptPath, '', str_replace('\\', '/', $file->getPathname()));
    $importPath = str_replace('.js', '', $importPath);
    $importMap['@typo3/visual-editor/' . $importPath] = 'EXT:visual_editor/Resources/Public/JavaScript/' . $importPath . '.js';
}

return [
    // required import configurations of other extensions,
    // in case a module imports from another package
    'dependencies' => ['backend', 'rte_ckeditor'],
    'imports' => [
        ...$importMap,
        // recursive definition, all *.js files in this folder are import-mapped
        // trailing slash is required per importmap-specification
        '@typo3/visual-editor/' => 'EXT:visual_editor/Resources/Public/JavaScript/',
        # add this, as it is missing from rte_ckeditor imports (can be removed with TYPO3 14)
        # missing patcheset:
        '@ckeditor/ckeditor5-editor-inline' => 'EXT:visual_editor/Resources/Public/Contrib/ckeditor5-editor-inline.js',
        # https://review.typo3.org/c/Packages/TYPO3.CMS/+/91561:
        '@typo3/rte-ckeditor/init-ckeditor-instance.js' => 'EXT:visual_editor/Resources/Public/Contrib/init-ckeditor-instance.js',
    ],
];
