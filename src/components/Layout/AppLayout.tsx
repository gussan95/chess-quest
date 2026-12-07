import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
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
  { to: '/academy', label: 'アカデミー', icon: BookOpen, badge: 'P2' },
  { to: '/board-lab', label: 'ボードラボ', icon: FlaskConical, badge: 'P1' },
  { to: '/openings', label: 'オープニング', icon: Compass, badge: '予定' },
  { to: '/puzzles', label: '問題演習', icon: Puzzle, badge: '予定' },
  { to: '/play', label: 'COM対戦', icon: Cpu, badge: '予定' },
  { to: '/analysis', label: '局後検討', icon: SearchCheck, badge: '予定' },
  { to: '/review', label: '復習', icon: RefreshCw, badge: '予定' },
  { to: '/progress', label: '記録・設定', icon: BarChart3 },
];

const MOBILE_BOTTOM_NAV: NavItem[] = [
  { to: '/', label: 'ホーム', icon: Home },
  { to: '/board-lab', label: 'ボードラボ', icon: FlaskConical },
  { to: '/academy', label: '学習', icon: BookOpen },
  { to: '/progress', label: '設定・記録', icon: BarChart3 },
];

export const AppLayout: React.FC = () => {
  const { settings, updateAppSettings } = useSettings();
  const { currentBuild, updateAvailable } = useAppUpdate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const toggleTheme = () => {
    void updateAppSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
  };

  return (
    <div className="min-h-screen bg-bg-primary text-text-primary flex flex-col lg:flex-row">
      {/* PC 左サイドバー */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-border-subtle bg-bg-secondary">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-slate-950">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <div className="font-bold tracking-tight text-base">Chess Quest</div>
              <div className="text-[11px] text-text-muted">Phase 2 学習エンジン</div>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            title={settings.theme === 'dark' ? 'ライトモードへ切替' : 'ダークモードへ切替'}
            aria-label="テーマ切替"
            className="rounded-lg p-2 text-text-secondary hover:bg-bg-elevated cursor-pointer"
          >
            {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="メインメニュー">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-accent/15 text-accent border border-accent/30'
                      : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary'
                  }`
                }
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      item.badge === 'P1'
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

        <div className="border-t border-border-subtle px-4 py-3 text-[11px] text-text-muted flex items-center justify-between gap-2">
          <span>v{currentBuild.version} ({currentBuild.buildId})</span>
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

      {/* モバイル上部ヘッダー */}
      <header className="flex lg:hidden items-center justify-between px-4 py-3 border-b border-border-subtle bg-bg-secondary sticky top-0 z-30">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-slate-950">
            <Crown className="h-4 w-4" />
          </div>
          <span className="font-bold text-base">Chess Quest</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="テーマ切替"
            className="rounded-lg p-2 text-text-secondary hover:bg-bg-elevated"
          >
            {settings.theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="メニューを開く"
            className="rounded-lg p-2 text-text-secondary hover:bg-bg-elevated"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* モバイルドロワーメニュー */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-x-0 top-[57px] bottom-16 z-40 overflow-y-auto bg-bg-secondary/95 backdrop-blur p-4 border-b border-border-subtle">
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
                    `flex items-center justify-between rounded-lg px-3.5 py-3 text-sm font-medium ${
                      isActive
                        ? 'bg-accent/15 text-accent'
                        : 'text-text-secondary hover:bg-bg-elevated'
                    }`
                  }
                >
                  <span className="flex items-center gap-3">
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

      {/* メインコンテンツ */}
      <main className="flex-1 min-w-0 pb-20 lg:pb-8">
        <UpdateBanner />
        <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-6">
          <Outlet />
        </div>
      </main>

      {/* モバイル下部タブバー */}
      <nav
        aria-label="モバイル下部メニュー"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-4 border-t border-border-subtle bg-bg-secondary/95 backdrop-blur"
      >
        {MOBILE_BOTTOM_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-2 text-[11px] font-medium ${
                  isActive ? 'text-accent' : 'text-text-muted'
                }`
              }
            >
              <Icon className="h-5 w-5 mb-0.5" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
};
