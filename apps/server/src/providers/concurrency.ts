import { ProviderError } from './errors.js';

class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private limit: number) {}

  setLimit(limit: number): void {
    this.limit = Math.max(1, limit);
    this.drain();
  }

  private drain(): void {
    while (this.active < this.limit && this.queue.length > 0) {
      const next = this.queue.shift();
      next?.();
    }
  }

  async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      throw new ProviderError('PROVIDER_ABORTED');
    }
    if (this.active >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const onAcquire = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        const onAbort = () => {
          const idx = this.queue.indexOf(onAcquire);
          if (idx !== -1) this.queue.splice(idx, 1);
          reject(new ProviderError('PROVIDER_ABORTED'));
        };
        this.queue.push(onAcquire);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.drain();
    }
  }
}

export class ProviderConcurrencyManager {
  private readonly semaphores = new Map<string, Semaphore>();

  run<T>(
    providerConfigId: string,
    limit: number,
    fn: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    let sem = this.semaphores.get(providerConfigId);
    if (!sem) {
      sem = new Semaphore(limit);
      this.semaphores.set(providerConfigId, sem);
    } else {
      sem.setLimit(limit);
    }
    return sem.run(fn, signal);
  }
}
