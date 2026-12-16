<?php

declare(strict_types=1);

/** @var string $_EXTKEY */
$EM_CONF[$_EXTKEY] = [
    'title' => 'Container columns',
    'description' => 'Registers a container with two columns for EXT:container',
    'category' => 'example',
    'state' => 'stable',
    'version' => '1.0.0',
    'constraints' => [
        'depends' => [
            'typo3' => '13.4.0-14.99.99',
            'container' => '',
        ],
        'conflicts' => [],
        'suggests' => [],
    ],
];
