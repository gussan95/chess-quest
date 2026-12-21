import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppLayout } from '@/components/Layout/AppLayout';
import { LessonPlayer } from '@/components/LessonPlayer/LessonPlayer';
import { getAllLessonMetadata } from '@/data/lessonRepository';
import { loadLessonByIdFromFs } from './helpers/loadAllLessonsNode';
import { AcademyPage } from '@/features/academy/AcademyPage';
import { CoursePage } from '@/features/academy/CoursePage';
import { LessonPage } from '@/features/academy/LessonPage';
import { HomePage } from '@/features/home/HomePage';
import { AppUpdateProvider } from '@/hooks/useAppUpdate';
import { SettingsProvider } from '@/hooks/useSettings';
import { db } from '@/storage/database/db';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import { loadActiveLessonSession } from '@/storage/repositories/lessonSessionRepository';
import { enqueueWeaknessReview } from '@/storage/repositories/reviewQueueRepository';
import { upsertLessonProgress } from '@/storage/repositories/progressRepository';

function renderPlayer(lessonId: string) {
  const lesson = loadLessonByIdFromFs(lessonId);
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
  beforeEach(async () => {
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
  });

  it('フォーク教材を通し操作し、スライドポップアップ解説・デモ確認・実戦例題3問・解説展開・完了サマリーまで実行できる', async () => {
    await ensureDatabaseInitialized(db);
    const { unmount } = renderPlayer('tac-fork-basics');

    // Step 1: 解説ポップアップが表示され、スライドで次の例題プレビューへ切り替えられる
    expect(screen.getByRole('dialog', { name: 'フォーク（両取り）とは' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /例題の詳細へ/ }));
    expect(screen.getByRole('dialog', { name: '次の例題について' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /解説へ/ }));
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

    // 例題1 (Lv.1 基礎): 問題文カード（前提条件を含む instruction）と常設ガイドが表示され、d5 -> c7 で正解する
    expect(screen.getByText(/d5のナイトを動かして/)).toBeInTheDocument();
    expect(screen.getByTestId('board-guidance')).toHaveTextContent(
      '白の駒を動かして回答してください。',
    );
    expect(screen.getByRole('button', { name: /スキップ/ })).toBeInTheDocument();
    playTapMove('d5', 'c7', 1);
    expect(screen.getByText(/正解！Nc7\+/)).toBeInTheDocument();
    // 折りたたみ式の詳しい解説を展開できる
    fireEvent.click(screen.getByRole('button', { name: /詳しく/ }));
    expect(screen.getByText(/1\. Nc7\+ により e8 のキングにチェック/)).toBeInTheDocument();

    // 理解度確認の解説ステップ → Type E 選択問題
    fireEvent.click(screen.getByRole('button', { name: /次の問題へ進む/ }));
    expect(screen.getByRole('dialog', { name: '単なる複数攻撃との違い' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));
    fireEvent.click(screen.getByText(/e6 の黒ナイトに c7 で取られてしまうから/));
    fireEvent.click(screen.getByRole('button', { name: /この選択で回答する/ }));
    expect(screen.getByText(/移動先の安全性確認/)).toBeInTheDocument();

    // 全駒実戦の解説ステップ → 例題2
    fireEvent.click(screen.getByRole('button', { name: /次の問題へ進む/ }));
    expect(screen.getByRole('dialog', { name: '全駒実戦でフォークを探すコツ' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));
    expect(screen.getByText(/黒がクイーンを g6 へ出して/)).toBeInTheDocument();

    // ヒント Level 1 を表示
    fireEvent.click(screen.getByRole('button', { name: /ヒントを見る/ }));
    expect(screen.getByText(/Level 1（考え方）:/)).toBeInTheDocument();

    // 誤答を1回試す (d5 -> f6)
    playTapMove('d5', 'f6', 3);
    expect(screen.getByText('試行 1')).toBeInTheDocument();

    // 正解 (d5 -> c7)
    playTapMove('d5', 'c7', 5);
    expect(screen.getByText(/実戦で決定的な駒得になります/)).toBeInTheDocument();

    // 黒番基礎フォーク (d4 -> c2)
    fireEvent.click(screen.getByRole('button', { name: /次の問題へ進む/ }));
    expect(screen.getByText(/黒番の例題/)).toBeInTheDocument();
    playTapMove('d4', 'c2', 11);
    expect(screen.getByRole('status')).toHaveTextContent(/両取り/);

    // 例題3へ進む: 全駒実戦応用の2手フォーク (f3 -> e5 -> 相手 c6 -> e5 -> d2 -> d4)
    fireEvent.click(screen.getByRole('button', { name: /次の問題へ進む/ }));
    expect(screen.getByText(/まだすぐにはフォークできない局面です/)).toBeInTheDocument();

    // 問題中に「詳細」ボタンで最終スライドを開いて閉じても盤面と例題は維持される
    fireEvent.click(screen.getByRole('button', { name: '問題の詳細を表示' }));
    expect(screen.getByRole('dialog', { name: '例題の詳細・条件' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText(/まだすぐにはフォークできない局面です/)).toBeInTheDocument();

    playTapMove('f3', 'e5', 7);
    playTapMove('d2', 'd4', 9);
    expect(screen.getByRole('status')).toHaveTextContent(/両取り/);

    // レッスン完了へ（通常レッスンは「受講完了！」）
    fireEvent.click(screen.getByRole('button', { name: /レッスンを完了する/ }));
    await waitFor(() => {
      expect(screen.getByText('受講完了！')).toBeInTheDocument();
    });

    // 完了後にセッションが closed 扱い（active でない）になっていること
    const activeAfterDone = await loadActiveLessonSession('tac-fork-basics', db);
    expect(activeAfterDone).toBeNull();
    unmount();
  });

  it('途中スナップショットからトースト付きで問題途中状態を復元し、その他メニューから「最初から」リセットできる', async () => {
    await ensureDatabaseInitialized(db);
    const lesson = loadLessonByIdFromFs('tac-pin-basics');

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

    expect(screen.getByTestId('restore-toast')).toHaveTextContent(/前回の途中状態/);
    expect(screen.getByText('試行 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ヒントを見る \(1\/3\)/ })).toBeInTheDocument();

    // 「その他メニュー」→「最初から」リセットを押すと最初の解説ポップアップに戻る
    fireEvent.click(screen.getByRole('button', { name: 'その他メニュー' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /最初から/ }));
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

  it('集中モードでモバイルナビが非表示になり、途中離脱・ホーム再開・リセットが結合動作する', async () => {
    await ensureDatabaseInitialized(db);
    await db.lessonSessions.clear();
    await db.lessonProgress.clear();

    const view = render(
      <AppUpdateProvider>
        <SettingsProvider>
          <MemoryRouter initialEntries={['/academy/course/course-tactics-pin']}>
            <Routes>
              <Route element={<AppLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/academy" element={<AcademyPage />} />
                <Route path="/academy/course/:courseId" element={<CoursePage />} />
                <Route path="/academy/lesson/:lessonId" element={<LessonPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </SettingsProvider>
      </AppUpdateProvider>,
    );

    // コース一覧ではモバイル用ナビが表示されている
    expect(await screen.findByText('ピンの基本解説')).toBeInTheDocument();
    expect(screen.getByLabelText('モバイル下部メニュー')).toBeInTheDocument();
    expect(screen.getByLabelText('メニューを開く')).toBeInTheDocument();

    // ピンの基本解説を開く → 集中モードによりモバイルヘッダーと下部ナビは非表示になる
    fireEvent.click(screen.getAllByRole('link', { name: /学習を始める/ })[0]);

    expect(
      await screen.findByRole('dialog', { name: 'ピン（釘付け）の仕組み' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('モバイル下部メニュー')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('メニューを開く')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));
    expect(
      await screen.findByText(/b2のルークを動かして/),
    ).toBeInTheDocument();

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
      <AppUpdateProvider>
        <SettingsProvider>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route element={<AppLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/academy" element={<AcademyPage />} />
                <Route path="/academy/lesson/:lessonId" element={<LessonPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </SettingsProvider>
      </AppUpdateProvider>,
    );

    expect(await screen.findByText('前回の続きから再開できます')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /途中から再開する/ }));

    expect(await screen.findByTestId('restore-toast')).toHaveTextContent(/前回の途中状態/);
    expect(screen.getByRole('button', { name: /ヒントを見る \(1\/3\)/ })).toBeInTheDocument();

    // その他メニュー → 「最初から」リセットで最初の解説ポップアップに戻る
    fireEvent.click(screen.getByRole('button', { name: 'その他メニュー' }));
    const resetItem = await screen.findByRole('menuitem', { name: /最初から/ });
    fireEvent.click(resetItem);
    expect(
      await screen.findByRole('dialog', { name: 'ピン（釘付け）の仕組み' }),
    ).toBeInTheDocument();
    resumedApp.unmount();
  });

  it('コース画面で手動スキップは受講完了（手動スキップ）となり、要復習時のみ「復習する」が表示される', async () => {
    const view = render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/academy/course/course-tactics-fork']}>
          <Routes>
            <Route path="/academy/course/:courseId" element={<CoursePage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('フォークの基本原理')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /復習する/ })).not.toBeInTheDocument();

    // 1つ目のレッスンを手動スキップに設定
    const skipButtons = screen.getAllByRole('button', { name: /手動スキップ/ });
    fireEvent.click(skipButtons[0]);

    expect(await screen.findByText('受講完了（手動スキップ）')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /復習する/ })).not.toBeInTheDocument();
    view.unmount();

    // 弱点検出時のみ要復習・復習するが表示される
    await enqueueWeaknessReview('tac-fork-basics', db);

    const viewWithWeakness = render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/academy/course/course-tactics-fork']}>
          <Routes>
            <Route path="/academy/course/:courseId" element={<CoursePage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('要復習')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /復習する/ })).toBeInTheDocument();
    viewWithWeakness.unmount();

    // イタリアン・ゲーム入門が解説→実践の6ステップ構成でジオコ・ピアノ事前解説を含むこと
    const italian = loadLessonByIdFromFs('opn-italian-intro');
    expect(italian.flow?.map((f) => f.id)).toEqual([
      'step-italian-overview',
      'q-italian-sequence',
      'step-italian-f7-attack',
      'q-italian-predict-defense',
      'step-italian-giuoco-piano',
      'q-italian-free-study',
    ]);
  });

  it('進行中に「学習済みにする」を実行してもホームのおすすめに再表示されず、全完了時もフォークに戻らない', async () => {
    const view = render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/academy/lesson/tac-fork-basics']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/academy" element={<AcademyPage />} />
            <Route path="/academy/course/:courseId" element={<CoursePage />} />
            <Route path="/academy/lesson/:lessonId" element={<LessonPage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(
      await screen.findByRole('dialog', { name: 'フォーク（両取り）とは' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));
    expect(await screen.findByText(/d5のナイトを動かして/)).toBeInTheDocument();

    // 進行中セッションが作られた状態から「その他メニュー」→「学習済みにする」を実行
    fireEvent.click(screen.getByRole('button', { name: 'その他メニュー' }));
    const markDoneItem = await screen.findByRole('menuitem', { name: /学習済みにする/ });
    fireEvent.click(markDoneItem);

    expect(
      await screen.findByRole('heading', { name: 'フォーク習得コース' }),
    ).toBeInTheDocument();
    expect(await loadActiveLessonSession('tac-fork-basics', db)).toBeNull();
    view.unmount();

    // ホーム画面を表示すると、フォークの基本原理ではなく次の未完了レッスン「ナイトフォーク」がおすすめに出る
    const homeView = render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('おすすめの次のレッスン')).toBeInTheDocument();
    expect(screen.getByText('ナイトフォーク')).toBeInTheDocument();
    expect(screen.queryByText('フォークの基本原理')).not.toBeInTheDocument();
    homeView.unmount();

    // 全15レッスンを完了済みにした状態では「すべてのレッスンを学習済みです！」となり、フォークに戻らない
    for (const l of getAllLessonMetadata()) {
      await upsertLessonProgress(
        {
          lessonId: l.lessonId,
          status: 'completed',
          completionMethod: 'manual-skip',
          contentVersion: l.contentVersion,
          lastStudiedAt: new Date().toISOString(),
          nextReviewAt: null,
        },
        db,
      );
    }

    const allDoneHome = render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('すべてのレッスンを学習済みです！')).toBeInTheDocument();
    expect(screen.queryByText('おすすめの次のレッスン')).not.toBeInTheDocument();
    expect(screen.queryByText('フォークの基本原理')).not.toBeInTheDocument();
    allDoneHome.unmount();
  });

  it('選択式問題（単一選択・複数選択）がチェス盤コンテナの外に描画され、ラジオボタンとチェックボックスを区別できる', async () => {
    await ensureDatabaseInitialized(db);

    // 1. 単一選択（tac-fork-basics の q-fork-basics-why）
    const base = loadLessonByIdFromFs('tac-fork-basics');
    const singleLesson = {
      ...base,
      steps: [],
      questions: [base.questions.find((q) => q.questionId === 'q-fork-basics-why')!],
      flow: [{ kind: 'question' as const, id: 'q-fork-basics-why' }],
    };

    const singleView = render(
      <SettingsProvider>
        <MemoryRouter>
          <LessonPlayer lesson={singleLesson} initialSnapshot={null} nextLesson={null} />
        </MemoryRouter>
      </SettingsProvider>,
    );

    const boardContainer = screen.getByTestId('lesson-board-container');
    const choicePanel = screen.getByTestId('choice-panel');
    expect(boardContainer.contains(choicePanel)).toBe(false);
    expect(screen.queryByTestId('board-guidance')).not.toBeInTheDocument();
    expect(screen.getByText('1つ選択してください')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: '回答の選択肢' })).toBeInTheDocument();

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]).toHaveAttribute('data-choice-kind', 'radio');
    fireEvent.click(radios[0]);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(radios[1]);
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    singleView.unmount();

    // 2. 複数選択（correctOptionIds が 2 件以上）
    const multiLesson = {
      ...singleLesson,
      lessonId: 'multi-choice-ui-test',
      questions: [
        {
          ...singleLesson.questions[0],
          questionId: 'q-multi-ui-test',
          type: 'multiple-choice' as const,
          options: [
            { id: 'a', label: '選択肢A（長文テスト：相手のナイトが移動先のマスを守っている）' },
            { id: 'b', label: '選択肢B（長文テスト：相手がより強いチェックを返せる）' },
            { id: 'c', label: '選択肢C（ダミー）' },
          ],
          correctOptionIds: ['a', 'b'],
        },
      ],
      flow: [{ kind: 'question' as const, id: 'q-multi-ui-test' }],
    };

    const multiView = render(
      <SettingsProvider>
        <MemoryRouter>
          <LessonPlayer lesson={multiLesson} initialSnapshot={null} nextLesson={null} />
        </MemoryRouter>
      </SettingsProvider>,
    );

    const multiBoard = screen.getByTestId('lesson-board-container');
    const multiPanel = screen.getByTestId('choice-panel');
    expect(multiBoard.contains(multiPanel)).toBe(false);
    expect(screen.getByText('複数選択可（当てはまるものをすべて選択）')).toBeInTheDocument();

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(3);
    expect(checkboxes[0]).toHaveAttribute('data-choice-kind', 'checkbox');
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);
    expect(checkboxes[0]).toHaveAttribute('aria-checked', 'true');
    expect(checkboxes[1]).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'この選択で回答する' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/移動先の安全性確認/);
    multiView.unmount();
  });

  it('hideThemeLabel が true の混合トレーニングでは未回答時に解説・詳細ボタンや戦術タグを隠し、回答後に解説を確認できる', async () => {
    renderPlayer('tac-mixed-intermediate');

    // 導入ステップを閉じて1問目 (q-mixi-1-w: 絶対ピン Re1) へ
    expect(
      screen.getByRole('dialog', {
        name: '戦術名は出ません：CCT（チェック・キャプチャー・脅威）で読もう',
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /理解した/ }));

    // 未回答時は解説・詳細ボタンが非表示で、問題文にも戦術名（「ピン」「フォーク」等）が露出しない
    expect(screen.queryByRole('button', { name: /^解説$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /詳細/ })).not.toBeInTheDocument();
    expect(screen.getByText(/最も大きな優位を築ける一手を指してください/)).toBeInTheDocument();
    expect(screen.queryByText(/絶対ピン/)).not.toBeInTheDocument();

    // 正解 f1 -> e1 を指した後は解説が表示され、詳しい説明も確認できる
    playTapMove('f1', 'e1', 31);
    expect(await screen.findByText(/手筋名のヒントなしで最善手を発見しました/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /詳しく/ }));
    expect(screen.getByText(/絶対ピンでき/)).toBeInTheDocument();
  });
});
