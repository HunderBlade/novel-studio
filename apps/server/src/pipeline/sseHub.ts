import type { ServerResponse } from 'node:http';
import type { SSEEventPayload } from '@novel-studio/shared';

export class SseHub {
  private readonly listeners = new Map<string, Set<ServerResponse>>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.listeners.values()) {
        for (const res of clients) {
          if (!res.writableEnded) {
            res.write(': ping\n\n');
          }
        }
      }
    }, 15000);
    this.heartbeatTimer.unref?.();
  }

  subscribe(runId: string, res: ServerResponse): () => void {
    let set = this.listeners.get(runId);
    if (!set) {
      set = new Set();
      this.listeners.set(runId, set);
    }
    set.add(res);

    return () => {
      const current = this.listeners.get(runId);
      if (!current) return;
      current.delete(res);
      if (current.size === 0) {
        this.listeners.delete(runId);
      }
    };
  }

  publish(runId: string, payload: SSEEventPayload): void {
    const clients = this.listeners.get(runId);
    if (!clients || clients.size === 0) return;
    const frame = `event: ${payload.event}\ndata: ${JSON.stringify(payload.data)}\n\n`;
    for (const res of clients) {
      if (!res.writableEnded) {
        res.write(frame);
      }
    }
  }

  closeAll(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const clients of this.listeners.values()) {
      for (const res of clients) {
        if (!res.writableEnded) {
          res.end();
        }
      }
    }
    this.listeners.clear();
  }
}
