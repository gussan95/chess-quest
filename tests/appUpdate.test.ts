import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppUpdateProvider, useAppUpdate } from '@/hooks/useAppUpdate';
import {
  fetchRemoteVersionInfo,
  getCurrentBuildInfo,
  isRemoteNewer,
  type AppBuildInfo,
} from '@/utils/appUpdate';

describe('アプリ内更新ユーティリティ (appUpdate)', () => {
  it('getCurrentBuildInfo() は毎回同一の安定した参照を返す（無限ループ防止）', () => {
    const a = getCurrentBuildInfo();
    const b = getCurrentBuildInfo();
    expect(a).toBe(b);
  });

  it('buildId または version の差分によって更新有無を正しく判定できる', () => {
    const current: AppBuildInfo = {
      version: '0.2.2',
      buildId: 'abc12345',
      builtAt: '2026-12-08T00:00:00.000Z',
    };

    expect(isRemoteNewer(current, { ...current })).toBe(false);
    expect(isRemoteNewer(current, { ...current, buildId: 'def67890' })).toBe(true);
    expect(isRemoteNewer(current, { ...current, version: '0.3.0' })).toBe(true);
    expect(
      isRemoteNewer(
        { version: '0.2.2', buildId: 'dev', builtAt: '' },
        { ...current, buildId: 'def67890' },
      ),
    ).toBe(false);
  });

  it('version.json の正常取得・不正フォーマット拒否・通信失敗ハンドリングができる', async () => {
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          version: '0.2.3',
          buildId: '11223344',
          builtAt: '2026-12-08T01:00:00.000Z',
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    const okRes = await fetchRemoteVersionInfo(okFetch);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.info.buildId).toBe('11223344');
    }

    const badJsonFetch = vi.fn(async () =>
      new Response(JSON.stringify({ invalid: true }), { status: 200 }),
    ) as unknown as typeof fetch;
    const badRes = await fetchRemoteVersionInfo(badJsonFetch);
    expect(badRes.ok).toBe(false);

    const netErrFetch = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const errRes = await fetchRemoteVersionInfo(netErrFetch);
    expect(errRes.ok).toBe(false);
  });

  it('AppUpdateProvider がチェック呼び出し時に無限再レンダリングしない', async () => {
    let renderCount = 0;
    const Probe: React.FC = () => {
      const { checkStatus, checkForUpdates } = useAppUpdate();
      renderCount += 1;
      React.useEffect(() => {
        void checkForUpdates();
      }, [checkForUpdates]);
      return React.createElement('div', { 'data-testid': 'probe' }, checkStatus);
    };

    render(
      React.createElement(
        AppUpdateProvider,
        null,
        React.createElement(Probe),
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe').textContent).toBe('up-to-date');
    });
    expect(renderCount).toBeLessThan(10);
  });
});
