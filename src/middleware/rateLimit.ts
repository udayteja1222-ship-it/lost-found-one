import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message: string;
}) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;

    const existing = buckets.get(key) ?? { timestamps: [] };
    existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

    if (existing.timestamps.length >= options.maxRequests) {
      res.status(429).json({ error: options.message });
      return;
    }

    existing.timestamps.push(now);
    buckets.set(key, existing);

    // Occasional cleanup to bound memory
    if (buckets.size > 2000) {
      for (const [k, b] of buckets.entries()) {
        if (b.timestamps.every((t) => t <= cutoff)) {
          buckets.delete(k);
        }
      }
    }

    next();
  };
}
