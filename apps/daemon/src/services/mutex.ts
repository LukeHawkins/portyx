/**
 * A promise-chain mutex: serializes async critical sections in call order, so a
 * read-modify-write against shared in-memory state (the config cache, the icon
 * index) can't interleave with another and last-writer-wins away the first's
 * change. Each call runs only after the previous one settles — and a rejection
 * doesn't wedge the chain, so a failed section still releases the lock.
 */
export type Mutex = <T>(fn: () => Promise<T>) => Promise<T>;

export function createMutex(): Mutex {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    // Keep the chain alive regardless of this section's outcome.
    tail = run.then(
      () => {},
      () => {},
    );
    return run;
  };
}
