import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LessonPlayer } from '@/components/LessonPlayer/LessonPlayer';
import { getLessonById } from '@/data/lessonRepository';
import { AcademyPage } from '@/features/academy/AcademyPage';
import { LessonPage } from '@/features/academy/LessonPage';
import { HomePage } from '@/features/home/HomePage';
import { SettingsProvider } from '@/hooks/useSettings';
import { db } from '@/storage/database/db';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import { loadActiveLessonSession } from '@/storage/repositories/lessonSessionRepository';

function renderPlayer(lessonId: string) {
  const lesson = getLessonById(lessonId)!;
  return render(
    <SettingsProvider>
      <MemoryRouter>
        <LessonPlayer lesson={lesson} initialSnapshot={null} nextLesson={null} />
      </MemoryRouter>
    </SettingsProvider>,
  );
}

function playTapMove(from: string, to: string, pointerBase = 1) {
  const fromEl = screen.getByTestId(`square-${from}`);
  fireEvent.pointerDown(fromEl, { pointerId: pointerBase, button: 0, pointerType: 'mouse' });
  fireEvent.pointerUp(fromEl, { pointerId: pointerBase, pointerType: 'mouse' });

  const toEl = screen.getByTestId(`square-${to}`);
  fireEvent.pointerDown(toEl, { pointerId: pointerBase + 1, button: 0, pointerType: 'mouse' });
  fireEvent.pointerUp(toEl, { pointerId: pointerBase + 1, pointerType: 'mouse' });
}

