<?php

declare(strict_types=1);

use Rector\Php71\Rector\FuncCall\RemoveExtraParametersRector;
use Rector\TypeDeclaration\Rector\StmtsAwareInterface\SafeDeclareStrictTypesRector;
use PLUS\GrumPHPConfig\RectorSettings;
use Rector\Config\RectorConfig;
use Rector\Php80\Rector\Class_\StringableForToStringRector;
use Ssch\TYPO3Rector\TYPO311\v0\DateTimeAspectInsteadOfGlobalsExecTimeRector;

return static function (RectorConfig $rectorConfig): void {
    $rectorConfig->parallel();
    $rectorConfig->importNames();
    $rectorConfig->importShortClasses();
    $rectorConfig->removeUnusedImports();
    $rectorConfig->cacheDirectory('./var/cache/rector');

    $rectorConfig->paths(
        array_filter(explode("\n", (string)shell_exec("git ls-files | xargs ls -d 2>/dev/null | grep -E '\.(php)$'"))),
    );

    // define sets of rules
    $rectorConfig->sets(
        [
            ...RectorSettings::sets(true),
        ],
    );

    // remove some rules
    // ignore some files
    $rectorConfig->skip(
        [
            ...RectorSettings::skip(),

            StringableForToStringRector::class,
            /**
             * rector should not touch these files
             */
            __DIR__ . '/Tests/Functional/Fixtures/Extensions/blog_example',
            SafeDeclareStrictTypesRector::class => [
                __DIR__ . '/ext_emconf.php',
            ],
            DateTimeAspectInsteadOfGlobalsExecTimeRector::class => [
                // DataHandler reads the time of a save from $GLOBALS['EXEC_TIME'], the test sets it
                __DIR__ . '/Tests/Functional/SysHistory/SysHistoryCombinerTest.php',
            ],
            RemoveExtraParametersRector::class => [
                // ignore this->contentFetcher->getFlatContentRecords and this->contentFetcher->getTranslationData in TYPO3 13 (TODO remove if TYPO3 14 is lowest supported version)
                __DIR__ . '/Classes/Backend/Controller/PageEditController.php',
            ],
        ],
    );
};
