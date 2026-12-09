<?php

declare(strict_types=1);

defined('TYPO3') || die();

$GLOBALS['TCA']['tt_content']['columns']['bodytext']['config']['enableRichtext'] = true;
$GLOBALS['TCA']['tt_content']['columns']['bodytext']['config']['richtextConfiguration'] = 've_main_schema';

$GLOBALS['TCA']['tt_content']['types']['0'] = [
    'showitem' => 'CType,header,bodytext,hidden',
    'columnsOverrides' => [
        'header' => ['label' => 'Header of the default type'],
        'bodytext' => ['config' => ['richtextConfiguration' => 've_default_type']],
    ],
];
