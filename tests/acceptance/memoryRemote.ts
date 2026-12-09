// A Remote held in memory (#256 §2): the real 계정·기록 보관소 run against it without keys or a network.
import type { Remote } from '@adapters/supabase/remote';

type Method = keyof Remote;

/** The fake and its state, which a test sets and reads directly. */
export function memoryRemote() {
  const m = {
    /** The signed-in user; null: no session. */
    session: null as string | null,
    /** userId → callsign, as profiles. */
    profiles: new Map<string, unknown>(),
    /** What runs() gives, newest first. */
    runs: [] as unknown[],
    /** What board() gives. */
    boardRows: [] as unknown[],
    /** Callsigns the table's check refuses. */
    refused: new Set<string>(),
    /** Methods that throw. */
    failing: new Set<Method>(),
    /** Methods that answer only after this many ms. */
    delayMs: {} as Partial<Record<Method, number>>,
    /** The requests made, in order (userId and token read the local session: not requests). */
    calls: [] as string[],
    users: 0,
  };
  async function step(name: Method) {
    if (name !== 'userId' && name !== 'token') m.calls.push(name);
    const ms = m.delayMs[name];
    if (ms !== undefined) await new Promise((r) => setTimeout(r, ms));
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
    async setCallsign(userId, callsign) {
      await step('setCallsign');
      if (m.refused.has(callsign)) return 'refused';
      for (const [id, c] of m.profiles) if (id !== userId && String(c).toLowerCase() === callsign.toLowerCase()) return 'taken';
      m.profiles.set(userId, callsign);
      return 'ok';
    },
    async board() {
      await step('board');
      return m.boardRows;
    },
    async runs(limit) {
      await step('runs');
      return m.runs.slice(0, limit);
    },
  };
  return Object.assign(m, { remote });
}
