// etl/storage/r2.ts
// R2 storage client for archiving raw ETL data

export class R2Storage {
  constructor(private bucket: R2Bucket) {}

  /**
   * Archive raw match data
   */
  async archiveMatches(date: string, importId: number, data: unknown): Promise<string> {
    const key = `raw/matches/${date}/import-${importId}.json`;
    await this.bucket.put(key, JSON.stringify(data, null, 2));
    return key;
  }

  /**
   * Archive raw highlight data (chunked for large datasets)
   */
  async archiveHighlights(date: string, chunkIndex: number, data: unknown): Promise<string> {
    const key = `raw/highlights/${date}/chunk-${chunkIndex}.json`;
    await this.bucket.put(key, JSON.stringify(data, null, 2));
    return key;
  }

  /**
   * Archive raw stats data from a specific source
   */
  async archiveStats(
    source: string,
    date: string,
    matchKey: string,
    data: unknown
  ): Promise<string> {
    const key = `raw/stats/${source}/${date}/${matchKey}.json`;
    await this.bucket.put(key, JSON.stringify(data, null, 2));
    return key;
  }

  /**
   * Retrieve archived data
   */
  async retrieve<T>(key: string): Promise<T | null> {
    const obj = await this.bucket.get(key);
    if (!obj) return null;
    return obj.json<T>();
  }

  /**
   * List archived files by prefix
   */
  async list(prefix: string): Promise<string[]> {
    const result = await this.bucket.list({ prefix });
    return result.objects.map(obj => obj.key);
  }
}
