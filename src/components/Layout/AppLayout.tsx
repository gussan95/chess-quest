import React, { useState } from 'react';
import { NavLink, Outlet, useMatch } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Compass,
  Cpu,
  Crown,
  FlaskConical,
  Home,
  Menu,
  Moon,
  Puzzle,
  RefreshCw,
  SearchCheck,
  Sun,
  X,
} from 'lucide-react';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { useSettings } from '@/hooks/useSettings';
import { UpdateBanner } from './UpdateBanner';

interface NavItem {
  to: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  badge?: string;
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'ホーム', icon: Home },
  { to: '/academy', label: 'アカデミー', icon: BookOpen, badge: 'P3' },
  { to: '/board-lab', label: 'ボードラボ', icon: FlaskConical, badge: 'P1' },
  { to: '/openings', label: 'オープニング', icon: Compass, badge: 'P4' },
  { to: '/traps', label: 'トラップ図鑑', icon: AlertTriangle, badge: 'P4' },
  { to: '/puzzles', label: '問題演習', icon: Puzzle, badge: '予定' },
  { to: '/play', label: 'COM対戦', icon: Cpu, badge: '予定' },
  { to: '/analysis', label: '局後検討', icon: SearchCheck, badge: '予定' },
  { to: '/review', label: '復習', icon: RefreshCw, badge: '予定' },
  { to: '/progress', label: '記録・設定', icon: BarChart3 },
];

const MOBILE_BOTTOM_NAV: NavItem[] = [
  { to: '/', label: 'ホーム', icon: Home },
  { to: '/academy', label: '学習', icon: BookOpen },
  { to: '/board-lab', label: 'ボードラボ', icon: FlaskConical },
  { to: '/progress', label: '設定・記録', icon: BarChart3 },
];

export const AppLayout: React.FC = () => {
  const { settings, updateAppSettings } = useSettings();
  const { currentBuild, updateAvailable } = useAppUpdate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isLessonFocusMode = Boolean(useMatch('/academy/lesson/:lessonId'));

  const toggleTheme = () => {
    void updateAppSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
  };

  return (
    <div className="h-[100dvh] overflow-hidden bg-bg-primary text-text-primary flex flex-col lg:flex-row">
      {/* PC 左サイドバー */}
      <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col border-r border-border-subtle bg-bg-secondary">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border-subtle">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-slate-950">
              <Crown className="h-4 w-4" />
            </div>
            <div>
              <div className="font-bold tracking-tight text-sm leading-tight">Chess Quest</div>
              <div className="text-[10px] text-text-muted">Phase 4 オープニング</div>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            title={settings.theme === 'dark' ? 'ライトモードへ切替' : 'ダークモードへ切替'}
            aria-label="テーマ切替"
            className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-elevated cursor-pointer"
          >
            {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-0.5" aria-label="メインメニュー">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-accent/15 text-accent border border-accent/30'
                      : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary'
                  }`
                }
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      item.badge === 'P1' || item.badge === 'P2' || item.badge === 'P3' || item.badge === 'P4'
                        ? 'bg-accent/20 text-accent'
                        : 'bg-bg-elevated text-text-muted'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-border-subtle px-3.5 py-2.5 text-[11px] text-text-muted flex items-center justify-between gap-2">
          <span>
            v{currentBuild.version} ({currentBuild.buildId})
          </span>
          {updateAvailable && (
            <NavLink
              to="/progress"
              className="rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-bold text-accent"
            >
              更新あり
            </NavLink>
          )}
        </div>
      </aside>

      {/* モバイル上部ヘッダー (44px) — 学習集中モードでは非表示 */}
      {!isLessonFocusMode && (
        <header className="flex lg:hidden h-11 shrink-0 items-center justify-between px-3 border-b border-border-subtle bg-bg-secondary z-30">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-slate-950">
              <Crown className="h-4 w-4" />
            </div>
            <span className="font-bold text-sm">Chess Quest</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="テーマ切替"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-elevated"
            >
              {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="メニューを開く"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-elevated"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </header>
      )}

      {/* モバイルドロワーメニュー */}
      {!isLessonFocusMode && mobileMenuOpen && (
        <div className="lg:hidden fixed inset-x-0 top-11 bottom-[52px] z-40 overflow-y-auto bg-bg-secondary/95 backdrop-blur p-3 border-b border-border-subtle">
          <div className="space-y-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium ${
                      isActive
                        ? 'bg-accent/15 text-accent'
                        : 'text-text-secondary hover:bg-bg-elevated'
                    }`
                  }
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span className="rounded bg-bg-elevated px-2 py-0.5 text-[11px] text-text-muted">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        </div>
      )}

      {/* メインコンテンツ（集中モード時はモバイル左右6px余白＆縦スクロール許容） */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        <UpdateBanner />
        <div
          className={
            isLessonFocusMode
              ? 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1.5 py-1.5 lg:px-5 lg:py-3'
              : 'flex-1 min-h-0 overflow-y-auto px-2.5 py-2 sm:px-5 sm:py-3'
          }
        >
          <div
            className={
              isLessonFocusMode
                ? 'mx-auto w-full max-w-6xl min-h-full flex flex-col lg:h-full'
                : 'mx-auto w-full max-w-6xl h-full'
            }
          >
            <Outlet />
          </div>
        </div>
      </main>

      {/* モバイル下部タブバー (52px) — 学習集中モードでは非表示 */}
      {!isLessonFocusMode && (
        <nav
          aria-label="モバイル下部メニュー"
          className="lg:hidden h-[52px] shrink-0 z-30 grid grid-cols-4 border-t border-border-subtle bg-bg-secondary"
        >
          {MOBILE_BOTTOM_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center py-1 text-[10px] font-medium ${
                    isActive ? 'text-accent' : 'text-text-muted'
                  }`
                }
              >
                <Icon className="h-4 w-4 mb-0.5" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      )}
    </div>
  );
};
