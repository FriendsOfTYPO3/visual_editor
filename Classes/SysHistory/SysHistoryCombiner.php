<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\SysHistory;

use InvalidArgumentException;
use TYPO3\CMS\Backend\Utility\BackendUtility;
use TYPO3\CMS\Core\Context\Context;
use TYPO3\CMS\Core\DataHandling\Model\CorrelationId;
use TYPO3\CMS\Core\Schema\Capability\TcaSchemaCapability;
use TYPO3\CMS\Core\Schema\TcaSchemaFactory;

use function array_column;
use function array_fill_keys;
use function array_key_exists;
use function array_key_last;
use function array_keys;
use function array_map;
use function array_slice;
use function array_values;
use function count;
use function is_array;
use function is_scalar;
use function json_decode;

/**
 * Combines the sys_history entries of a chain of Visual Editor saves into the oldest entry of the chain.
 *
 * A chain contains the "modify" entries of one record that the same backend user saved in the Visual Editor.
 * Each other entry of the record ends the chain. A save more than WINDOW_IN_SECONDS after the oldest entry of
 * the chain starts a new chain.
 */
final readonly class SysHistoryCombiner
{
    public const CORRELATION_ASPECT = 'visual-editor';

    public const WINDOW_IN_SECONDS = 60;

    /**
     * The same values as RecordHistoryStore::ACTION_MODIFY and RecordHistoryStore::USER_BACKEND,
     * because RecordHistoryStore and CorrelationId are @internal core API.
     */
    private const ACTION_MODIFY = 2;

    private const USER_BACKEND = 'BE';

    public function __construct(
        private SysHistoryRepository $sysHistoryRepository,
        private Context $context,
        private TcaSchemaFactory $tcaSchemaFactory,
    ) {
    }

    /**
     * @param array<array-key, mixed> $data the data map of the save
     * @param array<array-key, mixed> $cmdArray the command maps of the save
     */
    public function combine(array $data, array $cmdArray): void
    {
        $workspace = (int)$this->context->getPropertyFromAspect('workspace', 'id', 0);
        $records = $this->getRecords([$data, ...$cmdArray], $workspace);
        if ($records === []) {
            return;
        }

        $userId = (int)$this->context->getPropertyFromAspect('backend.user', 'id', 0);
        $since = (int)$this->context->getPropertyFromAspect('date', 'timestamp') - self::WINDOW_IN_SECONDS;
        $this->sysHistoryRepository->transactional(function () use ($records, $userId, $workspace, $since): void {
            $newHistoryUids = [];
            foreach ($this->findChains($this->sysHistoryRepository->findEntries($records, $workspace, $since), $userId) as $chain) {
                $newHistoryUids += $this->combineChain($chain);
            }

            $this->sysHistoryRepository->relinkLogEntries($records, $userId, $workspace, $since, $newHistoryUids);
        });
    }

    /**
     * In a workspace, DataHandler saves the changes of a live record in its workspace version.
     *
     * @param array<array-key, mixed> $maps the data map and the command maps
     * @return array<string, list<int>> uids per table
     */
    private function getRecords(array $maps, int $workspace): array
    {
        $records = [];
        foreach ($maps as $map) {
            if (!is_array($map)) {
                continue;
            }

            foreach ($map as $table => $rows) {
                if (!is_array($rows)) {
                    continue;
                }

                foreach (array_keys($rows) as $uid) {
                    $records[(string)$table][(int)$uid] = (int)$uid;
                    $version = BackendUtility::getWorkspaceVersionOfRecord($workspace, (string)$table, (int)$uid, 'uid');
                    if (!is_array($version)) {
                        continue;
                    }

                    $records[(string)$table][(int)$version['uid']] = (int)$version['uid'];
                }
            }
        }

        return array_map(array_values(...), $records);
    }

    /**
     * @param list<array<string, mixed>> $entries ordered from old to new
     * @return list<list<array<string, mixed>>> the chains, each ordered from old to new
     */
    private function findChains(array $entries, int $userId): array
    {
        $chains = [];
        foreach ($this->findSequences($entries, $userId) as $sequence) {
            $chains = [...$chains, ...$this->splitIntoWindows($sequence)];
        }

        return $chains;
    }

    /**
     * A sequence contains the Visual Editor modifications of one record by the user, without other entries between.
     *
     * @param list<array<string, mixed>> $entries ordered from old to new
     * @return array<int, non-empty-list<array<string, mixed>>> the sequences, each ordered from old to new
     */
    private function findSequences(array $entries, int $userId): array
    {
        $sequences = [];
        $openSequenceOfRecord = [];
        foreach ($entries as $entry) {
            $record = $entry['tablename'] . ':' . $entry['recuid'];
            if (!$this->isVisualEditorModificationOfUser($entry, $userId)) {
                unset($openSequenceOfRecord[$record]);
                continue;
            }

            if (!isset($openSequenceOfRecord[$record])) {
                $sequences[] = [$entry];
                $openSequenceOfRecord[$record] = array_key_last($sequences);
                continue;
            }

            $sequences[$openSequenceOfRecord[$record]][] = $entry;
        }

        return $sequences;
    }

    /**
     * @param non-empty-list<array<string, mixed>> $sequence ordered from old to new
     * @return list<list<array<string, mixed>>> the chains, each ordered from old to new
     */
    private function splitIntoWindows(array $sequence): array
    {
        $chains = [];
        $chain = [$sequence[0]];
        foreach (array_slice($sequence, 1) as $entry) {
            if ($this->startsNewChain($entry, $chain[0])) {
                $chains[] = $chain;
                $chain = [];
            }

            $chain[] = $entry;
        }

        $chains[] = $chain;
        return $chains;
    }

    /**
     * @param array<string, mixed> $entry
     */
    private function isVisualEditorModificationOfUser(array $entry, int $userId): bool
    {
        if ((int)$entry['actiontype'] !== self::ACTION_MODIFY) {
            return false;
        }

        if ($entry['usertype'] !== self::USER_BACKEND) {
            return false;
        }

        if ((int)$entry['userid'] !== $userId) {
            return false;
        }

        try {
            return CorrelationId::fromString((string)$entry['correlation_id'])->getAspects() === [self::CORRELATION_ASPECT];
        } catch (InvalidArgumentException) {
            return false;
        }
    }

    /**
     * @param array<string, mixed> $entry
     * @param array<string, mixed> $oldestEntryOfChain
     */
    private function startsNewChain(array $entry, array $oldestEntryOfChain): bool
    {
        if ((int)$entry['originaluserid'] !== (int)$oldestEntryOfChain['originaluserid']) {
            return true;
        }

        return (int)$entry['tstamp'] - (int)$oldestEntryOfChain['tstamp'] > self::WINDOW_IN_SECONDS;
    }

    /**
     * @param list<array<string, mixed>> $chain ordered from old to new
     * @return array<int, int> the new sys_history uid for each removed uid, 0 if there is no entry
     */
    private function combineChain(array $chain): array
    {
        if (count($chain) < 2) {
            return [];
        }

        $oldestEntry = $chain[0];
        $historyData = $this->decodeHistoryData($oldestEntry);
        foreach (array_slice($chain, 1) as $entry) {
            $newerHistoryData = $this->decodeHistoryData($entry);
            $historyData['oldRecord'] = [...$newerHistoryData['oldRecord'], ...$historyData['oldRecord']];
            $historyData['newRecord'] = [...$historyData['newRecord'], ...$newerHistoryData['newRecord']];
        }

        $historyData = $this->removeUnchangedFields($historyData);
        $uids = array_map(intval(...), array_column($chain, 'uid'));
        if (!$this->hasChanges($historyData, (string)$oldestEntry['tablename'])) {
            $this->sysHistoryRepository->deleteEntries($uids);
            return array_fill_keys($uids, 0);
        }

        $newerUids = array_slice($uids, 1);
        $this->sysHistoryRepository->updateHistoryData($uids[0], $historyData);
        $this->sysHistoryRepository->deleteEntries($newerUids);
        return array_fill_keys($newerUids, $uids[0]);
    }

    /**
     * @param array<string, mixed> $entry
     * @return array{oldRecord: array<string, mixed>, newRecord: array<string, mixed>}
     */
    private function decodeHistoryData(array $entry): array
    {
        /** @var array{oldRecord: array<string, mixed>, newRecord: array<string, mixed>} */
        return json_decode((string)$entry['history_data'], true, flags: JSON_THROW_ON_ERROR);
    }

    /**
     * @param array{oldRecord: array<string, mixed>, newRecord: array<string, mixed>} $historyData
     * @return array{oldRecord: array<string, mixed>, newRecord: array<string, mixed>}
     */
    private function removeUnchangedFields(array $historyData): array
    {
        foreach ($historyData['oldRecord'] as $field => $oldValue) {
            if (!array_key_exists($field, $historyData['newRecord'])) {
                continue;
            }

            if (!$this->isSameValue($oldValue, $historyData['newRecord'][$field])) {
                continue;
            }

            unset($historyData['oldRecord'][$field], $historyData['newRecord'][$field]);
        }

        return $historyData;
    }

    /**
     * The database returns numbers as strings or as integers, dependent on the driver.
     * The data map of a save can also contain both.
     */
    private function isSameValue(mixed $oldValue, mixed $newValue): bool
    {
        if (!is_scalar($oldValue)) {
            return $oldValue === $newValue;
        }

        if (!is_scalar($newValue)) {
            return false;
        }

        return (string)$oldValue === (string)$newValue;
    }

    /**
     * DataHandler writes the diff source field of a localized record with each save, also if no other field changes.
     *
     * @param array{oldRecord: array<string, mixed>, newRecord: array<string, mixed>} $historyData
     */
    private function hasChanges(array $historyData, string $table): bool
    {
        $changedFields = $historyData['oldRecord'] + $historyData['newRecord'];
        unset($changedFields[$this->getDiffSourceField($table)]);

        return $changedFields !== [];
    }

    private function getDiffSourceField(string $table): string
    {
        if (!$this->tcaSchemaFactory->has($table)) {
            return '';
        }

        $schema = $this->tcaSchemaFactory->get($table);
        if (!$schema->hasCapability(TcaSchemaCapability::Language)) {
            return '';
        }

        return $schema->getCapability(TcaSchemaCapability::Language)->getDiffSourceField()?->getName() ?? '';
    }
}
