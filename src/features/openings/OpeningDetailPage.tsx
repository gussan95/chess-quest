import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GitMerge,
  Star,
} from 'lucide-react';
import { ChessBoard } from '@/components/ChessBoard/ChessBoard';
import { getLessonMetadataById } from '@/data/lessonRepository';
import { loadOpeningById } from '@/data/openingRepository';
import { getTrapMetadataById } from '@/data/trapRepository';
import {
  OPENING_MOVE_CLASSIFICATION_LABELS,
  type OpeningFamily,
  type OpeningPosition,
  type OpeningVariation,
} from '@/data/schemas';
import { applyMove } from '@/engine/chessRules';
import { useSettings } from '@/hooks/useSettings';
import { db } from '@/storage/database/db';
import type { RepertoireRecord } from '@/storage/database/types';
import {
  listRepertoireEntries,
  removeRepertoireEntry,
  upsertRepertoireEntry,
} from '@/storage/repositories/repertoireRepository';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const MOVE_CLS_BADGE: Record<string, string> = {
  mainline: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  recommended: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  'reasonable-alternative': 'bg-slate-500/20 text-text-secondary border-border-subtle',
  practical: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  inaccurate: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
  mistake: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  'trap-setup': 'bg-purple-500/15 text-purple-300 border-purple-500/35',
  'trap-blunder': 'bg-rose-600/20 text-rose-300 border-rose-500/45',
};

function computeFenAtStep(lineUci: string[], stepIdx: number): { fen: string; lastMove: { from: string; to: string } | null; sanTrail: string[] } {
  let fen = START_FEN;
  let lastMove: { from: string; to: string } | null = null;
  const sanTrail: string[] = [];
  const limit = Math.min(stepIdx, lineUci.length);
  for (let i = 0; i < limit; i++) {
    const res = applyMove(fen, lineUci[i]);
    if (!res.ok) break;
    fen = res.fenAfter;
    lastMove = { from: res.move.from, to: res.move.to };
    sanTrail.push(res.move.san);
  }
  return { fen, lastMove, sanTrail };
}

