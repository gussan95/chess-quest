import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Shield,
} from 'lucide-react';
import { ChessBoard } from '@/components/ChessBoard/ChessBoard';
import { getLessonMetadataById } from '@/data/lessonRepository';
import { getOpeningMetadataById } from '@/data/openingRepository';
import { loadTrapById } from '@/data/trapRepository';
import {
  TRAP_RISK_LABELS,
  type TrapDefinition,
  type TrapLine,
  type TrapRiskClassification,
} from '@/data/schemas';
import { applyMove } from '@/engine/chessRules';
import { useSettings } from '@/hooks/useSettings';

const RISK_BADGE_CLASS: Record<TrapRiskClassification, string> = {
  sound: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  'practical-risk': 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  'mistake-dependent': 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  refutable: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
};

type TrapTabKey = 'setup' | 'punish' | 'defense';

function computeLineBoard(line: TrapLine | null, stepIdx: number) {
  if (!line) return { fen: '8/8/8/8/8/8/8/8 w - - 0 1', lastMove: null, sanTrail: [] as string[] };
  let fen = line.startFen;
  let lastMove: { from: string; to: string } | null = null;
  const sanTrail: string[] = [];
  const limit = Math.min(stepIdx, line.movesUci.length);
  for (let i = 0; i < limit; i++) {
    const res = applyMove(fen, line.movesUci[i]);
    if (!res.ok) break;
    fen = res.fenAfter;
    lastMove = { from: res.move.from, to: res.move.to };
    sanTrail.push(res.move.san);
  }
  return { fen, lastMove, sanTrail };
}

