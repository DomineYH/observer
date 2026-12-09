// The memory RunStore of the submit tests: keeps rows and derives `ranked` as the table does (#252).
import type { NewRun, RunStore } from '@server/runStore';

export interface MemoryStore extends RunStore {
  rows: NewRun[];
}

/** `tokens`: token → user id; `callsigns`: user id → callsign. */
export function memoryStore(tokens: Record<string, string>, callsigns: Record<string, string>): MemoryStore {
  const rows: NewRun[] = [];
  return {
    rows,
    userOf: async (token) => tokens[token] ?? null,
    callsignOf: async (userId) => callsigns[userId] ?? null,
    recentCount: async (userId, sinceMs) => rows.filter((r) => r.userId === userId && Date.parse(r.createdAt) >= sinceMs).length,
    async insert(run) {
      rows.push(run);
      const mode = run.record.mode;
      return { ranked: run.verified && run.dailyOk && (mode === 'standard' || mode === 'combat') };
    },
  };
}