export const OpeningDetailPage: React.FC = () => {
  const { openingId = 'opn-italian' } = useParams<{ openingId: string }>();
  const { settings } = useSettings();

  const [opening, setOpening] = useState<OpeningFamily | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sideFilter, setSideFilter] = useState<'all' | 'w' | 'b'>('all');
  const [expandedVarIds, setExpandedVarIds] = useState<Set<string>>(new Set());
  const [activeVarId, setActiveVarId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [repertoireMap, setRepertoireMap] = useState<Map<string, RepertoireRecord>>(new Map());

  const reloadRepertoire = useCallback(async () => {
    const rows = await listRepertoireEntries(undefined, db);
    const map = new Map<string, RepertoireRecord>();
    for (const r of rows) {
      if (r.variationId) map.set(`${r.color}::${r.variationId}`, r);
    }
    setRepertoireMap(map);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    loadOpeningById(openingId)
      .then((data) => {
        if (!active) return;
        if (!data) {
          setError('指定されたオープニング教材が見つかりませんでした。');
          setOpening(null);
        } else {
          setOpening(data);
          setActiveVarId(data.variations[0]?.variationId ?? null);
          setStepIndex(data.variations[0]?.lineUci.length ?? 0);
          setExpandedVarIds(new Set(data.variations.map((v) => v.variationId)));
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '読み込みに失敗しました。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    void reloadRepertoire();
    return () => {
      active = false;
    };
  }, [openingId, reloadRepertoire]);

  const positionByKey = useMemo(() => {
    const map = new Map<string, OpeningPosition>();
    if (!opening) return map;
    for (const p of opening.positions) map.set(p.positionKey, p);
    return map;
  }, [opening]);

  const transpositionPositionIds = useMemo(() => {
    const set = new Set<string>();
    if (!opening) return set;
    for (const p of opening.positions) {
      if (p.incomingMoves.length >= 2) set.add(p.positionId);
    }
    return set;
  }, [opening]);

  const filteredVariations = useMemo(() => {
    if (!opening) return [];
    return opening.variations.filter((v) => {
      if (sideFilter === 'all') return true;
      return v.side === 'both' || v.side === sideFilter;
    });
  }, [opening, sideFilter]);

  const activeVariation: OpeningVariation | null = useMemo(() => {
    if (!opening) return null;
    return opening.variations.find((v) => v.variationId === activeVarId) ?? opening.variations[0] ?? null;
  }, [opening, activeVarId]);

  const boardState = useMemo(() => {
    if (!activeVariation) return { fen: START_FEN, lastMove: null, sanTrail: [] };
    return computeFenAtStep(activeVariation.lineUci, stepIndex);
  }, [activeVariation, stepIndex]);

  const activePosition = useMemo(() => {
    if (!opening) return null;
    const keyParts = boardState.fen.split(' ');
    const prefix = `${keyParts[0]} ${keyParts[1]} ${keyParts[2]}`;
    for (const [k, pos] of positionByKey.entries()) {
      if (k.startsWith(prefix)) return pos;
    }
    return null;
  }, [opening, boardState.fen, positionByKey]);

  const toggleRepertoire = async (v: OpeningVariation, color: 'w' | 'b') => {
    const mapKey = `${color}::${v.variationId}`;
    const existing = repertoireMap.get(mapKey);
    if (existing) {
      await removeRepertoireEntry(existing.entryId, db);
    } else {
      await upsertRepertoireEntry(
        {
          color,
          positionKey: v.rootPositionKey,
          fen: computeFenAtStep(v.lineUci, v.lineUci.length).fen,
          recommendedMoves: v.lineUci.slice(-1),
          openingId: opening?.openingId,
          variationId: v.variationId,
          targetLineUci: v.lineUci,
          note: v.summary,
        },
        db,
      );
    }
    await reloadRepertoire();
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-text-muted">
        オープニング教材を読み込んでいます...
      </div>
    );
  }

  if (error || !opening) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center space-y-3">
        <p className="text-sm text-rose-300">{error ?? 'データが見つかりませんでした。'}</p>
        <Link
          to="/openings"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-text-primary"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          オープニング一覧へ戻る
        </Link>
      </div>
    );
  }

  const orientation = activeVariation?.side === 'b' ? 'b' : 'w';

  return (
    <div className="space-y-4 max-w-6xl mx-auto pb-8">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to="/openings"
              aria-label="オープニング一覧へ戻る"
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated text-text-secondary shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-base sm:text-xl font-bold truncate">{opening.nameJa}</h1>
                <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] font-mono text-text-secondary">
                  ECO {opening.ecoCodes[0]}–{opening.ecoCodes[opening.ecoCodes.length - 1]}
                </span>
              </div>
              <p className="text-[11px] text-text-muted">{opening.nameEn}</p>
            </div>
          </div>

          {/* 白黒切替 */}
          <div className="inline-flex rounded-lg border border-border-subtle bg-bg-secondary p-0.5 text-xs">
            {(
              [
                ['all', 'すべて'],
                ['w', '白番'],
                ['b', '黒番'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSideFilter(k)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  sideFilter === k
                    ? 'bg-accent text-slate-950 font-bold'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">{opening.description}</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,440px)_1fr] gap-4 items-start">
        {/* 左カラム: 盤面＋手順再生 */}
        <section className="space-y-2.5">
          <div className="w-full max-w-[440px] mx-auto aspect-square">
            <ChessBoard
              fen={boardState.fen}
              orientation={orientation}
              interactionMode="view-only"
              lastMove={
                boardState.lastMove
                  ? {
                      from: boardState.lastMove.from as never,
                      to: boardState.lastMove.to as never,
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

          {activeVariation && (
            <div className="rounded-xl border border-border-subtle bg-bg-secondary p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{activeVariation.nameJa}</p>
                  <p className="text-[11px] font-mono text-text-muted truncate">
                    {boardState.sanTrail.length > 0 ? boardState.sanTrail.join(' ') : '初期局面'}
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
                    {stepIndex}/{activeVariation.lineUci.length}
                  </span>
                  <button
                    type="button"
                    aria-label="次の手へ"
                    disabled={stepIndex >= activeVariation.lineUci.length}
                    onClick={() => setStepIndex((i) => Math.min(activeVariation.lineUci.length, i + 1))}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-border-subtle bg-bg-primary disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {activePosition && (
                <div className="space-y-1.5 pt-1.5 border-t border-border-subtle/70">
                  {transpositionPositionIds.has(activePosition.positionId) && (
                    <div className="inline-flex items-center gap-1 rounded bg-purple-500/15 border border-purple-500/35 px-2 py-0.5 text-[10px] font-semibold text-purple-300">
                      <GitMerge className="w-3 h-3" />
                      トランスポジション合流局面（複数手順が同一局面で合流）
                    </div>
                  )}
                  <p className="text-xs text-text-secondary leading-relaxed">
                    {activePosition.strategicExplanation}
                  </p>
                  {activePosition.candidateMoves.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <p className="text-[10px] font-semibold text-text-muted">この局面の候補手分類</p>
                      <div className="space-y-1">
                        {activePosition.candidateMoves.map((cm) => (
                          <div
                            key={cm.moveId}
                            className="rounded-lg border border-border-subtle/70 bg-bg-primary/70 px-2.5 py-1.5 text-[11px] space-y-0.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-text-primary">{cm.san}</span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  MOVE_CLS_BADGE[cm.moveClassification] ?? MOVE_CLS_BADGE['reasonable-alternative']
                                }`}
                              >
                                {OPENING_MOVE_CLASSIFICATION_LABELS[cm.moveClassification]}
                              </span>
                            </div>
                            <p className="text-text-secondary leading-snug">{cm.explanation}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 右カラム: 階層バリエーションリスト・レパートリー登録・関連トラップ */}
        <section className="space-y-4 min-w-0">
          <div className="space-y-2">
            <h2 className="text-sm font-bold text-text-primary">バリエーション分岐</h2>
            <div className="space-y-2">
              {filteredVariations.map((v) => {
                const isExpanded = expandedVarIds.has(v.variationId);
                const isActive = activeVariation?.variationId === v.variationId;
                const repColor: 'w' | 'b' = v.side === 'b' ? 'b' : 'w';
                const inRep = repertoireMap.has(`${repColor}::${v.variationId}`);
                const hasTransposition = v.transposesToVariationIds.length > 0;

                return (
                  <div
                    key={v.variationId}
                    className={`rounded-xl border transition-colors ${
                      isActive
                        ? 'border-accent/60 bg-bg-secondary'
                        : 'border-border-subtle bg-bg-secondary/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveVarId(v.variationId);
                        setStepIndex(v.lineUci.length);
                        setExpandedVarIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(v.variationId) && isActive) {
                            next.delete(v.variationId);
                          } else {
                            next.add(v.variationId);
                          }
                          return next;
                        });
                      }}
                      className="w-full px-3.5 py-2.5 flex items-start justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-bold text-text-primary">
                            {v.nameJa}
                          </span>
                          <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-muted">
                            {v.side === 'w' ? '白番' : v.side === 'b' ? '黒番' : '白黒共通'}
                          </span>
                          <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-muted">
                            Lv.{v.difficultyLevel}
                          </span>
                          {hasTransposition && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                              <GitMerge className="w-3 h-3" />
                              合流あり
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-text-secondary leading-snug">{v.summary}</p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-text-muted shrink-0 mt-0.5" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-text-muted shrink-0 mt-0.5" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="px-3.5 pb-3 pt-1 border-t border-border-subtle/60 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void toggleRepertoire(v, repColor)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                            inRep
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                              : 'border-border-subtle bg-bg-primary text-text-secondary hover:bg-bg-elevated'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${inRep ? 'fill-amber-300' : ''}`} />
                          {inRep
                            ? `レパートリー登録済（${repColor === 'w' ? '白' : '黒'}）`
                            : `マイレパートリーに登録（${repColor === 'w' ? '白' : '黒'}）`}
                        </button>

                        {v.relatedLessonIds.map((lid) => {
                          const meta = getLessonMetadataById(lid);
                          return (
                            <Link
                              key={lid}
                              to={`/academy/lesson/${lid}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-accent/15 hover:bg-accent/25 px-2.5 py-1.5 text-[11px] font-semibold text-accent"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              {meta?.title ?? 'レッスンへ'}
                              <ArrowRight className="w-3 h-3" />
                            </Link>
                          );
                        })}

                        {v.relatedTrapIds.map((tid) => {
                          const tm = getTrapMetadataById(tid);
                          return (
                            <Link
                              key={tid}
                              to={`/traps/${tid}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-300"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {tm?.nameJa ?? tid}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 関連トラップ一覧 */}
          <div className="space-y-2">
            <h2 className="text-sm font-bold text-text-primary flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              このオープニングの関連トラップ
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {opening.relatedTrapIds.map((tid) => {
                const tm = getTrapMetadataById(tid);
                if (!tm) return null;
                return (
                  <Link
                    key={tid}
                    to={`/traps/${tid}`}
                    className="rounded-xl border border-border-subtle bg-bg-secondary hover:border-amber-500/45 p-3 space-y-1 transition-colors"
                  >
                    <p className="text-xs font-bold text-text-primary">{tm.nameJa}</p>
                    <p className="text-[11px] text-text-secondary line-clamp-2">{tm.summary}</p>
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
