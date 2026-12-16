<?php

declare(strict_types=1);

use B13\Container\Tca\ContainerConfiguration;
use B13\Container\Tca\Registry;
use TYPO3\CMS\Core\Utility\GeneralUtility;

defined('TYPO3') || die();

GeneralUtility::makeInstance(Registry::class)->configureContainer(
    new ContainerConfiguration(
        'container-2cols',
        'Two columns',
        'A container with two columns',
        [
            [
                ['name' => 'Left', 'colPos' => 200],
                ['name' => 'Right', 'colPos' => 201],
            ],
        ],
    ),
);
