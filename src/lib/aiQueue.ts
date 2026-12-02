// Global concurrency limiter for Auto Browse steps so 100+ devices
// never saturate browser HTTP connection pools or overwhelm the server.

const MAX_CONCURRENT_AI_STEPS = 6;

interface QueuedTask<T> {
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
  isCancelled: () => boolean;
}

let inFlight = 0;
const priorityQueue: Array<QueuedTask<unknown>> = [];
const normalQueue: Array<QueuedTask<unknown>> = [];

function dequeueNext(): QueuedTask<unknown> | undefined {
  return priorityQueue.length > 0 ? priorityQueue.shift() : normalQueue.shift();
}

function pumpQueue(): void {
  while (inFlight < MAX_CONCURRENT_AI_STEPS && (priorityQueue.length > 0 || normalQueue.length > 0)) {
    const next = dequeueNext();
    if (!next) break;
    if (next.isCancelled()) {
      next.reject(new Error('Cancelled'));
      continue;
    }
    inFlight += 1;
    next
      .run()
      .then((res) => next.resolve(res))
      .catch((err) => next.reject(err))
      .finally(() => {
        inFlight = Math.max(0, inFlight - 1);
        pumpQueue();
      });
  }
}

export function enqueueAiBrowseStep<T>(
  run: () => Promise<T>,
  isCancelled: () => boolean,
  priority = false
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const task: QueuedTask<unknown> = {
      run,
      resolve: resolve as (value: unknown) => void,
      reject,
      isCancelled,
    };
    if (priority) {
      priorityQueue.push(task);
    } else {
      normalQueue.push(task);
    }
    pumpQueue();
  });
}
