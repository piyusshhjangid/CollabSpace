import type { Redis } from "ioredis";
import { z } from "zod";
import { ensureRedisConnected } from "../lib/redis.js";

const PREFIX = "collabspace:github-public:v1:";
const REDIS_DEADLINE_MS = 250;
const MEMORY_LIMIT = 200;

const envelope = z.object({ value: z.unknown(), expiresAt: z.number() });
const memory = new Map<string, string>();
const inflight = new Map<string, Promise<unknown>>();

const cacheKey = (key: string) => PREFIX + key.toLowerCase();

// A stalled Redis still reports "ready" and never answers, so each call needs its own deadline.
async function withRedis<T>(command: (redis: Redis) => Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      ensureRedisConnected().then((redis) => (redis ? command(redis) : null)),
      new Promise<null>((resolve) => { timer = setTimeout(resolve, REDIS_DEADLINE_MS, null); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function read<T>(text: string | null | undefined, schema: z.ZodType<T>) {
  if (!text) return undefined;
  try {
    const entry = envelope.parse(JSON.parse(text));
    return entry.expiresAt > Date.now() ? schema.safeParse(entry.value) : undefined;
  } catch {
    return undefined;
  }
}

function remember(key: string, text: string) {
  memory.delete(key); // a rewrite must count as newest
  memory.set(key, text);
  if (memory.size > MEMORY_LIMIT) memory.delete(memory.keys().next().value!);
}

export async function cachedPublicGithub<T>(key: string, ttlSeconds: number, schema: z.ZodType<T>, load: () => Promise<{ value: T; cacheable: boolean }>): Promise<T> {
  const fullKey = cacheKey(key);
  const local = read(memory.get(fullKey), schema);
  if (local?.success) return local.data;
  const pending = inflight.get(fullKey);
  if (pending) return pending as Promise<T>;

  // False once settled or forgotten: a late or outdated load must not store anything.
  const isCurrent = () => inflight.get(fullKey) === promise;
  const promise: Promise<T> = (async () => {
    const remote = read(await withRedis((redis) => redis.get(fullKey)), schema);
    if (remote?.success) return remote.data;
    const { value, cacheable } = await load();
    if (!cacheable) return value;
    // The expiry travels with the value so a delayed SET cannot extend its life.
    const text = JSON.stringify({ value, expiresAt: Date.now() + ttlSeconds * 1000 });
    const stored = await withRedis(async (redis) => (isCurrent() ? redis.set(fullKey, text, "EX", ttlSeconds) : null));
    if (!stored && isCurrent()) remember(fullKey, text);
    return value;
  })().finally(() => { if (isCurrent()) inflight.delete(fullKey); });
  inflight.set(fullKey, promise);
  return promise;
}

export async function forgetPublicGithub(key: string): Promise<void> {
  const fullKey = cacheKey(key);
  inflight.delete(fullKey);
  memory.delete(fullKey);
  // shortcut: a del lost while Redis is unreachable leaves the old entry until its TTL.
  await withRedis((redis) => redis.del(fullKey));
}
