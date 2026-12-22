import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLessonRepositoryCache,
  loadLessonById,
  setLessonLoaderOverrideForTest,
} from '@/data/lessonRepository';
import { loadLessonByIdFromFs } from './helpers/loadAllLessonsNode';
import { LessonPage } from '@/features/academy/LessonPage';
import { SettingsProvider } from '@/hooks/useSettings';
import { db } from '@/storage/database/db';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import { saveLessonSession } from '@/storage/repositories/lessonSessionRepository';

function renderLessonRoute(lessonId: string) {
  return render(
    <SettingsProvider>
      <MemoryRouter initialEntries={[`/academy/lesson/${lessonId}`]}>
        <Routes>
          <Route path="/academy/lesson/:lessonId" element={<LessonPage />} />
          <Route path="/academy/course/:courseId" element={<div data-testid="course-fallback" />} />
          <Route path="/academy" element={<div data-testid="academy-fallback" />} />
        </Routes>
      </MemoryRouter>
    </SettingsProvider>,
  );
}

describe('教材の遅延読み込みとエラー復旧 (lazyLessonLoading)', () => {
  beforeEach(async () => {
    clearLessonRepositoryCache();
    setLessonLoaderOverrideForTest(null);
    await ensureDatabaseInitialized(db);
    await Promise.all([
      db.lessonSessions.clear(),
      db.lessonProgress.clear(),
      db.questionAttempts.clear(),
      db.questionHistory.clear(),
      db.reviewQueue.clear(),
    ]);
  });

  afterEach(() => {
    cleanup();
    setLessonLoaderOverrideForTest(null);
    clearLessonRepositoryCache();
  });

  it('正常に遅延ロードし、2回目以降はメモリキャッシュを再利用する', async () => {
    const loader = vi.fn(async (id: string) => loadLessonByIdFromFs(id));
    setLessonLoaderOverrideForTest(loader);

    const first = await loadLessonById('tac-fork-adv-3move');
    const second = await loadLessonById('tac-fork-adv-3move');

    expect(first?.lessonId).toBe('tac-fork-adv-3move');
    expect(second?.lessonId).toBe('tac-fork-adv-3move');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('読み込み失敗時はエラーUIを表示し、再試行ボタンで正常復旧できる', async () => {
    let shouldFail = true;
    const loader = vi.fn(async (id: string) => {
      if (shouldFail) {
        throw new Error('模擬ネットワークエラー');
      }
      return loadLessonByIdFromFs(id);
    });
    setLessonLoaderOverrideForTest(loader);

    renderLessonRoute('tac-fork-adv-3move');

    const errorBox = await screen.findByTestId('lesson-load-error');
    expect(errorBox).toHaveTextContent('教材の読み込みに失敗しました');
    expect(errorBox).toHaveTextContent('模擬ネットワークエラー');

    // 再試行で復旧する
    shouldFail = false;
    fireEvent.click(screen.getByRole('button', { name: /再試行/ }));

    await waitFor(() => {
      expect(screen.queryByTestId('lesson-load-error')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: '最終局面から逆算する「3手思考」' })).toBeInTheDocument();
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('遅延読み込み移行後も途中再開セッション（flowIndex）を正しく復元できる', async () => {
    const now = new Date().toISOString();
    await saveLessonSession(
      {
        lessonId: 'tac-fork-adv-3move',
        sessionId: 'sess-lazy-resume-1',
        revision: 1,
        closed: false,
        contentVersion: 1,
        currentIndex: 1,
        currentItemId: 'q-fa3m-1-pin-white',
        currentItemKind: 'question',
        currentFen: 'r2q2k1/ppp2ppp/2np4/3N4/6Q1/8/PPP2PPP/4R1K1 w - - 0 25',
        moveHistory: [],
        stepDemoIndex: 0,
        stepRequiredCompleted: false,
        answerState: 'idle',
        attemptCount: 1,
        maxHintLevelUsed: 0,
        hintUsedCountInItem: 0,
        selectedSquares: [],
        selectedOptionIds: [],
        sequencePath: [],
        resolvedPracticeReplies: {},
        initialAutoMovePlayed: false,
        completedItemIds: ['step-fa3m-concept'],
        itemResults: {},
        startedAt: now,
        updatedAt: now,
      },
      db,
    );

    renderLessonRoute('tac-fork-adv-3move');

    await waitFor(() => {
      expect(screen.getByText(/白番（3手）：黒がポーン1つ得をしている局面です。/)).toBeInTheDocument();
    });
  });

  it('確認テスト（mastery_assessment）を動的ロードし、問題プールから出題できる', async () => {
    renderLessonRoute('tac-fork-adv-mastery');

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '発展習得確認テストの注意事項' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));

    await waitFor(() => {
      // v0.5.1: tac-fork-adv-mastery の7問プールには同型重複が含まれるため、
      // 同一テスト内の同型重複禁止により独立4問（ステップ1 + 4問 = 5項目）が選出され、未見不足の復習確認となる
      expect(screen.getByText('2/5')).toBeInTheDocument();
      expect(screen.getByText('復習確認')).toBeInTheDocument();
    });
  });
});
