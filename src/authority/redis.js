// A player's action log and its final scoreboard entry commit together. Redis
// serializes competing actions for that player without locking other couriers.
export function createRedisStore(redis) {
  async function many(keys) {
    if (!keys.length) return [];
    return (await redis.mGet(keys)).map((raw) => raw == null ? null : JSON.parse(raw));
  }
  return {
    async get(key) {
      const raw = await redis.get(key);
      return raw == null ? null : JSON.parse(raw);
    },
    many,
    page: (key, offset, size) => redis.zRange(key, offset, offset + size - 1),
    async after(key, cursor, size) {
      const min = cursor == null ? '-' : '(' + cursor;
      const rows = await redis.zRange(key, min, '+', { by: 'lex', limit: { offset: 0, count: size } });
      return rows.map(({member}) => member);
    },
    count: (key) => redis.zCard(key),
    async distribution(key) {
      const bins = await redis.hGetAll(key + ':counts');
      return Object.entries(bins ?? {}).flatMap(([points, n]) => Number(n) > 0
        ? [{ points: Number(points), count: Number(n) }] : []);
    },
    async atomic(keys, decide) {
      // Devvit transaction getters enqueue commands; ordinary reads AFTER WATCH
      // obtain the guarded values. A changed watched key invalidates EXEC.
      for (let attempt = 0; attempt < 6; attempt++) {
        const tx = await redis.watch(...keys);
        let queued = false;
        let executing = false;
        try {
          const update = decide(await many(keys));
          const writes = (update.set?.length ?? 0) + (update.del?.length ? 1 : 0)
            + (update.add?.length ?? 0) + (update.rem?.length ?? 0) + (update.adjust?.length ?? 0);
          if (!writes) {
            await tx.unwatch();
            return update.result;
          }
          await tx.multi();
          queued = true;
          if (update.del?.length) await tx.del(...update.del);
          for (const [key, value] of update.set ?? []) await tx.set(key, JSON.stringify(value));
          for (const [key, member, score] of update.add ?? []) await tx.zAdd(key, { member, score });
          for (const [key, member] of update.rem ?? []) await tx.zRem(key, [member]);
          for (const [key, points, amount] of update.adjust ?? []) {
            await tx.hIncrBy(key + ':counts', String(points), amount);
          }
          executing = true;
          const reply = await tx.exec();
          // Some transports encode an aborted EXEC as nil, others as an empty list.
          if (Array.isArray(reply) && reply.length === writes && reply.every(x => x != null)) return update.result;
          if (reply?.length && !(reply.length === 1 && reply[0] == null)) {
            throw new Error('Unexpected Redis transaction response');
          }
        } catch (error) {
          if (!executing) {
            try { await (queued ? tx.discard() : tx.unwatch()); } catch { /* preserve original error */ }
          }
          if (!executing || !/watch(ed)? key|transaction.{0,35}(conflict|abort)|\bABORTED\b/i.test(String(error))) throw error;
        }
      }
      throw Object.assign(new Error('Another request changed this shift. Retry to sync it.'), { status: 409 });
    },
  };
}
