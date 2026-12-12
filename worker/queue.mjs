// In-memory FIFO job queue for the worker: one running job at a time, one job per App Store id.
// Pure (no I/O) so it can be unit tested.

export class JobQueue {
  constructor() {
    this.waiting = [];
    this.current = null;
  }

  /** Active job (queued or running) for this store id, if any. */
  find(storeId) {
    if (this.current?.storeId === storeId) return this.current;
    return this.waiting.find((j) => j.storeId === storeId) ?? null;
  }

  /**
   * Adds a job. If the same app is already queued or running, nothing new is queued:
   * the search id (and force flag, if not started yet) is merged into the existing job.
   * @returns {{ status: 'queued' | 'duplicate', job: object }}
   */
  enqueue({ storeId, searchId = null, force = false }) {
    const existing = this.find(storeId);
    if (existing) {
      if (searchId != null && !existing.searchIds.includes(searchId)) existing.searchIds.push(searchId);
      if (force && existing !== this.current) existing.force = true;
      return { status: 'duplicate', job: existing };
    }
    const job = { id: storeId, storeId, searchIds: searchId != null ? [searchId] : [], force: !!force };
    this.waiting.push(job);
    return { status: 'queued', job };
  }

  /** Starts the next job, unless one is already running. */
  next() {
    if (this.current || this.waiting.length === 0) return null;
    this.current = this.waiting.shift();
    return this.current;
  }

  /** Marks the running job as finished. */
  done() {
    this.current = null;
  }

  get size() {
    return this.waiting.length;
  }

  get runningId() {
    return this.current?.id ?? null;
  }
}
