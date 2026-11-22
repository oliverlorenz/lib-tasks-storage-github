export type EpicMappingResult<T> = { ok: true; value: T } | { ok: false; reason: string };
