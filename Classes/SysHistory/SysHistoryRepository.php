<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\SysHistory;

use Closure;
use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Database\Query\QueryBuilder;
use TYPO3\CMS\Core\SysLog\Action\Database as DatabaseAction;
use TYPO3\CMS\Core\SysLog\Type;

use function array_key_exists;
use function is_array;
use function json_decode;
use function json_encode;

final readonly class SysHistoryRepository
{
    public function __construct(
        private ConnectionPool $connectionPool,
    ) {
    }

    /**
     * sys_history and sys_log can use different database connections. Then the transaction of sys_log ends first.
     * If the transaction of sys_history fails after that, the log entries link to the oldest entry of the chain,
     * which then still exists.
     *
     * @param Closure(): void $callback
     */
    public function transactional(Closure $callback): void
    {
        $logConnection = $this->connectionPool->getConnectionForTable('sys_log');
        $this->connectionPool->getConnectionForTable('sys_history')->transactional(
            static fn() => $logConnection->transactional($callback)
        );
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
     * The backend log links each update of a record to its sys_history entry with the key "history" in log_data.
     *
     * @param array<string, list<int>> $records uids per table
     * @param array<int, int> $newHistoryUids the new sys_history uid for each removed uid, 0 if there is no entry
     */
    public function relinkLogEntries(array $records, int $userId, int $workspace, int $since, array $newHistoryUids): void
    {
        if ($newHistoryUids === []) {
            return;
        }

        $queryBuilder = $this->connectionPool->getQueryBuilderForTable('sys_log');
        $rows = $queryBuilder
            ->select('uid', 'log_data')
            ->from('sys_log')
            ->where(
                $this->matchRecords($queryBuilder, $records),
                $queryBuilder->expr()->eq('type', $queryBuilder->createNamedParameter(Type::DB, Connection::PARAM_INT)),
                $queryBuilder->expr()->eq('action', $queryBuilder->createNamedParameter(DatabaseAction::UPDATE, Connection::PARAM_INT)),
                $queryBuilder->expr()->eq('userid', $queryBuilder->createNamedParameter($userId, Connection::PARAM_INT)),
                $queryBuilder->expr()->eq('workspace', $queryBuilder->createNamedParameter($workspace, Connection::PARAM_INT)),
                $queryBuilder->expr()->gte('tstamp', $queryBuilder->createNamedParameter($since, Connection::PARAM_INT)),
            )
            ->executeQuery()
            ->fetchAllAssociative();

        $connection = $this->connectionPool->getConnectionForTable('sys_log');
        foreach ($rows as $row) {
            $logData = json_decode((string)$row['log_data'], true);
            if (!is_array($logData)) {
                continue;
            }

            $historyUid = (int)($logData['history'] ?? 0);
            if (!array_key_exists($historyUid, $newHistoryUids)) {
                continue;
            }

            $logData['history'] = $newHistoryUids[$historyUid];
            $connection->update('sys_log', ['log_data' => json_encode($logData, JSON_THROW_ON_ERROR)], ['uid' => (int)$row['uid']]);
        }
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
