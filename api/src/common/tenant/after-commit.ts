import { AsyncLocalStorage } from 'node:async_hooks';

type Task = () => void;
const queue = new AsyncLocalStorage<Task[]>();

/**
 * Work that must happen only once the request's transaction has COMMITTED —
 * sending a welcome email, a text message — and must never hold that
 * transaction open while it waits on someone else's server.
 *
 * TenantTransactionInterceptor wraps every authenticated request in
 * AfterCommit.run(); anything registered with AfterCommit.add() during the
 * request runs after a successful commit and is dropped on a rollback (no
 * credentials mailed for an account that was never created). Outside a
 * request (a job, a script) it simply runs on the next tick.
 *
 * Why not typeorm-transactional's runOnTransactionCommit: under this app's
 * nesting its commit hook never fired, and the welcome email silently
 * stopped going out.
 */
export const AfterCommit = {
  async run<T>(fn: () => Promise<T>): Promise<T> {
    const tasks: Task[] = [];
    const result = await queue.run(tasks, fn);
    for (const t of tasks) {
      setImmediate(() => {
        try { t(); } catch (e) {
          // eslint-disable-next-line no-console
          console.error('[AFTER_COMMIT] task failed:', (e as Error)?.message ?? e);
        }
      });
    }
    return result;
  },

  /** Inside a request (its commit will run the queued tasks)? */
  active(): boolean {
    return !!queue.getStore();
  },

  add(task: Task): void {
    const tasks = queue.getStore();
    if (tasks) tasks.push(task);
    else setImmediate(task);
  },
};
