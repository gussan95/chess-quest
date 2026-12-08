import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileUp,
  Flag,
  FolderOpen,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ChessBoard } from '@/components/ChessBoard/ChessBoard';
import { PIECE_SETS } from '@/components/ChessBoard/pieces';
import { BOARD_THEMES } from '@/components/ChessBoard/themes';
import type {
  BoardArrow,
  BoardInteractionMode,
  BoardThemeId,
  PieceSetId,
  SquareHighlight,
} from '@/components/ChessBoard/types';
import { MoveList } from '@/components/MoveList/MoveList';
import {
  claimDrawNow,
  createTimeline,
  createTimelineFromPgn,
  exportTimelinePgn,
  getCurrentFen,
  getCurrentLastMove,
  getCurrentStatus,
  goToExplorationIndex,
  goToPly,
  INITIAL_FEN,
  playMoveOnTimeline,
  promoteExplorationToMainline,
  returnToMainline,
  stepBackward,
  stepForward,
} from '@/engine/chessRules';
import type {
  ClaimableDrawReason,
  Color,
  GameStatus,
  PromotionPiece,
  Square,
} from '@/engine/chessRules/types';
import { useSettings } from '@/hooks/useSettings';
import type { GameRecord } from '@/storage/database/types';
import {
  deleteGame,
  getGameById,
  listGames,
  saveGame,
} from '@/storage/repositories/gamesRepository';
import { playChessSound } from '@/utils/sound';

type LabTab = 'moves' | 'fen-pgn' | 'saved' | 'board-demo';

interface FenPreset {
  label: string;
  fen: string;
}

const FEN_PRESETS: FenPreset[] = [
  { label: '標準初期局面', fen: INITIAL_FEN },
  {
    label: 'キャスリング & アンパッサン検証',
    fen: 'r3k2r/ppp1pppp/2nqbn2/3pP3/3P4/2NQBN2/PPP2PPP/R3K2R w KQkq d6 0 8',
  },
  {
    label: 'プロモーション検証',
    fen: '4k3/1P4P1/8/8/8/8/p7/4K3 w - - 0 1',
  },
  {
    label: 'ステイルメイト寸前（白番 Qc6 でステイルメイト）',
    fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1',
  },
  {
    label: '50手ルール申請検証（halfmove 99）',
    fen: '4k3/8/8/8/8/8/8/4K2R w - - 99 70',
  },
];

function formatTerminationText(status: GameStatus): string {
  switch (status.termination) {
    case 'checkmate':
      return `チェックメイト！（${status.winner === 'w' ? '白' : '黒'}の勝ち）`;
    case 'stalemate':
      return 'ステイルメイト（自動引き分け）';
    case 'insufficient-material':
      return '駒不足による自動引き分け';
    case 'fivefold-repetition':
      return '5回同形反復による自動引き分け';
    case 'seventy-five-move-rule':
      return '75手ルールによる自動引き分け';
    case 'draw-by-claim':
      return '引き分け申請により引き分け成立';
    default:
      return '';
  }
}