export const TrapDetailPage: React.FC = () => {
  const { trapId = 'trap-italian-fried-liver' } = useParams<{ trapId: string }>();
  const { settings } = useSettings();

  const [trap, setTrap] = useState<TrapDefinition | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TrapTabKey>('punish');
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    loadTrapById(trapId)
      .then((data) => {
        if (!active) return;
        if (!data) {
          setError('指定されたトラップが見つかりませんでした。');
          setTrap(null);
        } else {
          setTrap(data);
          setActiveTab('punish');
          setStepIndex(0);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '読み込みに失敗しました。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trapId]);

  const activeLine: TrapLine | null = useMemo(() => {
    if (!trap) return null;
    if (activeTab === 'setup') return trap.setupLines[0] ?? null;
    if (activeTab === 'defense') return trap.correctDefenses[0] ?? null;
    return trap.punishmentLines[0] ?? null;
  }, [trap, activeTab]);

  const board = useMemo(() => computeLineBoard(activeLine, stepIndex), [activeLine, stepIndex]);
  const comment = activeLine ? activeLine.moveComments[String(stepIndex)] : undefined;

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-text-muted">
        トラップ詳細を読み込んでいます...
      </div>
    );
  }

  if (error || !trap) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center space-y-3">
        <p className="text-sm text-rose-300">{error ?? 'トラップが見つかりません。'}</p>
        <Link
          to="/traps"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-text-primary"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          トラップ図鑑へ戻る
        </Link>
      </div>
    );
  }

  const orientation = activeTab === 'defense' ? (trap.side === 'w' ? 'b' : 'w') : trap.side;

  return (
    <div className="space-y-4 max-w-6xl mx-auto pb-8">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/traps"
            aria-label="トラップ図鑑へ戻る"
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated text-text-secondary shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="text-base sm:text-xl font-bold">{trap.nameJa}</h1>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${RISK_BADGE_CLASS[trap.riskClassification]}`}
              >
                {TRAP_RISK_LABELS[trap.riskClassification]}
              </span>
              <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-secondary">
                {trap.side === 'w' ? '白番の罠' : '黒番の罠'}
              </span>
              <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-muted">
                Lv.{trap.difficultyLevel}
              </span>
            </div>
            <p className="text-[11px] text-text-muted">{trap.nameEn}</p>
          </div>
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">{trap.summary}</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,440px)_1fr] gap-4 items-start">
        {/* 左カラム: 盤面＋Step B/C/E 切替 */}
        <section className="space-y-2.5">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-border-subtle bg-bg-secondary p-1 text-xs">
            {(
              [
                ['setup', 'Step B 仕掛け'],
                ['punish', 'Step C 成立'],
                ['defense', 'Step E 防御'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setActiveTab(k);
                  setStepIndex(0);
                }}
                className={`rounded-lg py-1.5 text-[11px] font-semibold cursor-pointer ${
                  activeTab === k
                    ? 'bg-accent text-slate-950'
                    : 'text-text-secondary hover:bg-bg-elevated'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="w-full max-w-[440px] mx-auto aspect-square">
            <ChessBoard
              fen={board.fen}
              orientation={orientation}
              interactionMode="view-only"
              lastMove={
                board.lastMove
                  ? {
                      from: board.lastMove.from as never,
                      to: board.lastMove.to as never,
                      animated: true,
                    }
                  : null
              }
              boardTheme={settings.boardTheme}
              pieceSet={settings.pieceSet}
              showCoordinates={settings.showCoordinates}
              animationDurationMs={settings.animationEnabled ? 150 : 0}
            />
          </div>

          {activeLine && (
            <div className="rounded-xl border border-border-subtle bg-bg-secondary p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{activeLine.label}</p>
                  <p className="text-[11px] font-mono text-text-muted truncate">
                    {board.sanTrail.length > 0 ? board.sanTrail.join(' ') : '開始局面'}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="前の手へ"
                    disabled={stepIndex <= 0}
                    onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-border-subtle bg-bg-primary disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] font-mono px-1 text-text-muted">
                    {stepIndex}/{activeLine.movesUci.length}
                  </span>
                  <button
                    type="button"
                    aria-label="次の手へ"
                    disabled={stepIndex >= activeLine.movesUci.length}
                    onClick={() => setStepIndex((i) => Math.min(activeLine.movesUci.length, i + 1))}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-border-subtle bg-bg-primary disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-text-secondary leading-relaxed">
                {comment ?? activeLine.description}
              </p>
              {activeLine.evalNote && (
                <p className="text-[11px] font-semibold text-accent">{activeLine.evalNote}</p>
              )}
            </div>
          )}
        </section>

        {/* 右カラム: Step A / D / F と関連オープニング逆リンク */}
        <section className="space-y-3 min-w-0">
          <div className="rounded-xl border border-border-subtle bg-bg-secondary p-4 space-y-2">
            <h2 className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Step A：仕組みの理解
            </h2>
            <p className="text-xs text-text-secondary leading-relaxed">
              {trap.mechanismExplanation}
            </p>
            <p className="text-[11px] rounded-lg bg-bg-primary border border-border-subtle px-3 py-2 text-text-secondary leading-snug">
              <span className="font-semibold text-text-primary mr-1">リスク評価：</span>
              {trap.riskExplanation}
            </p>
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-secondary p-4 space-y-2">
            <h2 className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-sky-400" />
              Step D：成立条件
            </h2>
            <ul className="list-disc pl-5 space-y-1 text-xs text-text-secondary">
              {trap.triggerConditions.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            {trap.opponentMistakes.length > 0 && (
              <div className="pt-2 space-y-1">
                <p className="text-[11px] font-semibold text-rose-300">典型的なミス手</p>
                {trap.opponentMistakes.map((m) => (
                  <p key={m.uci} className="text-xs text-text-secondary">
                    <span className="font-mono font-bold text-text-primary mr-1">{m.san}</span>
                    {m.reason}
                  </p>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-secondary p-4 space-y-2">
            <h2 className="text-xs sm:text-sm font-bold">Step F：回避された後の継続プラン</h2>
            <ul className="list-disc pl-5 space-y-1 text-xs text-text-secondary">
              {trap.fallbackPlans.map((fp) => (
                <li key={fp}>{fp}</li>
              ))}
            </ul>
          </div>

          {/* 相互リンク */}
          <div className="rounded-xl border border-border-subtle bg-bg-secondary p-4 space-y-2.5">
            <h2 className="text-xs sm:text-sm font-bold">関連するオープニング・レッスン</h2>
            <div className="flex flex-wrap gap-2">
              {trap.relatedOpeningIds.map((oid) => {
                const om = getOpeningMetadataById(oid);
                return (
                  <Link
                    key={oid}
                    to={`/openings/${oid}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-300"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {om?.nameJa ?? oid}
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                );
              })}
              {trap.relatedLessonIds.map((lid) => {
                const lm = getLessonMetadataById(lid);
                return (
                  <Link
                    key={lid}
                    to={`/academy/lesson/${lid}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent/15 hover:bg-accent/25 px-3 py-1.5 text-xs font-semibold text-accent"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    {lm?.title ?? lid}
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
