import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const ensureRedisConnected = vi.fn();
vi.mock("../../src/lib/redis.js", () => ({ ensureRedisConnected }));

const PREFIX = "collabspace:github-public:v1:";
const schema = z.object({ name: z.string() });
const value = { name: "widget" };

let cached: typeof import("../../src/cache/publicGithub.js").cachedPublicGithub;
let forget: typeof import("../../src/cache/publicGithub.js").forgetPublicGithub;

const store = new Map<string, string>();
const redis = { get: vi.fn(), set: vi.fn(), del: vi.fn() };
const load = vi.fn();

const get = (key = "repo:a/b", ttl = 60) => cached(key, ttl, schema, load);
const never = () => new Promise<never>(() => {});
const entry = (stored: unknown, expiresAt = Date.now() + 60_000) => JSON.stringify({ value: stored, expiresAt });
const withoutRedis = () => ensureRedisConnected.mockResolvedValue(null);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

// Fails at once, rather than by test timeout, when a deadline is missing.
async function settlesAfter<T>(pending: Promise<T>, ms: number) {
  const settled = vi.fn();
  void pending.then(settled, settled);
  await advance(ms - 1);
  expect(settled).not.toHaveBeenCalled();
  await advance(1);
  expect(settled).toHaveBeenCalled();
  return pending;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.resetModules();
  store.clear();
  redis.get.mockReset().mockImplementation(async (key: string) => store.get(key) ?? null);
  redis.set.mockReset().mockImplementation(async (key: string, text: string) => { store.set(key, text); return "OK"; });
  redis.del.mockReset().mockImplementation(async (key: string) => Number(store.delete(key)));
  ensureRedisConnected.mockReset().mockResolvedValue(redis);
  load.mockReset().mockResolvedValue({ value, cacheable: true });
  ({ cachedPublicGithub: cached, forgetPublicGithub: forget } = await import("../../src/cache/publicGithub.js"));
});

afterEach(() => { vi.useRealTimers(); });

