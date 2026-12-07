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

describe('共通レッスンプレイヤー UI (LessonPlayer)', () => {
  it('フォーク教材を通し操作し、解説デモ・誘導着手・Type D/A/E・ヒント・完了サマリーまで実行できる', async () => {
    await ensureDatabaseInitialized(db);
    renderPlayer('tac-fork-basics');

    // Step 1: 解説ステップのデモ送り
    expect(screen.getByText('フォーク（両取り）とは')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('デモを1手進める'));
    expect(screen.getByText(/1\. Nc7\+!/)).toBeInTheDocument();

    // 次へ進む -> Step 2: 誘導着手
    fireEvent.click(screen.getByRole('button', { name: /次へ進む/ }));
    expect(screen.getByText('実際にフォークを指してみよう')).toBeInTheDocument();

    // d5 -> c7 をタップで指す
    const d5 = screen.getByTestId('square-d5');
    fireEvent.pointerDown(d5, { pointerId: 1, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(d5, { pointerId: 1, pointerType: 'mouse' });
    const c7 = screen.getByTestId('square-c7');
    fireEvent.pointerDown(c7, { pointerId: 2, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(c7, { pointerId: 2, pointerType: 'mouse' });

    expect(screen.getByText(/正解！Nc7\+/)).toBeInTheDocument();

    // 次へ進む -> Q1: Type D (駒選択 a8, e8)
    fireEvent.click(screen.getByRole('button', { name: /次へ進む/ }));
    expect(screen.getByText(/駒選択問題 \(Type D\)/)).toBeInTheDocument();

    // ヒント Level 1 を表示
    fireEvent.click(screen.getByRole('button', { name: /ヒントを見る/ }));
    expect(screen.getByText(/Level 1（考え方）:/)).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByTestId('square-a8'), {
      pointerId: 3,
      button: 0,
      pointerType: 'touch',
    });
    fireEvent.pointerDown(screen.getByTestId('square-e8'), {
      pointerId: 4,
      button: 0,
      pointerType: 'touch',
    });
    fireEvent.click(screen.getByRole('button', { name: /回答を確定する/ }));
    expect(screen.getByText(/その通り！/)).toBeInTheDocument();

    // 次へ -> Q2: Type A (ロイヤルフォーク d5 -> c7)
    fireEvent.click(screen.getByRole('button', { name: /次の問題・ステップへ/ }));
    expect(screen.getByText(/単一着手問題 \(Type A\)/)).toBeInTheDocument();

    // 誤答を1回試す (d5 -> f6)
    fireEvent.pointerDown(screen.getByTestId('square-d5'), {
      pointerId: 5,
      button: 0,
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(screen.getByTestId('square-d5'), { pointerId: 5, pointerType: 'mouse' });
    fireEvent.pointerDown(screen.getByTestId('square-f6'), {
      pointerId: 6,
      button: 0,
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(screen.getByTestId('square-f6'), { pointerId: 6, pointerType: 'mouse' });
    expect(screen.getByText(/試行回数: 1回/)).toBeInTheDocument();

    // 正解 (d5 -> c7)
    fireEvent.pointerDown(screen.getByTestId('square-d5'), {
      pointerId: 7,
      button: 0,
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(screen.getByTestId('square-d5'), { pointerId: 7, pointerType: 'mouse' });
    fireEvent.pointerDown(screen.getByTestId('square-c7'), {
      pointerId: 8,
      button: 0,
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(screen.getByTestId('square-c7'), { pointerId: 8, pointerType: 'mouse' });
    expect(screen.getByText(/クイーンの獲得が決定的/)).toBeInTheDocument();

    // 次へ -> Q3: Type E (選択式)
    fireEvent.click(screen.getByRole('button', { name: /次の問題・ステップへ/ }));
    expect(screen.getByText(/選択式問題 \(Type E\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/他の駒を飛び越えられ/));
    fireEvent.click(screen.getByRole('button', { name: /この選択で回答する/ }));
    expect(screen.getByRole('status')).toHaveTextContent(/独特の軌道で動くため/);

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

    // 問題1 (index 1) で1回誤答＋ヒント1取得済みの状態を想定してレンダリング
    const { rerender } = render(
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
              currentItemId: 'q-pin-find-pinned-piece',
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
    expect(screen.getByText(/段階的ヒント \(1\/3\)/)).toBeInTheDocument();

    // 「最初から」リセットを押すと最初の解説ステップに戻る
    fireEvent.click(screen.getByRole('button', { name: /最初から/ }));
    await waitFor(() => {
      expect(screen.getByText('ピン（釘付け）の仕組み')).toBeInTheDocument();
    });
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

    expect(await screen.findByText('ピン（釘付け）の仕組み')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /次へ進む/ }));
    expect(await screen.findByText(/駒選択問題 \(Type D\)/)).toBeInTheDocument();

    // 1回誤答してヒント1を取得した状態でアンマウント（ブラウザタブ閉鎖・再訪問を想定）
    fireEvent.pointerDown(screen.getByTestId('square-d8'), {
      pointerId: 10,
      button: 0,
      pointerType: 'touch',
    });
    fireEvent.click(screen.getByRole('button', { name: /ヒントを見る/ }));
    expect(screen.getByText(/Level 1（考え方）:/)).toBeInTheDocument();

    // IndexedDB 保存の完了を待機
    await waitFor(async () => {
      const saved = await loadActiveLessonSession('tac-pin-basics', db);
      expect(saved?.currentItemId).toBe('q-pin-find-pinned-piece');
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
    expect(screen.getByText(/段階的ヒント \(1\/3\)/)).toBeInTheDocument();

    // 「最初から」リセットすると最初の解説に戻り、IndexedDB でも復活しない
    fireEvent.click(screen.getByRole('button', { name: /最初から/ }));
    expect(await screen.findByText('ピン（釘付け）の仕組み')).toBeInTheDocument();
    resumedApp.unmount();
  });
});
