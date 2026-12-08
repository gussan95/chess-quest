export interface AppBuildInfo {
  version: string;
  buildId: string;
  builtAt: string;
}

const CURRENT_BUILD_INFO: AppBuildInfo = Object.freeze({
  version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.2.2',
  buildId: typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev',
  builtAt: typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : '',
});

export function getCurrentBuildInfo(): AppBuildInfo {
  return CURRENT_BUILD_INFO;
}

export function isRemoteNewer(current: AppBuildInfo, remote: AppBuildInfo): boolean {
  if (current.buildId === 'dev') return false;
  return remote.buildId !== current.buildId || remote.version !== current.version;
}

export type RemoteVersionResult =
  | { ok: true; info: AppBuildInfo }
  | { ok: false; error: string };

export async function fetchRemoteVersionInfo(
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteVersionResult> {
  try {
    const res = await fetchImpl(`./version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `更新情報の取得に失敗しました (HTTP ${res.status})` };
    }
    const data: unknown = await res.json();
    if (
      !data ||
      typeof data !== 'object' ||
      typeof (data as Partial<AppBuildInfo>).version !== 'string' ||
      typeof (data as Partial<AppBuildInfo>).buildId !== 'string' ||
      typeof (data as Partial<AppBuildInfo>).builtAt !== 'string'
    ) {
      return { ok: false, error: 'サーバー上の version.json の形式が不正です。' };
    }
    return {
      ok: true,
      info: {
        version: (data as AppBuildInfo).version,
        buildId: (data as AppBuildInfo).buildId,
        builtAt: (data as AppBuildInfo).builtAt,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `オフラインまたは通信エラーのため更新を確認できません (${
        err instanceof Error ? err.message : String(err)
      })`,
    };
  }
}
