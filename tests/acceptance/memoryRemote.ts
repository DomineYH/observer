// A Remote held in memory (#256 §2): the real 계정·기록 보관소 run against it without keys or a network.
import type { Post } from '@adapters/supabase/records';
import type { Remote } from '@adapters/supabase/remote';

type Method = keyof Remote | 'post';

/** The fake and its state, which a test sets and reads directly. */
export function memoryRemote() {
  const m = {
    /** The signed-in user; null: no session. */
    session: null as string | null,
    /** userId → callsign, as profiles. */
    profiles: new Map<string, unknown>(),
    /** What runs() gives, newest first. */
    runs: [] as unknown[],
    /** What board() gives, and what it was last asked. */
    boardRows: [] as unknown[],
    boardAsked: [] as unknown[],
    /** POST /api/submit-run's answer instead of the stand-in server's. */
    answer: null as { status: number; body?: unknown } | null,
    /** Callsigns the table's check refuses. */
    refused: new Set<string>(),
    /** Methods that throw. */
    failing: new Set<Method>(),
    /** Methods that answer only after this many ms; a signal that aborts first fails them, as fetch does. */
    delayMs: {} as Partial<Record<Method, number>>,
    /** The requests made, in order (userId and token read the local session: not requests). */
    calls: [] as string[],
    users: 0,
  };
  async function step(name: Method, signal?: AbortSignal) {
    if (name !== 'userId' && name !== 'token') m.calls.push(name);
    const ms = m.delayMs[name];
    if (ms !== undefined) await new Promise((r) => setTimeout(r, ms));
    signal?.throwIfAborted();
    if (m.failing.has(name)) throw new Error(`${name}: 실패`);
  }
  const remote: Remote = {
    async userId() {
      await step('userId');
      return m.session;
    },
    async signIn() {
      await step('signIn');
      m.session = `user-${++m.users}`;
      return m.session;
    },
    async token() {
      await step('token');
      return m.session && `token-${m.session}`;
    },
    async callsign(userId) {
      await step('callsign');
      return m.profiles.get(userId) ?? null;
    },
    async setCallsign(userId, callsign, signal) {
      await step('setCallsign', signal);
      if (m.refused.has(callsign)) return 'refused';
      for (const [id, c] of m.profiles) if (id !== userId && String(c).toLowerCase() === callsign.toLowerCase()) return 'taken';
      m.profiles.set(userId, callsign);
      return 'ok';
    },
    async board(...asked) {
      await step('board');
      m.boardAsked = asked;
      return m.boardRows;
    },
    async runs(limit) {
      await step('runs');
      return m.runs.slice(0, limit);
    },
  };
  /** The submit function's stand-in: keeps the run as verified and answers with the kept row. */
  const post: Post = async (body, token) => {
    await step('post');
    const reply = (status: number, b?: unknown) => ({ ok: status >= 200 && status < 300, json: async () => b });
    if (m.answer) return reply(m.answer.status, m.answer.body);
    if (!m.session || token !== `token-${m.session}`) return reply(401);
    const callsign = m.profiles.get(m.session);
    if (callsign === undefined) return reply(403);
    const s = JSON.parse(body);
    delete s.replay.inputs;
    const row = {
      callsign, record: s.record, missions: s.missions, replay: s.replay, createdAt: new Date().toISOString(),
      ranked: s.record.seedKind === 'daily' && s.record.mode !== 'training', dailyOk: s.record.seedKind === 'daily', unverifiedWhy: null,
    };
    m.runs.unshift(row);
    return reply(200, row);
  };
  return Object.assign(m, { remote, post });
}
