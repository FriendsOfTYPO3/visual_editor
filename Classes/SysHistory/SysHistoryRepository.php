<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\SysHistory;

use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Database\Query\QueryBuilder;

use function json_encode;

final readonly class SysHistoryRepository
{
    public function __construct(
        private ConnectionPool $connectionPool,
    ) {
    }

    /**
     * @param array<string, list<int>> $records uids per table
     * @return list<array<string, mixed>> the entries ordered from old to new
     */
    public function findEntries(array $records, int $workspace, int $since): array
    {
        $queryBuilder = $this->connectionPool->getQueryBuilderForTable('sys_history');
        return $queryBuilder
            ->select('uid', 'tstamp', 'actiontype', 'usertype', 'userid', 'originaluserid', 'tablename', 'recuid', 'correlation_id', 'history_data')
            ->from('sys_history')
            ->where(
                $this->matchRecords($queryBuilder, $records),
                $queryBuilder->expr()->eq('workspace', $queryBuilder->createNamedParameter($workspace, Connection::PARAM_INT)),
                $queryBuilder->expr()->gte('tstamp', $queryBuilder->createNamedParameter($since, Connection::PARAM_INT)),
            )
            ->orderBy('uid', 'ASC')
            ->executeQuery()
            ->fetchAllAssociative();
    }

    /**
     * @param array<string, mixed> $historyData
     */
    public function updateHistoryData(int $uid, array $historyData): void
    {
        $this->connectionPool->getConnectionForTable('sys_history')->update(
            'sys_history',
            ['history_data' => json_encode($historyData, JSON_THROW_ON_ERROR)],
            ['uid' => $uid],
        );
    }

    /**
     * @param list<int> $uids
     */
    public function deleteEntries(array $uids): void
    {
        $queryBuilder = $this->connectionPool->getQueryBuilderForTable('sys_history');
        $queryBuilder
            ->delete('sys_history')
            ->where($queryBuilder->expr()->in('uid', $queryBuilder->createNamedParameter($uids, Connection::PARAM_INT_ARRAY)))
            ->executeStatement();
    }

    /**
     * @param array<string, list<int>> $records uids per table
     */
    private function matchRecords(QueryBuilder $queryBuilder, array $records): string
    {
        $constraints = [];
        foreach ($records as $table => $uids) {
            $constraints[] = $queryBuilder->expr()->and(
                $queryBuilder->expr()->eq('tablename', $queryBuilder->createNamedParameter($table)),
                $queryBuilder->expr()->in('recuid', $queryBuilder->createNamedParameter($uids, Connection::PARAM_INT_ARRAY)),
            );
        }

        return (string)$queryBuilder->expr()->or(...$constraints);
    }
}
