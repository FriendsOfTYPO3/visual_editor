<?php

/** @var string $_EXTKEY */
$EM_CONF[$_EXTKEY] = [
    'title' => 'TYPO3 CMS Visual Editor',
    'description' => 'TYPO3 CMS Visual Editor lets backend users edit text and content elements directly in the page, in TYPO3 v13.4 and v14.3.',
    'category' => 'be',
    'author' => 'Matthias Vogel',
    'author_email' => 'm.vogel@andersundsehr.com',
    'state' => 'stable',
    'version' => 'dev-',
    'constraints' => [
        'depends' => [
            'php' => '8.2.0-8.6.99',
            'typo3' => '13.4.22-14.99.99',
        ],
        'conflicts' => [],
        'suggests' => [],
    ],
    'autoload' => [
        'psr-4' => [
            'TYPO3\\CMS\\VisualEditor\\' => 'Classes',
        ],
    ],
];
