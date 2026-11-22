export type MappingResult<T> = { ok: true; value: T } | { ok: false; reason: string };
