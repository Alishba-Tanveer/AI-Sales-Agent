import type { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/app-error";

type Options = {
  /** a short name so different routes keep separate counters */
  name: string;
  /** how many requests are allowed inside the window */
  max: number;
  windowMs: number;
  /** how long the caller must wait once the limit is hit (default: the rest of the window) */
  blockMs?: number;
  message?: string;
  /** adds something besides the IP to the counter key, e.g. the email being signed in */
  keyBy?: (req: Request) => string | undefined;
};

type Entry = { hits: number[]; blockedUntil: number };

/**
 * A small in-memory limiter (no extra package). Counters are per server process, which is enough to stop a person
 * or script from hammering sign-in or the invite email; run behind a shared store only if you scale to many servers.
 */
export function rateLimit(options: Options) {
  const store = new Map<string, Entry>();

  // forget idle callers so the map cannot grow without bound
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of store) {
      if (entry.blockedUntil < now && entry.hits.every((t) => now - t > options.windowMs)) store.delete(key);
    }
  }, 5 * 60_000);
  sweep.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    const extra = options.keyBy?.(req)?.toLowerCase().slice(0, 200);
    const key = `${req.ip ?? "unknown"}|${extra ?? ""}`;
    const now = Date.now();
    const entry = store.get(key) ?? { hits: [], blockedUntil: 0 };

    if (entry.blockedUntil > now) {
      const wait = Math.ceil((entry.blockedUntil - now) / 1000);
      res.setHeader("Retry-After", String(wait));
      return next(new AppError(options.message ?? `Too many attempts. Please wait ${wait} second${wait === 1 ? "" : "s"} and try again.`, 429, { retryAfter: wait }));
    }

    entry.hits = entry.hits.filter((t) => now - t < options.windowMs);
    if (entry.hits.length >= options.max) {
      const block = options.blockMs ?? options.windowMs;
      entry.blockedUntil = now + block;
      entry.hits = [];
      store.set(key, entry);
      const wait = Math.ceil(block / 1000);
      res.setHeader("Retry-After", String(wait));
      return next(new AppError(options.message ?? `Too many attempts. Please wait ${wait} seconds and try again.`, 429, { retryAfter: wait }));
    }

    entry.hits.push(now);
    store.set(key, entry);
    next();
  };
}

const emailOf = (req: Request) => (typeof req.body?.email === "string" ? req.body.email : undefined);

/** Sign-in and sign-up: 5 tries a minute for the same email from the same address, then a 30 second wait. */
export const authLimiter = rateLimit({ name: "auth", max: 5, windowMs: 60_000, blockMs: 30_000, keyBy: emailOf });
/** Sends an email or a one-time code (forgot password, code check, reset): 5 a minute, then a 60 second wait. */
export const codeLimiter = rateLimit({ name: "code", max: 5, windowMs: 60_000, blockMs: 60_000, keyBy: emailOf });
/** Team invitations send real emails: 10 a minute per person, then a 60 second wait. */
export const inviteLimiter = rateLimit({ name: "invite", max: 10, windowMs: 60_000, blockMs: 60_000, keyBy: (req) => req.user?.userId });
/** Safety net for everything else that writes: 120 a minute per address. */
export const writeLimiter = rateLimit({ name: "write", max: 120, windowMs: 60_000, blockMs: 30_000 });
