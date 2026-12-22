import React, { useEffect } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/components/Layout/AppLayout';
import { AcademyPage } from '@/features/academy/AcademyPage';
import { CategoryPage } from '@/features/academy/CategoryPage';
import { CoursePage } from '@/features/academy/CoursePage';
import { LessonPage } from '@/features/academy/LessonPage';
import { BoardLabPage } from '@/features/boardLab/BoardLabPage';
import { HomePage } from '@/features/home/HomePage';
import { OpeningDetailPage } from '@/features/openings/OpeningDetailPage';
import { OpeningsPage } from '@/features/openings/OpeningsPage';
import { UpcomingFeaturePage } from '@/features/placeholders/UpcomingFeaturePage';
import { ProgressAndSettingsPage } from '@/features/progress/ProgressAndSettingsPage';
import { TrapDetailPage } from '@/features/traps/TrapDetailPage';
import { TrapsPage } from '@/features/traps/TrapsPage';
import { AppUpdateProvider } from '@/hooks/useAppUpdate';
import { SettingsProvider } from '@/hooks/useSettings';
import { db } from '@/storage/database/db';
import { reconcileInvalidatedContentHistory } from '@/storage/repositories/historyInvalidation';

export const App: React.FC = () => {
  useEffect(() => {
    void reconcileInvalidatedContentHistory(db).catch((err) => {
      console.warn('旧版問題履歴のリコンサイル中に警告が発生しました:', err);
    });
  }, []);

  return (
    <AppUpdateProvider>
      <SettingsProvider>
        <HashRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/board-lab" element={<BoardLabPage />} />
            <Route path="/academy" element={<AcademyPage />} />
            <Route path="/academy/category/:categoryId" element={<CategoryPage />} />
            <Route path="/academy/course/:courseId" element={<CoursePage />} />
            <Route path="/academy/lesson/:lessonId" element={<LessonPage />} />
            <Route path="/openings" element={<OpeningsPage />} />
            <Route path="/openings/:openingId" element={<OpeningDetailPage />} />
            <Route path="/traps" element={<TrapsPage />} />
            <Route path="/traps/:trapId" element={<TrapDetailPage />} />
            <Route
              path="/puzzles"
              element={
                <UpcomingFeaturePage
                  title="問題演習"
                  phase="Phase 5"
                  description="詰めチェス・戦術・戦略・終盤の問題をカテゴリー別・難易度別・ランダムで回数制限なく演習できます。"
                  plannedItems={[
                    '公開問題データのオンデマンド分割読み込み',
                    'Lichess 形式（相手初手自動再生）の演習対応',
                    'テーマ非表示のランダム実戦モード',
                  ]}
                />
              }
            />
            <Route
              path="/play"
              element={
                <UpcomingFeaturePage
                  title="COM対戦"
                  phase="Phase 6"
                  description="端末内で動作する Stockfish WASM を利用した回数無制限の実戦・特訓機能です。"
                  plannedItems={[
                    'Web Worker 上での Stockfish シングルスレッド WASM 実行',
                    '通常対戦・任意局面/教材局面からの実践練習・コーチモード',
                    '各種制限時間と棋譜保存',
                  ]}
                />
              }
            />
            <Route
              path="/analysis"
              element={
                <UpcomingFeaturePage
                  title="局後検討"
                  phase="Phase 7"
                  description="アプリ内対局や PGN・Chess.com 公開対局を取り込み、評価値グラフ・最善手・着手分類で振り返ります。"
                  plannedItems={[
                    '評価値バー・評価値グラフ・マルチPV候補手',
                    'Chess.com 公開 API 連携と重複取得防止',
                    '重要局面のブックマーク＆復習問題化',
                  ]}
                />
              }
            />
            <Route
              path="/review"
              element={
                <UpcomingFeaturePage
                  title="復習（SRS）"
                  phase="Phase 5"
                  description="学習した教材やブックマーク局面を間隔反復学習（SRS）で定着させます。"
                  plannedItems={[
                    '1日/3日/7日/14日/30日/60日ベースの復習スケジュール',
                    '将来の FSRS 置換を見据えた独立復習キュー',
                  ]}
                />
              }
            />
            <Route path="/progress" element={<ProgressAndSettingsPage />} />
          </Route>
        </Routes>
      </HashRouter>
      </SettingsProvider>
    </AppUpdateProvider>
  );
};
