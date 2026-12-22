import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Compass,
  GitBranch,
  Star,
} from 'lucide-react';
import { getAllOpeningMetadata } from '@/data/openingRepository';
import { getAllTrapMetadata } from '@/data/trapRepository';
import { db } from '@/storage/database/db';
import { listRepertoireEntries } from '@/storage/repositories/repertoireRepository';
import type { RepertoireRecord } from '@/storage/database/types';

export const OpeningsPage: React.FC = () => {
  const openings = getAllOpeningMetadata();
  const traps = getAllTrapMetadata();
  const [repertoire, setRepertoire] = useState<RepertoireRecord[]>([]);

  useEffect(() => {
    void listRepertoireEntries(undefined, db)
      .then((rows) => setRepertoire(rows))
      .catch(() => setRepertoire([]));
  }, []);

  const whiteCount = repertoire.filter((r) => r.color === 'w').length;
  const blackCount = repertoire.filter((r) => r.color === 'b').length;

  return (
    <div className="space-y-5 max-w-5xl mx-auto pb-8">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-accent" />
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">オープニング体系</h1>
            <span className="rounded bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
              Phase 4
            </span>
          </div>
          <Link
            to="/traps"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-300"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            トラップ図鑑 ({traps.length})
          </Link>
        </div>
        <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
          定跡の丸暗記ではなく、各着手の目的・手順前後（トランスポジション）・定跡外対応・関連トラップまで白黒独立で学びます。
        </p>
      </header>

      {/* マイレパートリー概要 */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Star className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-text-primary">マイレパートリー</h2>
            <p className="text-[11px] text-text-muted">
              各オープニング詳細画面から白番・黒番の採用ラインを登録できます。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1 font-medium">
            白番: {whiteCount}
          </span>
          <span className="rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1 font-medium">
            黒番: {blackCount}
          </span>
        </div>
      </section>

      {/* オープニング系統一覧 */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-text-primary">収録オープニング系統</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {openings.map((op) => (
            <Link
              key={op.openingId}
              to={`/openings/${op.openingId}`}
              className="group rounded-xl border border-border-subtle bg-bg-secondary hover:border-accent/50 p-4 flex flex-col gap-3 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] font-mono text-text-secondary">
                      ECO {op.ecoCodes[0]}–{op.ecoCodes[op.ecoCodes.length - 1]}
                    </span>
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                      Lv.{op.difficultyRange[0]}–{op.difficultyRange[1]}
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-text-primary group-hover:text-accent transition-colors">
                    {op.nameJa}
                  </h3>
                  <p className="text-[11px] text-text-muted">{op.nameEn}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-text-muted group-hover:text-accent shrink-0 mt-1" />
              </div>

              <p className="text-xs text-text-secondary leading-relaxed">{op.description}</p>

              <div className="flex flex-wrap gap-1.5">
                {op.strategicThemes.map((theme) => (
                  <span
                    key={theme}
                    className="rounded-md bg-bg-primary border border-border-subtle px-2 py-0.5 text-[10px] text-text-secondary"
                  >
                    {theme}
                  </span>
                ))}
              </div>

              <div className="mt-auto pt-2 border-t border-border-subtle/70 flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="w-3.5 h-3.5" />
                  分岐 {op.variationCount}
                </span>
                <span className="inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  トラップ {op.trapCount}
                </span>
                <span className="inline-flex items-center gap-1">
                  <BookOpen className="w-3.5 h-3.5 text-accent" />
                  レッスン {op.relatedLessonIds.length}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
};
