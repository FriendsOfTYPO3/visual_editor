<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\Tests\Functional\SysHistory;

use DateTimeImmutable;
use PHPUnit\Framework\Attributes\Test;
use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Core\Context\Context;
use TYPO3\CMS\Core\Context\DateTimeAspect;
use TYPO3\CMS\Core\Context\UserAspect;
use TYPO3\CMS\Core\Context\WorkspaceAspect;
use TYPO3\CMS\Core\Core\SystemEnvironmentBuilder;
use TYPO3\CMS\Core\DataHandling\DataHandler;
use TYPO3\CMS\Core\DataHandling\Model\CorrelationId;
use TYPO3\CMS\Core\Http\ServerRequest;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use TYPO3\CMS\VisualEditor\Backend\Controller\PersistenceController;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

use function array_filter;
use function array_map;
use function array_values;
use function json_decode;

final class SysHistoryCombinerTest extends FunctionalTestCase
{
    private const START = 1767225600;

    private const ACTION_ADD = 1;

    private const ACTION_MODIFY = 2;

    private const ACTION_MOVE = 3;

    private const ACTION_DELETE = 4;

    private const ACTION_UNDELETE = 5;

    protected array $coreExtensionsToLoad = [
        'rte_ckeditor',
        'workspaces',
    ];

