export const idleTimeoutMs = 10 * 60 * 1000;
export type SessionTiming = {
  expires: number;
  remainingMs: number;
  absoluteMs: number;
};