describe('共通レッスンプレイヤー UI (LessonPlayer)', () => {
  it('フォーク教材を通し操作し、ポップアップ解説・デモ確認・実戦例題3問・解説再表示・完了サマリーまで実行できる', async () => {
    await ensureDatabaseInitialized(db);
    renderPlayer('tac-fork-basics');

    // Step 1: 解説ポップアップが表示される
    expect(screen.getByRole('dialog', { name: 'フォーク（両取り）とは' })).toBeInTheDocument();

    // 「盤面で動きを見る」で一時的に畳んでデモ確認できる
    fireEvent.click(screen.getByRole('button', { name: /盤面で動きを見る/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('デモを1手進める'));
    expect(screen.getByText(/1\. Nc7\+!/)).toBeInTheDocument();

    // 「解説に戻る」から「理解した」を押すと実戦例題1へ進む
    fireEvent.click(screen.getByRole('button', { name: /解説に戻る/ }));
    expect(screen.getByRole('dialog', { name: 'フォーク（両取り）とは' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));

    // 例題1: ナイトロイヤル前段階のフォーク (d5 -> c7)
    expect(screen.getByText(/例題1：d5のナイトを動かして/)).toBeInTheDocument();
    playTapMove('d5', 'c7', 1);
    expect(screen.getByText(/正解！Nc7\+/)).toBeInTheDocument();

    // 例題2へ進む: ロイヤルフォーク
    fireEvent.click(screen.getByRole('button', { name: /次の問題へ進む/ }));
    expect(screen.getByText(/例題2：キングとクイーンを同時に狙う/)).toBeInTheDocument();

    // ヒント Level 1 を表示
    fireEvent.click(screen.getByRole('button', { name: /ヒントを見る/ }));
    expect(screen.getByText(/Level 1（考え方）:/)).toBeInTheDocument();

    // 誤答を1回試す (d5 -> f6)
    playTapMove('d5', 'f6', 3);
    expect(screen.getByText(/試行回数: 1回/)).toBeInTheDocument();

    // 正解 (d5 -> c7)
    playTapMove('d5', 'c7', 5);
    expect(screen.getByText(/クイーンの獲得が決定的/)).toBeInTheDocument();

    // 例題3へ進む: クイーンフォーク (e2 -> e4)
    fireEvent.click(screen.getByRole('button', { name: /次の問題へ進む/ }));
    expect(screen.getByText(/例題3：e2のクイーンを動かして/)).toBeInTheDocument();

    // 問題中にヘッダーの「解説」ボタンから解説ポップアップを再表示して閉じられる
    fireEvent.click(screen.getByRole('button', { name: '解説を表示' }));
    expect(screen.getByRole('dialog', { name: 'フォーク（両取り）とは' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText(/例題3：e2のクイーンを動かして/)).toBeInTheDocument();

    playTapMove('e2', 'e4', 7);
    expect(screen.getByRole('status')).toHaveTextContent(/両取りしました/);

    // レッスン完了へ
    fireEvent.click(screen.getByRole('button', { name: /レッスンを完了する/ }));
    await waitFor(() => {
      expect(screen.getByText('レッスン完了！')).toBeInTheDocument();
    });

    // 完了後にセッションが closed 扱い（active でない）になっていること
    const activeAfterDone = await loadActiveLessonSession('tac-fork-basics', db);
    expect(activeAfterDone).toBeNull();
  });

  it('途中スナップショットから問題途中状態を復元し、「最初から」ボタンでリセットできる', async () => {
    await ensureDatabaseInitialized(db);
    const lesson = getLessonById('tac-pin-basics')!;

    // 例題1 (index 1) で2回誤答＋ヒント1取得済みの状態を想定してレンダリング
    const { rerender, unmount } = render(
      <SettingsProvider>
        <MemoryRouter>
          <LessonPlayer
            lesson={lesson}
            initialSnapshot={{
              lessonId: lesson.lessonId,
              sessionId: 'resume-ui-test',
              revision: 3,
              closed: false,
              contentVersion: lesson.contentVersion,
              currentIndex: 1,
              currentItemId: 'q-pin-ex1-rook',
              currentItemKind: 'question',
              currentFen: lesson.questions[0].fen,
              moveHistory: [],
              stepDemoIndex: 0,
              stepRequiredCompleted: false,
              answerState: 'incorrect',
              attemptCount: 2,
              maxHintLevelUsed: 1,
              hintUsedCountInItem: 1,
              selectedSquares: [],
              selectedOptionIds: [],
              sequencePath: [],
              resolvedPracticeReplies: {},
              initialAutoMovePlayed: false,
              completedItemIds: ['step-pin-intro'],
              itemResults: {},
              startedAt: '2026-12-08T00:00:00.000Z',
              updatedAt: '2026-12-08T00:01:00.000Z',
            }}
            nextLesson={null}
          />
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(screen.getByText(/前回の途中状態/)).toBeInTheDocument();
    expect(screen.getByText(/試行回数: 2回/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ヒントを見る \(1\/3\)/ })).toBeInTheDocument();

    // 「最初から」リセットを押すと最初の解説ポップアップに戻る
    fireEvent.click(screen.getByRole('button', { name: /最初から/ }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'ピン（釘付け）の仕組み' })).toBeInTheDocument();
    });
    await waitFor(async () => {
      const saved = await loadActiveLessonSession('tac-pin-basics', db);
      expect(saved?.currentIndex).toBe(0);
    });
    unmount();
    void rerender;
  });

  it('アカデミー一覧・レッスン途中離脱・ホーム画面の再開導線・リセットが結合動作する', async () => {
    await ensureDatabaseInitialized(db);
    await db.lessonSessions.clear();
    await db.lessonProgress.clear();

    const view = render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/academy']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/academy" element={<AcademyPage />} />
            <Route path="/academy/lesson/:lessonId" element={<LessonPage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    // アカデミー一覧にサンプル教材5本が表示される
    expect(await screen.findByText('フォークの基本解説')).toBeInTheDocument();
    expect(screen.getByText('ピンの基本解説')).toBeInTheDocument();
    expect(screen.getByText('オープニングの手順再現（イタリアンゲーム入門）')).toBeInTheDocument();
    expect(screen.getByText('複数手の戦術問題')).toBeInTheDocument();
    expect(screen.getByText('正解が複数存在する局面問題')).toBeInTheDocument();

    // ピンの基本解説を開く
    const startLinks = screen.getAllByRole('link', { name: /学習を始める/ });
    fireEvent.click(startLinks[1]); // 2番目: tac-pin-basics

    expect(
      await screen.findByRole('dialog', { name: 'ピン（釘付け）の仕組み' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));
    expect(await screen.findByText(/例題1：b2のルークを動かして/)).toBeInTheDocument();

    // 1回誤答 (b2 -> b7) してヒント1を取得した状態でアンマウント
    playTapMove('b2', 'b7', 10);
    fireEvent.click(screen.getByRole('button', { name: /ヒントを見る/ }));
    expect(screen.getByText(/Level 1（考え方）:/)).toBeInTheDocument();

    // IndexedDB 保存の完了を待機
    await waitFor(async () => {
      const saved = await loadActiveLessonSession('tac-pin-basics', db);
      expect(saved?.currentItemId).toBe('q-pin-ex1-rook');
      expect(saved?.maxHintLevelUsed).toBe(1);
    });
    view.unmount();

    // ホーム画面から再起動 → 「前回の続きから再開できます」カードが出る
    const resumedApp = render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/academy" element={<AcademyPage />} />
            <Route path="/academy/lesson/:lessonId" element={<LessonPage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('前回の続きから再開できます')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /途中から再開する/ }));

    expect(await screen.findByText(/前回の途中状態/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ヒントを見る \(1\/3\)/ })).toBeInTheDocument();

    // 「最初から」リセットすると最初の解説ポップアップに戻る
    fireEvent.click(screen.getByRole('button', { name: /最初から/ }));
    expect(
      await screen.findByRole('dialog', { name: 'ピン（釘付け）の仕組み' }),
    ).toBeInTheDocument();
    resumedApp.unmount();
  });
});