    protected array $testExtensionsToLoad = [
        'typo3conf/ext/visual_editor',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__ . '/Fixtures/records.csv');
        $this->logIn(1);
    }

    #[Test]
    public function savesWithinTheWindowAreCombinedIntoTheOldestEntry(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $oldestUid = $this->history(1)[0]['uid'];

        $this->saveHeader(self::START + 30, 1, 'A2');

        self::assertSame([
            ['uid' => $oldestUid, 'action' => self::ACTION_MODIFY, 'tstamp' => self::START, 'changes' => ['header' => ['A', 'A2']]],
        ], $this->history(1));
    }

    #[Test]
    public function aSaveMoreThanTheWindowAfterTheOldestEntryStartsANewEntry(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->saveHeader(self::START + 40, 1, 'A2');
        $this->saveHeader(self::START + 80, 1, 'A3');

        self::assertSame([
            [self::START, ['header' => ['A', 'A2']]],
            [self::START + 80, ['header' => ['A2', 'A3']]],
        ], $this->tstampsAndChanges(1));
    }

    #[Test]
    public function aLongAutosaveSessionCreatesOneEntryPerWindow(): void
    {
        for ($save = 1; $save <= 60; $save++) {
            $this->saveHeader(self::START + ($save - 1) * 30, 1, 'A' . $save);
        }

        $expected = [];
        for ($entry = 0; $entry < 20; $entry++) {
            $expected[] = [
                self::START + $entry * 90,
                ['header' => [$entry === 0 ? 'A' : 'A' . ($entry * 3), 'A' . ($entry * 3 + 3)]],
            ];
        }

        self::assertSame($expected, $this->tstampsAndChanges(1));
    }

    #[Test]
    public function aSaveOfAnotherUserEndsTheChain(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->logIn(2);
        $this->saveHeader(self::START + 10, 1, 'A2');
        $this->logIn(1);
        $this->saveHeader(self::START + 20, 1, 'A3');

        self::assertSame([
            [self::START, ['header' => ['A', 'A1']]],
            [self::START + 10, ['header' => ['A1', 'A2']]],
            [self::START + 20, ['header' => ['A2', 'A3']]],
        ], $this->tstampsAndChanges(1));
    }

    #[Test]
    public function savesOfAnotherRecordAreNotCombined(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->saveHeader(self::START + 10, 2, 'B1');
        $this->saveHeader(self::START + 20, 1, 'A2');

        self::assertSame([[self::START, ['header' => ['A', 'A2']]]], $this->tstampsAndChanges(1));
        self::assertSame([[self::START + 10, ['header' => ['B', 'B1']]]], $this->tstampsAndChanges(2));
    }

    #[Test]
    public function aChangeOutsideTheVisualEditorEndsTheChain(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->runDataHandlerWithoutVisualEditor(self::START + 10, ['tt_content' => [1 => ['header' => 'A2']]]);
        $this->saveHeader(self::START + 20, 1, 'A3');

        self::assertSame([
            [self::START, ['header' => ['A', 'A1']]],
            [self::START + 10, ['header' => ['A1', 'A2']]],
            [self::START + 20, ['header' => ['A2', 'A3']]],
        ], $this->tstampsAndChanges(1));
    }

    /**
     * TYPO3 14 gives the correlation id of the Visual Editor to the DataHandler that applies the "update" values of the
     * move. TYPO3 13 gives that DataHandler a new correlation id, thus its entry ends the chain.
     */
    #[Test]
    public function aMoveEndsTheChain(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->save(self::START + 10, [], [
            ['tt_content' => [1 => ['move' => ['action' => 'paste', 'target' => 1, 'update' => ['colPos' => 2]]]]],
        ]);
        $this->saveHeader(self::START + 20, 1, 'A2');

        $expected = [
            [self::ACTION_MODIFY, self::START, ['header' => ['A', 'A1']]],
            [self::ACTION_MOVE, self::START + 10, []],
            [self::ACTION_MODIFY, self::START + 10, ['colPos' => [0, '2'], 'header' => ['A1', 'A2']]],
        ];
        if ((new Typo3Version())->getMajorVersion() < 14) {
            $expected = [
                [self::ACTION_MODIFY, self::START, ['header' => ['A', 'A1']]],
                [self::ACTION_MOVE, self::START + 10, []],
                [self::ACTION_MODIFY, self::START + 10, ['colPos' => [0, '2']]],
                [self::ACTION_MODIFY, self::START + 20, ['header' => ['A1', 'A2']]],
            ];
        }

        self::assertSame($expected, $this->actionsTstampsAndChanges(1));
    }

    #[Test]
    public function aDeleteEndsTheChain(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->save(self::START + 10, [], [['tt_content' => [1 => ['delete' => 1]]]]);
        $this->runDataHandlerWithoutVisualEditor(self::START + 20, [], ['tt_content' => [1 => ['undelete' => 1]]]);
        $this->saveHeader(self::START + 30, 1, 'A2');

        self::assertSame([
            [self::ACTION_MODIFY, self::START, ['header' => ['A', 'A1']]],
            [self::ACTION_DELETE, self::START + 10, []],
            [self::ACTION_UNDELETE, self::START + 20, []],
            [self::ACTION_MODIFY, self::START + 30, ['header' => ['A1', 'A2']]],
        ], $this->actionsTstampsAndChanges(1));
    }

    /**
     * The copy gets an entry from a DataHandler of the copy. In TYPO3 13 that entry ends the chain, see aMoveEndsTheChain().
     */
    #[Test]
    public function theCopyOfARecordKeepsItsAddEntry(): void
    {
        $response = $this->save(self::START, [], [
            ['tt_content' => [1 => ['copy' => ['action' => 'paste', 'target' => 1, 'update' => ['colPos' => 0]]]]],
        ]);
        self::assertSame(200, $response->getStatusCode(), (string)$response->getBody());
        $copyUid = $this->findNewestRecordInDefaultLanguage();
        $this->saveHeader(self::START + 10, $copyUid, 'C1');
        $this->saveHeader(self::START + 20, $copyUid, 'C2');

        $expected = [
            [self::ACTION_ADD, self::START, []],
            [self::ACTION_MODIFY, self::START, ['header' => ['A (copy 1)', 'C2']]],
        ];
        if ((new Typo3Version())->getMajorVersion() < 14) {
            $expected = [
                [self::ACTION_ADD, self::START, []],
                [self::ACTION_MODIFY, self::START, []],
                [self::ACTION_MODIFY, self::START + 10, ['header' => ['A (copy 1)', 'C2']]],
            ];
        }

        self::assertSame($expected, $this->actionsTstampsAndChanges($copyUid));
    }

    #[Test]
    public function aNewRecordKeepsItsAddEntry(): void
    {
        $this->runDataHandlerWithoutVisualEditor(self::START, [
            'tt_content' => ['NEW1' => ['pid' => 1, 'CType' => 'text', 'header' => 'N']],
        ]);
        $newUid = $this->findRecordWithHeader('N');
        $this->saveHeader(self::START + 10, $newUid, 'N1');
        $this->saveHeader(self::START + 20, $newUid, 'N2');

        self::assertSame([
            [self::ACTION_ADD, self::START, []],
            [self::ACTION_MODIFY, self::START + 10, ['header' => ['N', 'N2']]],
        ], $this->actionsTstampsAndChanges($newUid));
    }

    #[Test]
    public function savesInAWorkspaceAreCombinedForTheWorkspaceVersion(): void
    {
        $this->logIn(1, 1);
        $this->saveHeader(self::START, 1, 'A1');
        $this->saveHeader(self::START + 20, 1, 'A2');

        $versionUid = $this->findWorkspaceVersionOf(1, 1);
        $modifications = array_values(array_filter(
            $this->history($versionUid),
            static fn(array $row): bool => $row['action'] === self::ACTION_MODIFY
        ));
        self::assertSame([[self::START, ['header' => ['A', 'A2']]]], $this->toTstampsAndChanges($modifications));
        self::assertSame([], $this->history(1));
    }

    #[Test]
    public function savesOfALocalizedRecordAreCombinedForTheLocalizedRecord(): void
    {
        $this->saveHeader(self::START, 3, 'T1');
        $this->saveHeader(self::START + 10, 1, 'A1');
        $this->saveHeader(self::START + 20, 3, 'T2');

        self::assertSame([[self::START, ['header' => ['A translated', 'T2']]]], $this->tstampsAndChanges(3));
        self::assertSame([[self::START + 10, ['header' => ['A', 'A1']]]], $this->tstampsAndChanges(1));
    }

    #[Test]
    public function logEntriesOfCombinedSavesLinkToTheKeptEntry(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->saveHeader(self::START + 10, 1, 'A2');
        $this->saveHeader(self::START + 20, 1, 'A3');

        $keptUid = $this->history(1)[0]['uid'];
        self::assertSame([$keptUid, $keptUid, $keptUid], $this->historyUidsInLog(1));
    }

    #[Test]
    public function aChainWithoutChangeIsRemoved(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->saveHeader(self::START + 10, 1, 'A');

        self::assertSame([], $this->history(1));
        self::assertSame([0, 0], $this->historyUidsInLog(1));
    }

    #[Test]
    public function aFieldWithTheSameValueOfAnotherTypeIsRemovedFromTheEntry(): void
    {
        // An entry as it was written on MySQL, where the database returns integers as strings.
        $this->getConnectionPool()->getConnectionForTable('tt_content')
            ->update('tt_content', ['header' => 'A1', 'hidden' => 1], ['uid' => 1]);
        $this->insertVisualEditorEntry(self::START, 1, '{"oldRecord":{"header":"A","hidden":"0"},"newRecord":{"header":"A1","hidden":1}}');

        $this->save(self::START + 10, ['tt_content' => [1 => ['header' => 'A2', 'hidden' => 0]]]);

        self::assertSame([[self::START, ['header' => ['A', 'A2']]]], $this->tstampsAndChanges(1));
    }

    #[Test]
    public function aFailureWhileCombiningKeepsTheHistoryAndTheSaveSucceeds(): void
    {
        $this->saveHeader(self::START, 1, 'A1');
        $this->insertVisualEditorEntry(self::START + 5, 2, '{invalid json');

        $response = $this->save(self::START + 10, ['tt_content' => [1 => ['header' => 'A2'], 2 => ['header' => 'B1']]]);

        self::assertSame(200, $response->getStatusCode());
        self::assertSame(['success' => true], json_decode((string)$response->getBody(), true));
        self::assertSame([
            [self::START, ['header' => ['A', 'A1']]],
            [self::START + 10, ['header' => ['A1', 'A2']]],
        ], $this->tstampsAndChanges(1));
        self::assertSame('A2', $this->getConnectionPool()->getConnectionForTable('tt_content')
            ->select(['header'], 'tt_content', ['uid' => 1])->fetchOne());
    }

    private function logIn(int $userId, int $workspace = 0): void
    {
        // The session of the backend user is only valid with the real time.
        $GLOBALS['EXEC_TIME'] = time();
        $backendUser = $this->setUpBackendUser($userId);
        $backendUser->workspace = $workspace;
        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->createFromUserPreferences($backendUser);
        $context = $this->get(Context::class);
        $context->setAspect('backend.user', new UserAspect($backendUser));
        $context->setAspect('workspace', new WorkspaceAspect($workspace));
    }

    private function setTime(int $time): void
    {
        $GLOBALS['EXEC_TIME'] = $time;
        $this->get(Context::class)->setAspect('date', new DateTimeAspect(new DateTimeImmutable('@' . $time)));
    }

    private function saveHeader(int $time, int $uid, string $header): void
    {
        $response = $this->save($time, ['tt_content' => [$uid => ['header' => $header]]]);
        self::assertSame(200, $response->getStatusCode(), (string)$response->getBody());
    }

    /**
     * @param array<string, array<int, array<string, mixed>>> $data
     * @param list<array<string, array<int, array<string, mixed>>>> $cmdArray
     */
    private function save(int $time, array $data, array $cmdArray = []): ResponseInterface
    {
        $this->setTime($time);
        $request = (new ServerRequest('https://example.com/typo3/ajax/visual-editor/save', 'POST'))
            ->withAttribute('applicationType', SystemEnvironmentBuilder::REQUESTTYPE_BE)
            ->withParsedBody(['data' => $data, 'cmdArray' => $cmdArray]);

        return $this->get(PersistenceController::class)->saveAction($request);
    }

    /**
     * @param array<string, array<int|string, array<string, mixed>>> $data
     * @param array<string, array<int, array<string, mixed>>> $cmd
     */
    private function runDataHandlerWithoutVisualEditor(int $time, array $data, array $cmd = []): void
    {
        $this->setTime($time);
        $dataHandler = GeneralUtility::makeInstance(DataHandler::class);
        $dataHandler->start($data, $cmd);
        $dataHandler->process_datamap();
        $dataHandler->process_cmdmap();
        self::assertSame([], $dataHandler->errorLog);
    }

    private function insertVisualEditorEntry(int $time, int $uid, string $historyData): void
    {
        $this->getConnectionPool()->getConnectionForTable('sys_history')->insert('sys_history', [
            'tstamp' => $time,
            'actiontype' => self::ACTION_MODIFY,
            'usertype' => 'BE',
            'userid' => 1,
            'originaluserid' => 0,
            'recuid' => $uid,
            'tablename' => 'tt_content',
            'history_data' => $historyData,
            'workspace' => 0,
            'correlation_id' => (string)CorrelationId::forScope('fixture')
                ->withSubject(md5('tt_content:' . $uid))
                ->withAspects('visual-editor'),
        ]);
    }

    /**
     * @return list<array{uid: int, action: int, tstamp: int, changes: array<string, array{mixed, mixed}>}>
     */
    private function history(int $uid): array
    {
        $rows = $this->getConnectionPool()->getConnectionForTable('sys_history')
            ->select(['uid', 'actiontype', 'tstamp', 'history_data'], 'sys_history', ['tablename' => 'tt_content', 'recuid' => $uid], [], ['uid' => 'ASC'])
            ->fetchAllAssociative();

        return array_map(fn(array $row): array => [
            'uid' => (int)$row['uid'],
            'action' => (int)$row['actiontype'],
            'tstamp' => (int)$row['tstamp'],
            'changes' => $this->changes($row),
        ], $rows);
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, array{mixed, mixed}>
     */
    private function changes(array $row): array
    {
        if ((int)$row['actiontype'] !== self::ACTION_MODIFY) {
            return [];
        }

        $historyData = json_decode((string)$row['history_data'], true, flags: JSON_THROW_ON_ERROR);
        $changes = [];
        foreach ($historyData['oldRecord'] as $field => $oldValue) {
            if ($field === 'l18n_diffsource') {
                continue;
            }

            $changes[$field] = [$oldValue, $historyData['newRecord'][$field]];
        }

        ksort($changes);
        return $changes;
    }

    /**
     * @return list<array{int, array<string, array{mixed, mixed}>}>
     */
    private function tstampsAndChanges(int $uid): array
    {
        return $this->toTstampsAndChanges($this->history($uid));
    }

    /**
     * @param list<array{uid: int, action: int, tstamp: int, changes: array<string, array{mixed, mixed}>}> $history
     * @return list<array{int, array<string, array{mixed, mixed}>}>
     */
    private function toTstampsAndChanges(array $history): array
    {
        return array_map(static fn(array $row): array => [$row['tstamp'], $row['changes']], $history);
    }

    /**
     * @return list<array{int, int, array<string, array{mixed, mixed}>}>
     */
    private function actionsTstampsAndChanges(int $uid): array
    {
        return array_map(static fn(array $row): array => [$row['action'], $row['tstamp'], $row['changes']], $this->history($uid));
    }

    /**
     * @return list<int>
     */
    private function historyUidsInLog(int $uid): array
    {
        $rows = $this->getConnectionPool()->getConnectionForTable('sys_log')
            ->select(['log_data'], 'sys_log', ['tablename' => 'tt_content', 'recuid' => $uid, 'type' => 1, 'action' => 2], [], ['uid' => 'ASC'])
            ->fetchAllAssociative();

        return array_map(
            static fn(array $row): int => (int)json_decode((string)$row['log_data'], true, flags: JSON_THROW_ON_ERROR)['history'],
            $rows
        );
    }

    private function findNewestRecordInDefaultLanguage(): int
    {
        $queryBuilder = $this->getConnectionPool()->getQueryBuilderForTable('tt_content');
        $queryBuilder->getRestrictions()->removeAll();

        return (int)$queryBuilder
            ->select('uid')
            ->from('tt_content')
            ->where($queryBuilder->expr()->eq('sys_language_uid', 0))
            ->orderBy('uid', 'DESC')
            ->setMaxResults(1)
            ->executeQuery()
            ->fetchOne();
    }

    private function findRecordWithHeader(string $header): int
    {
        return (int)$this->getConnectionPool()->getConnectionForTable('tt_content')
            ->select(['uid'], 'tt_content', ['header' => $header])
            ->fetchOne();
    }

    private function findWorkspaceVersionOf(int $uid, int $workspace): int
    {
        return (int)$this->getConnectionPool()->getConnectionForTable('tt_content')
            ->select(['uid'], 'tt_content', ['t3ver_oid' => $uid, 't3ver_wsid' => $workspace])
            ->fetchOne();
    }
}
