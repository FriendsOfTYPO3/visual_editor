<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Service;

/**
 * EXT:container: gives the value of tx_container_parent that the children of a container have.
 * The page module of EXT:container uses the same value.
 */
final readonly class ContainerParentResolver
{
    /**
     * @param array<string, mixed> $containerRecord the record of the container, with the overlays of the frontend
     */
    public function resolve(array $containerRecord): int
    {
        // in connected mode, the translated children point to the container in the default language
        $defaultLanguageUid = (int)($containerRecord['l18n_parent'] ?? 0);
        if ($defaultLanguageUid > 0) {
            return $defaultLanguageUid;
        }

        // the workspace overlay keeps the uid of the live record, the children point to it
        return (int)$containerRecord['uid'];
    }
}
