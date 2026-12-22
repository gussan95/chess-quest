import {
  TrapDefinitionSchema,
  TrapMetadataSchema,
  type TrapDefinition,
  type TrapMetadata,
} from './schemas';

const trapLoaders = import.meta.glob('./traps/*.json');
const trapMetadataModules = import.meta.glob('./curriculum/trapMetadata.json', { eager: true });

function unwrapJsonModule(mod: unknown): unknown {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

interface TrapMetadataManifest {
  schemaVersion: number;
  traps: TrapMetadata[];
}

let cachedMetadata: TrapMetadata[] | null = null;
const loadedTrapCache = new Map<string, TrapDefinition>();
const inflightTrapLoads = new Map<string, Promise<TrapDefinition | undefined>>();

export function clearTrapRepositoryCache(): void {
  cachedMetadata = null;
  loadedTrapCache.clear();
  inflightTrapLoads.clear();
}

/**
 * トラップ図鑑一覧向けの軽量メタデータを同期返却する。
 * 本体 JSON は動的 import() で遅延読み込みされる。
 */
export function getAllTrapMetadata(): TrapMetadata[] {
  if (cachedMetadata) return cachedMetadata;
  const first = Object.values(trapMetadataModules)[0];
  const raw = (first ? unwrapJsonModule(first) : undefined) as TrapMetadataManifest | undefined;
  const list: TrapMetadata[] = [];
  if (Array.isArray(raw?.traps)) {
    for (const item of raw.traps) {
      const parsed = TrapMetadataSchema.safeParse(item);
      if (parsed.success) list.push(parsed.data);
    }
  }
  cachedMetadata = list;
  return cachedMetadata;
}

export function getTrapMetadataById(trapId: string): TrapMetadata | undefined {
  return getAllTrapMetadata().find((m) => m.trapId === trapId);
}

export function getTrapMetadataByOpeningId(openingId: string): TrapMetadata[] {
  return getAllTrapMetadata().filter((m) => m.relatedOpeningIds.includes(openingId));
}

export async function loadTrapById(
  trapId: string,
  options: { forceReload?: boolean } = {},
): Promise<TrapDefinition | undefined> {
  if (!options.forceReload) {
    const cached = loadedTrapCache.get(trapId);
    if (cached) return cached;
    const inflight = inflightTrapLoads.get(trapId);
    if (inflight) return inflight;
  } else {
    loadedTrapCache.delete(trapId);
    inflightTrapLoads.delete(trapId);
  }

  const loader = trapLoaders[`./traps/${trapId}.json`];
  if (!loader) return undefined;

  const promise = (async () => {
    const rawMod = await loader();
    const raw = unwrapJsonModule(rawMod);
    const parsed = TrapDefinitionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`トラップデータ "${trapId}" の検証に失敗しました: ${parsed.error.message}`);
    }
    loadedTrapCache.set(trapId, parsed.data);
    return parsed.data;
  })().finally(() => {
    if (inflightTrapLoads.get(trapId) === promise) {
      inflightTrapLoads.delete(trapId);
    }
  });

  inflightTrapLoads.set(trapId, promise);
  return promise;
}
