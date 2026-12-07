import { describe, expect, it, vi } from 'vitest';
import {
  fetchRemoteVersionInfo,
  isRemoteNewer,
  type AppBuildInfo,
} from '@/utils/appUpdate';

describe('アプリ内更新ユーティリティ (appUpdate)', () => {
  it('buildId または version の差分によって更新有無を正しく判定できる', () => {
    const current: AppBuildInfo = {
      version: '0.2.0',
      buildId: 'abc12345',
      builtAt: '2026-12-08T00:00:00.000Z',
    };

    expect(isRemoteNewer(current, { ...current })).toBe(false);
    expect(isRemoteNewer(current, { ...current, buildId: 'def67890' })).toBe(true);
    expect(isRemoteNewer(current, { ...current, version: '0.3.0' })).toBe(true);
    expect(
      isRemoteNewer(
        { version: '0.2.0', buildId: 'dev', builtAt: '' },
        { ...current, buildId: 'def67890' },
      ),
    ).toBe(false);
  });

  it('version.json の正常取得・不正フォーマット拒否・通信失敗ハンドリングができる', async () => {
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          version: '0.2.1',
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
});
