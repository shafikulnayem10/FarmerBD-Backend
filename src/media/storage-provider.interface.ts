export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

export interface StoredFile {
  url: string;
  key: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
}

export interface StorageProvider {
  readonly name: string;
  upload(buffer: Buffer, options: { folder: string }): Promise<StoredFile>;
  delete(key: string): Promise<void>;
  /** URL of a small, re-encoded version for list/card views. */
  thumbnailUrl(url: string): string;
}
