<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Unit\BackwardsCompatibility;

use Generator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use TYPO3\CMS\VisualEditor\BackwardsCompatibility\AssetCspOption;

final class AssetCspOptionTest extends TestCase
{
    /**
     * @param array<string, bool> $expected
     */
    #[Test]
    #[DataProvider('majorVersionDataProvider')]
    public function returnsTheOptionKeyOfTheTypo3Version(int $majorVersion, array $expected): void
    {
        self::assertSame($expected, AssetCspOption::forMajorVersion($majorVersion));
    }

    public static function majorVersionDataProvider(): Generator
    {
        yield 'TYPO3 v13 only knows useNonce' => [
            'majorVersion' => 13,
            'expected' => ['useNonce' => true],
        ];
        yield 'TYPO3 v14 deprecates useNonce in favor of csp' => [
            'majorVersion' => 14,
            'expected' => ['csp' => true],
        ];
    }
}
