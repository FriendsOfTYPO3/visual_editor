<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\BackwardsCompatibility;

use TYPO3\CMS\Core\Information\Typo3Version;

/**
 * TYPO3 v14.2 renamed the asset option "useNonce" to "csp" and deprecated "useNonce".
 *
 * @internal
 */
final readonly class AssetCspOption
{
    public function __construct(
        private Typo3Version $typo3Version,
    ) {
    }

    /**
     * @return array{csp: true}|array{useNonce: true}
     */
    public function get(): array
    {
        if ($this->typo3Version->getMajorVersion() >= 14) {
            return ['csp' => true];
        }

        return ['useNonce' => true];
    }
}
