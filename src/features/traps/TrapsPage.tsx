import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Compass, Filter } from 'lucide-react';
import { getAllOpeningMetadata } from '@/data/openingRepository';
import { getAllTrapMetadata } from '@/data/trapRepository';
import { TRAP_RISK_LABELS, type TrapRiskClassification } from '@/data/schemas';

const RISK_BADGE_CLASS: Record<TrapRiskClassification, string> = {
  sound: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  'practical-risk': 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  'mistake-dependent': 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  refutable: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
};

export const TrapsPage: React.FC = () => {
  const traps = getAllTrapMetadata();
  const openings = getAllOpeningMetadata();
  const openingNameMap = useMemo(
    () => new Map(openings.map((o) => [o.openingId, o.nameJa])),
    [openings],
  );

  const [openingFilter, setOpeningFilter] = useState<string>('all');
  const [sideFilter, setSideFilter] = useState<'all' | 'w' | 'b'>('all');
  const [riskFilter, setRiskFilter] = useState<'all' | TrapRiskClassification>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | '2' | '3' | '4'>('all');

  const filtered = useMemo(
    () =>
      traps.filter((t) => {
        if (openingFilter !== 'all' && !t.relatedOpeningIds.includes(openingFilter)) return false;
        if (sideFilter !== 'all' && t.side !== sideFilter) return false;
        if (riskFilter !== 'all' && t.riskClassification !== riskFilter) return false;
        if (difficultyFilter !== 'all' && String(t.difficultyLevel) !== difficultyFilter) return false;
        return true;
      }),
    [traps, openingFilter, sideFilter, riskFilter, difficultyFilter],
  );

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-8">
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">トラップ図鑑</h1>
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
              {traps.length} 件収録
            </span>
          </div>
          <Link
            to="/openings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-3 py-1.5 text-xs text-text-secondary"
          >
            <Compass className="w-3.5 h-3.5" />
            オープニング一覧へ
          </Link>
        </div>
        <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
          トラップの仕掛け方だけでなく、成立条件・リスク分類・正しい回避手順・回避後の継続プランまでセットで確認できます。
        </p>
      </header>

      {/* フィルター */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-3 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
          <Filter className="w-3.5 h-3.5" />
          絞り込み
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <label className="space-y-1">
            <span className="text-[10px] text-text-muted">オープニング</span>
            <select
              value={openingFilter}
              onChange={(e) => setOpeningFilter(e.target.value)}
              className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2 py-1.5 text-xs text-text-primary"
            >
              <option value="all">すべて</option>
              {openings.map((o) => (
                <option key={o.openingId} value={o.openingId}>
                  {o.nameJa}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-text-muted">仕掛ける側</span>
            <select
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value as 'all' | 'w' | 'b')}
              className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2 py-1.5 text-xs text-text-primary"
            >
              <option value="all">白黒すべて</option>
              <option value="w">白番の罠</option>
              <option value="b">黒番の罠</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-text-muted">リスク分類</span>
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as 'all' | TrapRiskClassification)}
              className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2 py-1.5 text-xs text-text-primary"
            >
              <option value="all">すべて</option>
              {(Object.keys(TRAP_RISK_LABELS) as TrapRiskClassification[]).map((k) => (
                <option key={k} value={k}>
                  {TRAP_RISK_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-text-muted">難易度</span>
            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value as 'all' | '2' | '3' | '4')}
              className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2 py-1.5 text-xs text-text-primary"
            >
              <option value="all">すべて</option>
              <option value="2">Lv.2（初級）</option>
              <option value="3">Lv.3（中級）</option>
              <option value="4">Lv.4（上級）</option>
            </select>
          </label>
        </div>
      </section>

      {/* 一覧 */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-border-subtle bg-bg-secondary p-6 text-center text-xs text-text-muted">
          条件に一致するトラップはありません。フィルターを変更してください。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((t) => (
            <Link
              key={t.trapId}
              to={`/traps/${t.trapId}`}
              className="group rounded-xl border border-border-subtle bg-bg-secondary hover:border-amber-500/50 p-4 flex flex-col gap-2.5 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${RISK_BADGE_CLASS[t.riskClassification]}`}
                    >
                      {TRAP_RISK_LABELS[t.riskClassification]}
                    </span>
                    <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-secondary">
                      {t.side === 'w' ? '白番の罠' : '黒番の罠'}
                    </span>
                    <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-muted">
                      Lv.{t.difficultyLevel}
                    </span>
                  </div>
                  <h2 className="text-sm font-bold text-text-primary group-hover:text-amber-300 transition-colors">
                    {t.nameJa}
                  </h2>
                  <p className="text-[11px] text-text-muted">{t.nameEn}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-text-muted group-hover:text-amber-300 shrink-0 mt-1" />
              </div>

              <p className="text-xs text-text-secondary leading-relaxed">{t.summary}</p>

              <div className="mt-auto pt-2 border-t border-border-subtle/70 flex flex-wrap items-center gap-2 text-[10px] text-text-muted">
                {t.relatedOpeningIds.map((oid) => (
                  <span key={oid} className="rounded bg-bg-primary px-1.5 py-0.5 border border-border-subtle">
                    {openingNameMap.get(oid) ?? oid}
                  </span>
                ))}
                {t.tacticalMotifs.slice(0, 3).map((m) => (
                  <span key={m} className="rounded bg-accent/10 text-accent px-1.5 py-0.5">
                    #{m}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};