describe("public GitHub cache", () => {
  it("returns a Redis hit without loading", async () => {
    store.set(`${PREFIX}repo:a/b`, entry(value));
    expect(await get()).toEqual(value);
    expect(load).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stores a loaded value in Redis with EX and keeps no memory copy", async () => {
    expect(await get()).toEqual(value);
    expect(redis.set).toHaveBeenCalledWith(`${PREFIX}repo:a/b`, entry(value), "EX", 60);
    expect(vi.getTimerCount()).toBe(0);
    store.clear();
    await get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("serves a memory hit without touching Redis", async () => {
    withoutRedis();
    await get();
    ensureRedisConnected.mockClear();
    expect(await get()).toEqual(value);
    expect(ensureRedisConnected).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("expires a memory entry at its TTL", async () => {
    withoutRedis();
    await get();
    await advance(59_999);
    await get();
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    await get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("ignores an expired entry that Redis still holds", async () => {
    store.set(`${PREFIX}repo:a/b`, entry({ name: "old" }, Date.now()));
    expect(await get()).toEqual(value);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["bad JSON", "{"],
    ["null", "null"],
    ["no expiry", JSON.stringify({ value })],
    ["wrong value shape", JSON.stringify({ value: { name: 1 }, expiresAt: 9e15 })],
  ])("treats %s in Redis as a miss", async (_label, text) => {
    store.set(`${PREFIX}repo:a/b`, text);
    expect(await get()).toEqual(value);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not store a value that is not cacheable", async () => {
    load.mockResolvedValue({ value, cacheable: false });
    expect(await get()).toEqual(value);
    expect(redis.set).not.toHaveBeenCalled();
    withoutRedis();
    await get();
    await get();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("passes a load error through unchanged and loads again next time", async () => {
    const failure = new Error("boom");
    load.mockRejectedValueOnce(failure);
    await expect(get()).rejects.toBe(failure);
    expect(redis.set).not.toHaveBeenCalled();
    expect(await get()).toEqual(value);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("lowercases the key", async () => {
    await get("repo:Acme/Widget");
    await get("repo:acme/WIDGET");
    expect(load).toHaveBeenCalledTimes(1);
    expect([...store.keys()]).toEqual([`${PREFIX}repo:acme/widget`]);
    await forget("repo:ACME/widget");
    expect(store.size).toBe(0);
  });

  it("shares one lookup, load and store between concurrent calls", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => get()));
    expect(results).toEqual(Array(20).fill(value));
    expect(load).toHaveBeenCalledTimes(1);
    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["is unavailable", () => withoutRedis()],
    ["cannot connect", () => ensureRedisConnected.mockRejectedValue(new Error("down"))],
    ["rejects set", () => redis.set.mockRejectedValue(new Error("readonly"))],
  ])("falls back to memory when Redis %s", async (_label, arrange) => {
    arrange();
    expect(await get()).toEqual(value);
    expect(await get()).toEqual(value);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("loads when get rejects", async () => {
    redis.get.mockRejectedValue(new Error("down"));
    expect(await get()).toEqual(value);
    expect(redis.set).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["connect", () => ensureRedisConnected.mockImplementationOnce(never)],
    ["get", () => redis.get.mockImplementation(never)],
  ])("gives up on a lookup after 250 ms when %s never settles", async (_label, arrange) => {
    arrange();
    expect(await settlesAfter(get(), 250)).toEqual(value);
  });

  it("gives up on a set after 250 ms and keeps the value in memory", async () => {
    redis.set.mockImplementation(never);
    expect(await settlesAfter(get(), 250)).toEqual(value);
    expect(await get()).toEqual(value);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("leaves no unhandled rejection when Redis fails after the deadline", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const late = () => new Promise((_resolve, reject) => { setTimeout(reject, 1_000, new Error("late")); });
    redis.get.mockImplementation(late);
    redis.set.mockImplementation(late);
    const pending = get();
    await advance(2_000);
    await new Promise((resolve) => setImmediate(resolve));
    process.off("unhandledRejection", unhandled);
    expect(await pending).toEqual(value);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("holds 200 memory entries and evicts the oldest first", async () => {
    withoutRedis();
    for (let i = 0; i <= 200; i++) await get(`repo:a/${i}`);
    load.mockClear();
    await get("repo:a/1");
    expect(load).not.toHaveBeenCalled();
    await get("repo:a/0");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("counts a rewritten entry as newest", async () => {
    withoutRedis();
    await get("repo:a/0", 1);
    for (let i = 1; i < 200; i++) await get(`repo:a/${i}`);
    await advance(1_000);
    await get("repo:a/0");
    await get("repo:a/200");
    load.mockClear();
    await get("repo:a/0");
    expect(load).not.toHaveBeenCalled();
  });

  it.each([
    ["Redis", () => {}],
    ["memory", () => withoutRedis()],
  ])("loads again after forget (%s)", async (_label, arrange) => {
    arrange();
    await get();
    await forget("repo:a/b");
    await get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["Redis", () => {}],
    ["memory", () => withoutRedis()],
  ])("does not join or store a load that began before forget (%s)", async (_label, arrange) => {
    arrange();
    const older = deferred<unknown>();
    const newer = deferred<unknown>();
    load.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const first = get();
    await advance(0);
    await forget("repo:a/b");
    const second = get();
    await advance(0);
    expect(load).toHaveBeenCalledTimes(2);

    older.resolve({ value: { name: "old" }, cacheable: true });
    expect(await first).toEqual({ name: "old" });
    expect(redis.set).not.toHaveBeenCalled();
    const third = get(); // must still join the newer load

    newer.resolve({ value, cacheable: true });
    expect(await second).toEqual(value);
    expect(await third).toEqual(value);
    expect(await get()).toEqual(value);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not store in memory when forget arrives during a slow set", async () => {
    redis.set.mockImplementation(never);
    const first = get();
    await advance(0);
    await forget("repo:a/b");
    await advance(250);
    await first;
    withoutRedis();
    await get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not send a set that was still waiting for a connection at forget", async () => {
    const connection = deferred<typeof redis>();
    ensureRedisConnected.mockResolvedValueOnce(redis).mockReturnValueOnce(connection.promise);
    const first = get();
    await advance(0);
    await forget("repo:a/b");
    connection.resolve(redis);
    await first;
    expect(redis.set).not.toHaveBeenCalled();
  });

  it("forgets the memory entry when del rejects", async () => {
    withoutRedis();
    await get();
    ensureRedisConnected.mockResolvedValue(redis);
    redis.del.mockRejectedValue(new Error("down"));
    await expect(forget("repo:a/b")).resolves.toBeUndefined();
    await get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("gives up on a del after 250 ms", async () => {
    redis.del.mockImplementation(never);
    await expect(settlesAfter(forget("repo:a/b"), 250)).resolves.toBeUndefined();
  });
});
