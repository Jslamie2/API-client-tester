export const idleTimeoutMs = 20 * 60 * 1000;
export type SessionTiming = {
  expires: number;
  remainingMs: number;
  absoluteMs: number;
};
