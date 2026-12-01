<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\BackwardsCompatibility;

/**
 * TYPO3 v14.2 renamed the asset option "useNonce" to "csp" and deprecated "useNonce".
 *
 * @internal
 */
final class AssetCspOption
{
    /**
     * @return array{csp: true}|array{useNonce: true}
     */
    public static function forMajorVersion(int $majorVersion): array
    {
        if ($majorVersion >= 14) {
            return ['csp' => true];
        }

        return ['useNonce' => true];
    }
}
