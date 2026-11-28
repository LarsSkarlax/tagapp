import { emptyData } from '../public/shared/inventory.js';

/** Einfacher Speicher im Arbeitsspeicher – nur für Tests. */
export class MemoryStore {
  constructor() { this.data = emptyData(); this.queue = Promise.resolve(); }
  async read() { await this.queue; return structuredClone(this.data); }
  transaction(fn) {
    const run = this.queue.then(async () => {
      const draft = structuredClone(this.data);
      const result = await fn(draft);
      draft.revision += 1;
      this.data = draft;
      return structuredClone(result);
    });
    this.queue = run.catch(() => {});
    return run;
  }
}
