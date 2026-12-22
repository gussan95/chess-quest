import {
  OpeningFamilySchema,
  OpeningMetadataSchema,
  type OpeningFamily,
  type OpeningMetadata,
} from './schemas';

const openingLoaders = import.meta.glob('./openings/*.json');
const openingMetadataModules = import.meta.glob('./curriculum/openingMetadata.json', { eager: true });

function unwrapJsonModule(mod: unknown): unknown {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

interface OpeningMetadataManifest {
  schemaVersion: number;
  openings: OpeningMetadata[];
}

let cachedMetadata: OpeningMetadata[] | null = null;
const loadedOpeningCache = new Map<string, OpeningFamily>();
const inflightOpeningLoads = new Map<string, Promise<OpeningFamily | undefined>>();

export function clearOpeningRepositoryCache(): void {
  cachedMetadata = null;
  loadedOpeningCache.clear();
  inflightOpeningLoads.clear();
}

/**
 * 一覧画面向けの軽量オープニングメタデータを同期返却する。
 * 本体 JSON は動的 import() で遅延読み込みされる。
 */
export function getAllOpeningMetadata(): OpeningMetadata[] {
  if (cachedMetadata) return cachedMetadata;
  const first = Object.values(openingMetadataModules)[0];
  const raw = (first ? unwrapJsonModule(first) : undefined) as OpeningMetadataManifest | undefined;
  const list: OpeningMetadata[] = [];
  if (Array.isArray(raw?.openings)) {
    for (const item of raw.openings) {
      const parsed = OpeningMetadataSchema.safeParse(item);
      if (parsed.success) list.push(parsed.data);
    }
  }
  cachedMetadata = list;
  return cachedMetadata;
}

export function getOpeningMetadataById(openingId: string): OpeningMetadata | undefined {
  return getAllOpeningMetadata().find((m) => m.openingId === openingId);
}

export async function loadOpeningById(
  openingId: string,
  options: { forceReload?: boolean } = {},
): Promise<OpeningFamily | undefined> {
  if (!options.forceReload) {
    const cached = loadedOpeningCache.get(openingId);
    if (cached) return cached;
    const inflight = inflightOpeningLoads.get(openingId);
    if (inflight) return inflight;
  } else {
    loadedOpeningCache.delete(openingId);
    inflightOpeningLoads.delete(openingId);
  }

  const loader = openingLoaders[`./openings/${openingId}.json`];
  if (!loader) return undefined;

  const promise = (async () => {
    const rawMod = await loader();
    const raw = unwrapJsonModule(rawMod);
    const parsed = OpeningFamilySchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`オープニングデータ "${openingId}" の検証に失敗しました: ${parsed.error.message}`);
    }
    loadedOpeningCache.set(openingId, parsed.data);
    return parsed.data;
  })().finally(() => {
    if (inflightOpeningLoads.get(openingId) === promise) {
      inflightOpeningLoads.delete(openingId);
    }
  });

  inflightOpeningLoads.set(openingId, promise);
  return promise;
}
