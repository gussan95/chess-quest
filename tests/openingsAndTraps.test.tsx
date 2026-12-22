import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SettingsProvider } from '@/hooks/useSettings';
import { OpeningsPage } from '@/features/openings/OpeningsPage';
import { OpeningDetailPage } from '@/features/openings/OpeningDetailPage';
import { TrapsPage } from '@/features/traps/TrapsPage';
import { TrapDetailPage } from '@/features/traps/TrapDetailPage';
import { db } from '@/storage/database/db';
import { clearOpeningRepositoryCache } from '@/data/openingRepository';
import { clearTrapRepositoryCache } from '@/data/trapRepository';

describe('オープニング・トラップ UI と相互リンク', () => {
  beforeEach(async () => {
    await db.repertoire.clear();
    clearOpeningRepositoryCache();
    clearTrapRepositoryCache();
  });

  it('OpeningsPage にイタリアン・ゲームとトラップ図鑑リンクが表示される', async () => {
    render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/openings']}>
          <Routes>
            <Route path="/openings" element={<OpeningsPage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('イタリアン・ゲーム')).toBeInTheDocument();
    expect(screen.getByText(/トラップ図鑑 \(5\)/)).toBeInTheDocument();
  });

  it('OpeningDetailPage でトランスポジション表示・マイレパートリー保存・トラップリンクが動作する', async () => {
    render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/openings/opn-italian']}>
          <Routes>
            <Route path="/openings/:openingId" element={<OpeningDetailPage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('イタリアン・ゲーム')).toBeInTheDocument();
    expect(screen.getAllByText('合流あり').length).toBeGreaterThanOrEqual(1);

    // レパートリー登録トグル
    const addButtons = screen.getAllByRole('button', { name: /マイレパートリーに登録/ });
    fireEvent.click(addButtons[0]);

    await waitFor(async () => {
      const saved = await db.repertoire.toArray();
      expect(saved.length).toBe(1);
    });
    expect(await screen.findByText(/レパートリー登録済/)).toBeInTheDocument();

    // 関連トラップリンク
    expect(screen.getAllByText('ブラックバーン・シリング・ギャンビット').length).toBeGreaterThanOrEqual(1);
  });

  it('TrapsPage のフィルターと TrapDetailPage の Step A〜F・逆リンクが動作する', async () => {
    render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/traps']}>
          <Routes>
            <Route path="/traps" element={<TrapsPage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('フライドリバー・アタック')).toBeInTheDocument();
    expect(screen.getByText('ブラックバーン・シリング・ギャンビット')).toBeInTheDocument();

    // リスク分類フィルター
    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[2], { target: { value: 'refutable' } });
    expect(screen.getByText('ブラックバーン・シリング・ギャンビット')).toBeInTheDocument();
    expect(screen.queryByText('フライドリバー・アタック')).not.toBeInTheDocument();
  });

  it('TrapDetailPage に Step B/C/E タブと関連オープニング逆リンクが表示される', async () => {
    render(
      <SettingsProvider>
        <MemoryRouter initialEntries={['/traps/trap-italian-fried-liver']}>
          <Routes>
            <Route path="/traps/:trapId" element={<TrapDetailPage />} />
          </Routes>
        </MemoryRouter>
      </SettingsProvider>,
    );

    expect(await screen.findByText('フライドリバー・アタック')).toBeInTheDocument();
    expect(screen.getByText('Step A：仕組みの理解')).toBeInTheDocument();
    expect(screen.getByText('Step D：成立条件')).toBeInTheDocument();
    expect(screen.getByText('Step F：回避された後の継続プラン')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Step E 防御' }));
    expect(await screen.findByText(/黒の健全防御/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /イタリアン・ゲーム/ })).toBeInTheDocument();
  });
});
