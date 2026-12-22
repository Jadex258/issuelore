export type CacheEntry = {
  etag: string | null;
  value: unknown;
  storedAt: number;
  expiresAt: number;
};

export class MemoryResponseCache {
  private readonly entries = new Map<string, CacheEntry>();

  getFresh(key: string, now: number): CacheEntry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    return now < entry.expiresAt ? entry : null;
  }

  getForRevalidation(key: string): CacheEntry | null {
    return this.entries.get(key) ?? null;
  }

  set(key: string, entry: CacheEntry): void {
    this.entries.set(key, entry);
  }

  touch(key: string, expiresAt: number): void {
    const entry = this.entries.get(key);
    if (entry) this.entries.set(key, { ...entry, expiresAt });
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}
