import { describe, expect, it } from 'vitest';
import { JobQueue } from './queue.mjs';

describe('JobQueue', () => {
  it('runs jobs FIFO, one at a time', () => {
    const q = new JobQueue();
    q.enqueue({ storeId: '111', searchId: 1 });
    q.enqueue({ storeId: '222', searchId: 2 });
    expect(q.size).toBe(2);
    expect(q.next().storeId).toBe('111');
    expect(q.next()).toBeNull(); // one is running
    expect(q.runningId).toBe('111');
    expect(q.size).toBe(1);
    q.done();
    expect(q.next().storeId).toBe('222');
    q.done();
    expect(q.next()).toBeNull();
    expect(q.runningId).toBeNull();
  });

  it('dedupes the same app while queued and merges search ids', () => {
    const q = new JobQueue();
    expect(q.enqueue({ storeId: '111', searchId: 1 }).status).toBe('queued');
    const dup = q.enqueue({ storeId: '111', searchId: 2, force: true });
    expect(dup.status).toBe('duplicate');
    expect(q.size).toBe(1);
    expect(dup.job.searchIds).toEqual([1, 2]);
    expect(dup.job.force).toBe(true);
  });

  it('dedupes against the running job, and allows the app again once it is done', () => {
    const q = new JobQueue();
    q.enqueue({ storeId: '111', searchId: 1 });
    const running = q.next();
    const dup = q.enqueue({ storeId: '111', searchId: 3, force: true });
    expect(dup.status).toBe('duplicate');
    expect(q.size).toBe(0);
    expect(running.searchIds).toEqual([1, 3]);
    expect(running.force).toBe(false); // already started: force cannot change it
    q.done();
    expect(q.enqueue({ storeId: '111' }).status).toBe('queued');
  });

  it('ignores repeated search ids and null ones', () => {
    const q = new JobQueue();
    q.enqueue({ storeId: '111', searchId: 1 });
    q.enqueue({ storeId: '111', searchId: 1 });
    q.enqueue({ storeId: '111', searchId: null });
    expect(q.find('111').searchIds).toEqual([1]);
  });
});