export const BoardLabPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { settings, updateAppSettings } = useSettings();

  const [timeline, setTimeline] = useState(() => {
    const res = createTimeline(INITIAL_FEN);
    if (!res.ok) throw new Error(res.error);
    return res.state;
  });

  const [orientation, setOrientation] = useState<Color>('w');
  const [activeTab, setActiveTab] = useState<LabTab>('moves');

  // FEN / PGN 入力状態
  const [fenInput, setFenInput] = useState(INITIAL_FEN);
  const [pgnInput, setPgnInput] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<{
    type: 'info' | 'error' | 'warning';
    text: string;
  } | null>(null);
  const [copiedFen, setCopiedFen] = useState(false);

  // 引き分け申請付き着手トグル
  const [claimWithNextMove, setClaimWithNextMove] = useState<ClaimableDrawReason | null>(null);

  // 保存済み棋譜
  const [saveTitle, setSaveTitle] = useState('');
  const [savedGames, setSavedGames] = useState<GameRecord[]>([]);

  // 教材向け共通チェス盤デモ設定
  const [demoMode, setDemoMode] = useState<BoardInteractionMode>('move');
  const [selectedSquares, setSelectedSquares] = useState<Square[]>([]);
  const [demoMultiSelect, setDemoMultiSelect] = useState(true);
  const [showSampleOverlay, setShowSampleOverlay] = useState(false);
  const [restrictToCenterPawns, setRestrictToCenterPawns] = useState(false);

  const currentFen = useMemo(() => getCurrentFen(timeline), [timeline]);
  const lastMove = useMemo(() => getCurrentLastMove(timeline), [timeline]);
  const gameStatus = useMemo(() => getCurrentStatus(timeline), [timeline]);
  const currentTurn = useMemo(
    () => (currentFen.split(' ')[1] === 'b' ? 'b' : 'w'),
    [currentFen],
  );

  useEffect(() => {
    setFenInput(currentFen);
  }, [currentFen]);

  const reloadSavedGames = useCallback(async () => {
    const games = await listGames();
    setSavedGames(games);
  }, []);

  useEffect(() => {
    void reloadSavedGames();
  }, [reloadSavedGames]);

  // URL クエリ (?gameId=... または ?fen=...) からの棋譜/局面読み込み
  useEffect(() => {
    const targetId = searchParams.get('gameId');
    if (targetId) {
      void getGameById(targetId).then((game) => {
        if (!game) return;
        const loaded = createTimelineFromPgn(game.pgn);
        if (loaded.ok) {
          setTimeline(loaded.state);
          setFeedbackMsg({
            type: 'info',
            text: `保存済み棋譜「${game.title}」を読み込みました。`,
          });
        }
      });
      return;
    }

    const targetFen = searchParams.get('fen');
    if (targetFen) {
      const res = createTimeline(targetFen);
      if (res.ok) {
        setTimeline(res.state);
        setFeedbackMsg({
          type: 'info',
          text: '指定された FEN 局面を読み込みました。',
        });
      }
    }
  }, [searchParams]);

  // キーボード左右矢印キーでの棋譜送り
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setTimeline((prev) => stepBackward(prev));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setTimeline((prev) => stepForward(prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleMove = useCallback(
    (move: { from: Square; to: Square; promotion?: PromotionPiece }) => {
      const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
      let claimReason: ClaimableDrawReason | undefined;

      if (
        claimWithNextMove === 'threefold-repetition' &&
        gameStatus.claimableByMove.threefoldRepetitionMoves.includes(uci)
      ) {
        claimReason = 'threefold-repetition';
      } else if (
        claimWithNextMove === 'fifty-move-rule' &&
        gameStatus.claimableByMove.fiftyMoveRuleMoves.includes(uci)
      ) {
        claimReason = 'fifty-move-rule';
      }

      const res = playMoveOnTimeline(timeline, move, { claimDrawReason: claimReason });
      if (!res.ok) {
        playChessSound('illegal', settings.soundEnabled);
        setFeedbackMsg({ type: 'error', text: res.error });
        return;
      }

      setTimeline(res.state);
      setClaimWithNextMove(null);
      setFeedbackMsg(null);

      const nextStatus = getCurrentStatus(res.state);
      if (nextStatus.isGameOver) {
        playChessSound('gameEnd', settings.soundEnabled);
      } else if (res.move.inCheck) {
        playChessSound('check', settings.soundEnabled);
      } else if (res.move.isCastle) {
        playChessSound('castle', settings.soundEnabled);
      } else if (res.move.isCapture) {
        playChessSound('capture', settings.soundEnabled);
      } else {
        playChessSound('move', settings.soundEnabled);
      }
    },
    [timeline, claimWithNextMove, gameStatus, settings.soundEnabled],
  );

  const handleLoadFen = (targetFen: string = fenInput) => {
    const res = createTimeline(targetFen);
    if (!res.ok) {
      setFeedbackMsg({ type: 'error', text: res.error });
      return;
    }
    setTimeline(res.state);
    setClaimWithNextMove(null);
    setFeedbackMsg({ type: 'info', text: 'FEN局面を読み込みました。' });
  };

  const handleLoadPgn = () => {
    const res = createTimelineFromPgn(pgnInput);
    if (!res.ok) {
      setFeedbackMsg({ type: 'error', text: res.error });
      return;
    }
    setTimeline(res.state);
    setClaimWithNextMove(null);
    if (res.warnings.length > 0) {
      setFeedbackMsg({
        type: 'warning',
        text: `PGNを読み込みました（注意: ${res.warnings.join(' ')}）`,
      });
    } else {
      setFeedbackMsg({
        type: 'info',
        text: `PGNを読み込みました（全 ${res.state.mainline.length} 半手）。`,
      });
    }
  };

  const handlePgnFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setPgnInput(text);
    const res = createTimelineFromPgn(text);
    if (!res.ok) {
      setFeedbackMsg({ type: 'error', text: res.error });
      return;
    }
    setTimeline(res.state);
    setFeedbackMsg({
      type: res.warnings.length > 0 ? 'warning' : 'info',
      text:
        res.warnings.length > 0
          ? `ファイル「${file.name}」を読み込みました（注意: ${res.warnings.join(' ')}）`
          : `ファイル「${file.name}」を読み込みました。`,
    });
    e.target.value = '';
  };

  const handleCopyFen = async () => {
    try {
      await navigator.clipboard.writeText(currentFen);
      setCopiedFen(true);
      setTimeout(() => setCopiedFen(false), 1500);
    } catch {
      setFeedbackMsg({ type: 'error', text: 'クリップボードへのコピーに失敗しました。' });
    }
  };

  const handleExportPgn = () => {
    const pgn = exportTimelinePgn(timeline);
    setPgnInput(pgn);
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-quest-game-${new Date().toISOString().slice(0, 10)}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveGameToDb = async () => {
    const pgn = exportTimelinePgn(timeline);
    const title =
      saveTitle.trim() ||
      `ローカル対局 (${new Date().toLocaleTimeString('ja-JP', {
        hour: '2-digit',
        minute: '2-digit',
      })})`;
    await saveGame({
      source: 'local',
      title,
      pgn,
      initialFen: timeline.initialFen,
      whiteName: timeline.headers.White ?? 'White',
      blackName: timeline.headers.Black ?? 'Black',
      result: gameStatus.isGameOver
        ? gameStatus.winner === 'w'
          ? '1-0'
          : gameStatus.winner === 'b'
            ? '0-1'
            : '1/2-1/2'
        : '*',
    });
    setSaveTitle('');
    await reloadSavedGames();
    setFeedbackMsg({ type: 'info', text: `棋譜「${title}」を IndexedDB に保存しました。` });
  };

  const handleClaimDrawNow = (reason: ClaimableDrawReason) => {
    const res = claimDrawNow(timeline, reason);
    if (!res.ok) {
      setFeedbackMsg({ type: 'error', text: res.error });
      return;
    }
    setTimeline(res.state);
    playChessSound('gameEnd', settings.soundEnabled);
  };

  const demoArrows: BoardArrow[] = showSampleOverlay
    ? [
        { from: 'e2', to: 'e4', color: 'green' },
        { from: 'g1', to: 'f3', color: 'blue' },
        { from: 'd7', to: 'd5', color: 'red' },
      ]
    : [];

  const demoHighlights: SquareHighlight[] = showSampleOverlay
    ? [
        { square: 'd4', type: 'correct' },
        { square: 'f7', type: 'attack' },
        { square: 'c3', type: 'defense' },
        { square: 'h5', type: 'incorrect' },
      ]
    : [];

  const allowedFromSquares: Square[] | undefined =
    restrictToCenterPawns && demoMode === 'move' ? ['d2', 'e2', 'd7', 'e7'] : undefined;

  return (
    <div className="h-full flex flex-col gap-2 overflow-hidden">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="text-base sm:text-lg font-bold tracking-tight shrink-0">
            ボードラボ
          </h1>
          <p className="text-xs text-text-muted truncate hidden sm:block">
            正式ルール対局・FEN/PGN 再現・引き分け申請・非破壊検討
          </p>
        </div>
        <div className="text-[11px] text-text-muted font-mono">
          50手: {gameStatus.halfmoveClock}/100 ・ 反復: {gameStatus.repetitionCount}回
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-rows-1 lg:grid-cols-[auto_1fr] gap-3 items-stretch">
        {/* 左カラム: チェス盤 + ステータスバー */}
        <div className="flex flex-col items-center lg:items-start justify-start min-h-0 gap-1.5 lg:shrink-0">
          <div className="w-[min(100%,calc(100dvh-350px))] min-w-[220px] max-w-[380px] lg:w-[min(560px,calc(100dvh-150px))] lg:max-w-none space-y-1.5">
            {/* 対局ステータスバー */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-secondary px-2.5 py-1 text-xs">
              <div className="flex items-center gap-2 font-medium">
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full border border-slate-400 ${
                    currentTurn === 'w' ? 'bg-white' : 'bg-slate-900'
                  }`}
                />
                {gameStatus.isGameOver ? (
                  <span className="font-bold text-amber-400">
                    {formatTerminationText(gameStatus)}
                  </span>
                ) : (
                  <span>
                    {currentTurn === 'w' ? '白の手番' : '黒の手番'}
                    {gameStatus.inCheck && (
                      <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[11px] font-bold text-rose-400">
                        チェック
                      </span>
                    )}
                  </span>
                )}
              </div>
            </div>

            {/* 共通チェス盤 */}
            <ChessBoard
              fen={currentFen}
              orientation={orientation}
              interactionMode={demoMode}
              disabled={demoMode === 'move' && gameStatus.isGameOver}
              allowedFromSquares={allowedFromSquares}
              lastMove={lastMove}
              checkSquare={gameStatus.checkSquare}
              arrows={demoArrows}
              highlights={demoHighlights}
              selectedSquares={selectedSquares}
              multiSelect={demoMultiSelect}
              boardTheme={settings.boardTheme}
              pieceSet={settings.pieceSet}
              showCoordinates={settings.showCoordinates}
              animationDurationMs={settings.animationEnabled ? 150 : 0}
              onMove={handleMove}
              onSquareSelect={(_sq, next) => setSelectedSquares(next)}
              onPieceSelect={(_sq, next) => setSelectedSquares(next)}
            />
          </div>

          {/* 引き分け申請パネル（成立時のみ自動表示） */}
          {!gameStatus.isGameOver &&
            (gameStatus.claimableNow.threefoldRepetition ||
              gameStatus.claimableNow.fiftyMoveRule ||
              gameStatus.claimableByMove.threefoldRepetitionMoves.length > 0 ||
              gameStatus.claimableByMove.fiftyMoveRuleMoves.length > 0) && (
              <div className="w-full max-w-[560px] rounded-lg border border-sky-500/40 bg-sky-500/10 p-2 text-xs space-y-1.5">
                {gameStatus.claimableNow.threefoldRepetition && (
                  <div className="flex items-center justify-between gap-2">
                    <span>3回同形反復が成立しています（自動引き分けではありません）。</span>
                    <button
                      type="button"
                      onClick={() => handleClaimDrawNow('threefold-repetition')}
                      className="inline-flex items-center gap-1 rounded bg-sky-500 hover:bg-sky-400 px-2.5 py-1 font-bold text-slate-950 cursor-pointer shrink-0"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      引き分けを申請
                    </button>
                  </div>
                )}
                {gameStatus.claimableNow.fiftyMoveRule && (
                  <div className="flex items-center justify-between gap-2">
                    <span>50手ルールが成立しています（自動引き分けではありません）。</span>
                    <button
                      type="button"
                      onClick={() => handleClaimDrawNow('fifty-move-rule')}
                      className="inline-flex items-center gap-1 rounded bg-sky-500 hover:bg-sky-400 px-2.5 py-1 font-bold text-slate-950 cursor-pointer shrink-0"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      引き分けを申請
                    </button>
                  </div>
                )}
                {gameStatus.claimableByMove.threefoldRepetitionMoves.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      次の手（{gameStatus.claimableByMove.threefoldRepetitionMoves.join(', ')}
                      ）で3回反復の引き分けを申請できます。
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setClaimWithNextMove((v) =>
                          v === 'threefold-repetition' ? null : 'threefold-repetition',
                        )
                      }
                      className={`rounded px-2 py-1 font-medium cursor-pointer shrink-0 ${
                        claimWithNextMove === 'threefold-repetition'
                          ? 'bg-sky-500 text-slate-950 font-bold'
                          : 'bg-bg-elevated text-text-primary'
                      }`}
                    >
                      {claimWithNextMove === 'threefold-repetition'
                        ? '次手で申請予約中'
                        : '次手と同時に申請'}
                    </button>
                  </div>
                )}
                {gameStatus.claimableByMove.fiftyMoveRuleMoves.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      次の着手で50手ルールに到達し、引き分け申請が可能になります。
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setClaimWithNextMove((v) =>
                          v === 'fifty-move-rule' ? null : 'fifty-move-rule',
                        )
                      }
                      className={`rounded px-2 py-1 font-medium cursor-pointer shrink-0 ${
                        claimWithNextMove === 'fifty-move-rule'
                          ? 'bg-sky-500 text-slate-950 font-bold'
                          : 'bg-bg-elevated text-text-primary'
                      }`}
                    >
                      {claimWithNextMove === 'fifty-move-rule'
                        ? '次手で申請予約中'
                        : '次手と同時に申請'}
                    </button>
                  </div>
                )}
              </div>
            )}

          {feedbackMsg && (
            <div
              role="status"
              className={`w-full max-w-[560px] shrink-0 max-h-20 overflow-y-auto rounded-lg border px-3 py-1.5 text-xs flex items-start gap-2 ${
                feedbackMsg.type === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : feedbackMsg.type === 'warning'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{feedbackMsg.text}</span>
            </div>
          )}
        </div>

        {/* 右カラム: タブ付き操作パネル */}
        <div className="rounded-xl border border-border-subtle bg-bg-secondary p-3 flex flex-col min-h-0 overflow-y-auto gap-3">
          <div className="shrink-0 grid grid-cols-4 gap-1 rounded-lg bg-bg-primary p-1">
            {[
              { id: 'moves' as const, label: '棋譜・操作' },
              { id: 'fen-pgn' as const, label: 'FEN / PGN' },
              { id: 'saved' as const, label: `保存 (${savedGames.length})` },
              { id: 'board-demo' as const, label: '盤面検証' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`rounded-md py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-accent text-slate-950'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === 'moves' && (
            <div className="flex-1 min-h-0 flex flex-col gap-3">
              <MoveList
                timeline={timeline}
                onGoToPly={(ply) => setTimeline((prev) => goToPly(prev, ply))}
                onStepBackward={() => setTimeline((prev) => stepBackward(prev))}
                onStepForward={() => setTimeline((prev) => stepForward(prev))}
                onFlipBoard={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                onReset={() => {
                  const res = createTimeline(INITIAL_FEN);
                  if (res.ok) setTimeline(res.state);
                  setClaimWithNextMove(null);
                  setFeedbackMsg(null);
                }}
                onGoToExplorationIndex={(idx) =>
                  setTimeline((prev) => goToExplorationIndex(prev, idx))
                }
                onReturnToMainline={() => setTimeline((prev) => returnToMainline(prev))}
                onPromoteExploration={() =>
                  setTimeline((prev) => promoteExplorationToMainline(prev))
                }
              />

              {/* クイック保存 */}
              <div className="border-t border-border-subtle pt-3 space-y-2">
                <label className="block text-xs font-medium text-text-secondary">
                  現在の棋譜をローカル保存（IndexedDB）
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={saveTitle}
                    onChange={(e) => setSaveTitle(e.target.value)}
                    placeholder="タイトル（例: イタリアンゲーム練習）"
                    className="flex-1 min-w-0 rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 text-xs focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveGameToDb()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    保存
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'fen-pgn' && (
            <div className="space-y-4">
              {/* FEN */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold">FEN 読み込み / コピー</label>
                  <button
                    type="button"
                    onClick={() => void handleCopyFen()}
                    className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                  >
                    {copiedFen ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedFen ? 'コピー済み' : '現在のFENをコピー'}
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={fenInput}
                    onChange={(e) => setFenInput(e.target.value)}
                    aria-label="FEN入力"
                    className="flex-1 min-w-0 rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 font-mono text-xs focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => handleLoadFen()}
                    className="rounded-lg bg-bg-elevated hover:bg-border-subtle border border-border-subtle px-3 py-2 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    読込
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {FEN_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setFenInput(preset.fen);
                        handleLoadFen(preset.fen);
                      }}
                      className="rounded bg-bg-elevated hover:bg-border-subtle px-2 py-1 text-[11px] text-text-secondary cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* PGN */}
              <div className="border-t border-border-subtle pt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold">PGN 読み込み / エクスポート</label>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 rounded bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs cursor-pointer">
                      <FileUp className="w-3.5 h-3.5" />
                      .pgnファイル
                      <input
                        type="file"
                        accept=".pgn,text/plain"
                        onChange={(e) => void handlePgnFileUpload(e)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleExportPgn}
                      className="inline-flex items-center gap-1 rounded bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PGN保存
                    </button>
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={pgnInput}
                  onChange={(e) => setPgnInput(e.target.value)}
                  placeholder="ここに PGN テキストを貼り付けて「PGN読込」を押してください（例: 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6）"
                  className="w-full rounded-lg border border-border-subtle bg-bg-primary p-2.5 font-mono text-xs focus:outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={handleLoadPgn}
                  className="w-full rounded-lg bg-accent hover:bg-accent-hover py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  PGN読込
                </button>
              </div>
            </div>
          )}

          {activeTab === 'saved' && (
            <div className="space-y-2.5">
              {savedGames.length === 0 ? (
                <p className="py-8 text-center text-xs text-text-muted">
                  保存済みの棋譜はまだありません。「棋譜・操作」タブから保存できます。
                </p>
              ) : (
                <ul className="space-y-2 max-h-80 overflow-y-auto">
                  {savedGames.map((g) => (
                    <li
                      key={g.gameId}
                      className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{g.title}</div>
                        <div className="text-[11px] text-text-muted">
                          結果: {g.result} ・ {new Date(g.playedAt).toLocaleString('ja-JP')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const res = createTimelineFromPgn(g.pgn);
                            if (res.ok) {
                              setTimeline(res.state);
                              setActiveTab('moves');
                              setFeedbackMsg({
                                type: 'info',
                                text: `「${g.title}」を読み込みました。`,
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded bg-bg-elevated hover:bg-border-subtle px-2.5 py-1.5 text-xs cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          開く
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void deleteGame(g.gameId).then(reloadSavedGames);
                          }}
                          aria-label="削除"
                          className="rounded p-1.5 text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'board-demo' && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2 text-text-secondary">
                <Sparkles className="w-4 h-4 text-accent shrink-0" />
                <span>Phase 2 の学習エンジンから共通チェス盤に指示する機能の動作確認パネルです。</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block mb-1 font-medium text-text-secondary">盤面テーマ</label>
                  <select
                    value={settings.boardTheme}
                    onChange={(e) =>
                      void updateAppSettings({ boardTheme: e.target.value as BoardThemeId })
                    }
                    className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-2"
                  >
                    {Object.values(BOARD_THEMES).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1 font-medium text-text-secondary">駒デザイン</label>
                  <select
                    value={settings.pieceSet}
                    onChange={(e) =>
                      void updateAppSettings({ pieceSet: e.target.value as PieceSetId })
                    }
                    className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-2"
                  >
                    {Object.values(PIECE_SETS).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block mb-1 font-medium text-text-secondary">
                  インタラクションモード
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['move', '着手モード (move)'],
                      ['select-square', 'マス選択 (Type C)'],
                      ['select-piece', '駒選択 (Type D)'],
                      ['view-only', '閲覧専用 (view-only)'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setDemoMode(mode);
                        setSelectedSquares([]);
                      }}
                      className={`rounded-lg border px-2.5 py-2 text-left cursor-pointer ${
                        demoMode === mode
                          ? 'border-accent bg-accent/15 text-accent font-semibold'
                          : 'border-border-subtle bg-bg-primary text-text-secondary'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {(demoMode === 'select-square' || demoMode === 'select-piece') && (
                  <div className="mt-2 rounded bg-bg-primary p-2 flex items-center justify-between">
                    <span>選択中: {selectedSquares.length > 0 ? selectedSquares.join(', ') : 'なし'}</span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={demoMultiSelect}
                        onChange={(e) => setDemoMultiSelect(e.target.checked)}
                      />
                      複数選択
                    </label>
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-border-subtle pt-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <span>複数矢印＆正解/不正解/攻撃ハイライト表示</span>
                  <input
                    type="checkbox"
                    checked={showSampleOverlay}
                    onChange={(e) => setShowSampleOverlay(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>特定の駒のみ操作許可（d2/e2/d7/e7 のみ）</span>
                  <input
                    type="checkbox"
                    checked={restrictToCenterPawns}
                    onChange={(e) => setRestrictToCenterPawns(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>座標表示 (a-h / 1-8)</span>
                  <input
                    type="checkbox"
                    checked={settings.showCoordinates}
                    onChange={(e) =>
                      void updateAppSettings({ showCoordinates: e.target.checked })
                    }
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>効果音 (Web Audio)</span>
                  <input
                    type="checkbox"
                    checked={settings.soundEnabled}
                    onChange={(e) =>
                      void updateAppSettings({ soundEnabled: e.target.checked })
                    }
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>着手アニメーション</span>
                  <input
                    type="checkbox"
                    checked={settings.animationEnabled}
                    onChange={(e) =>
                      void updateAppSettings({ animationEnabled: e.target.checked })
                    }
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
