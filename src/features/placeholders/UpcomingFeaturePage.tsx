import React from 'react';
import { Link } from 'react-router-dom';
import { Construction, FlaskConical } from 'lucide-react';

interface UpcomingFeaturePageProps {
  title: string;
  phase: string;
  description: string;
  plannedItems: string[];
}

export const UpcomingFeaturePage: React.FC<UpcomingFeaturePageProps> = ({
  title,
  phase,
  description,
  plannedItems,
}) => {
  return (
    <div className="max-w-2xl space-y-5">
      <div className="rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-4">
        <div className="inline-flex items-center gap-2 rounded-full bg-bg-elevated px-3 py-1 text-xs font-semibold text-amber-400">
          <Construction className="h-3.5 w-3.5" />
          開発予定（{phase}）
        </div>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-sm text-text-secondary leading-relaxed">{description}</p>
        <div className="space-y-1.5 pt-1">
          <div className="text-xs font-semibold text-text-muted">実装予定の内容：</div>
          <ul className="list-disc list-inside space-y-1 text-xs text-text-secondary">
            {plannedItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="pt-2">
          <Link
            to="/board-lab"
            className="inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-bold text-slate-950"
          >
            <FlaskConical className="h-4 w-4" />
            現在利用可能な「ボードラボ」へ
          </Link>
        </div>
      </div>
    </div>
  );
};
