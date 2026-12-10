export function parsePositiveInt(val: unknown): number | null {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function validateEmail(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const clean = val.trim().toLowerCase();
  if (clean.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return null;
  }
  return clean;
}

/**
 * Validates image input and verifies real binary magic bytes for base64 uploads
 * so spoofed MIME prefixes cannot pass server validation.
 */
export function validateImageInput(imageUrl: unknown): string | null {
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) return null;
  const trimmed = imageUrl.trim();

  if (trimmed.startsWith('/src/assets/images/')) {
    if (!/^\/src\/assets\/images\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/.test(trimmed)) {
      throw new Error('Invalid asset image path.');
    }
    return trimmed;
  }

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!match) {
    throw new Error('Invalid image format. Please upload a JPG, PNG, or WebP image.');
  }

  const declaredMime = match[1];
  const base64Body = match[2];

  if (trimmed.length > 6_500_000) {
    throw new Error('Image exceeds maximum 5MB size limit.');
  }

  const headerBytes = Buffer.from(base64Body.slice(0, 24), 'base64');
  if (headerBytes.length < 12) {
    throw new Error('Uploaded image appears corrupted or empty.');
  }

  const isJpeg = headerBytes[0] === 0xff && headerBytes[1] === 0xd8 && headerBytes[2] === 0xff;
  const isPng =
    headerBytes[0] === 0x89 &&
    headerBytes[1] === 0x50 &&
    headerBytes[2] === 0x4e &&
    headerBytes[3] === 0x47;
  const isWebp =
    headerBytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    headerBytes.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (declaredMime === 'image/jpeg' && !isJpeg) ||
    (declaredMime === 'image/png' && !isPng) ||
    (declaredMime === 'image/webp' && !isWebp)
  ) {
    throw new Error('Image file contents do not match its declared image format.');
  }

  return trimmed;
}
