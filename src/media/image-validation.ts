export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export type ImageKind = 'jpeg' | 'png' | 'webp';

/**
 * Detects the real type from the first bytes (magic numbers), ignoring the
 * file name and the client's Content-Type, which can be faked.
 */
export function detectImageKind(buffer: Buffer | undefined | null): ImageKind | null {
  if (!buffer || buffer.length < 12) {
    return null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((byte, index) => buffer[index] === byte)) {
    return 'png';
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp';
  }
  return null;
}
