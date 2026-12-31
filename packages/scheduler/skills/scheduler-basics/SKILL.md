---
name: scheduler-basics
description: "Start here for @warlock.js/scheduler recurring jobs, schedules, worker configuration, and job lifecycle."
---

# Schedule recurring jobs

In-process recurring job scheduler. Built on `dayjs`. Two primitives, factory-first API, type-safe events.

> This skill is the scheduler **map** — read it first, then load the specific skill for the task.

## The 2-primitive surface

```
Job          → the scheduled unit          (factory: `job(name, callback)`)
Scheduler    → the runtime / tick loop     (singleton: `scheduler` | class: `new Scheduler()`)
```

A `Job` carries the schedule (interval or cron), retry config, overlap rule, timezone, and the callback. A `Scheduler` owns the tick loop, the registered jobs, the one-at-a-time (default) or parallel execution mode, and emits lifecycle events. The exported `CronParser` is a utility for ad-hoc cron preview — not part of the scheduling flow.

## Install

```bash
npm install @warlock.js/scheduler
```

## Foundations

The 10 things that are true in every scheduler use:

1. **Factory-first.** `import { job, scheduler } from "@warlock.js/scheduler"`. Users do not call `new Job()` directly (it works, but `job()` is the documented surface).
2. **Default timezone is UTC.** `daily().at("09:00")` fires at 09:00 UTC, regardless of the server's clock. Pin a job to wall-clock with `.inTimezone("America/New_York")`. See the `pin-schedule-timezone` topic.
3. **Ticks never wait for jobs, and a job never overlaps itself.** A due job that is still running is skipped (`job:skip`). `preventOverlap()` is for jobs that ALSO get invoked outside the loop. See the `configure-retry-and-overlap` topic.
4. **Cron uses 5-field Vixie semantics.** When both `dayOfMonth` and `dayOfWeek` are restricted (neither is `*`), a date matches if EITHER constraint matches. Standard-cron compatible. See the `schedule-with-cron` topic.
5. **`nextRun` always advances after a run — success OR failure.** A permanently failing job re-fires on its next scheduled slot, not on every tick.
6. **Validation throws at definition time.** `every(0)`, `at("24:00")`, `on(32)`, `retry(-1)`, malformed cron — all throw immediately when you wire the job, not at runtime.
7. **`Job.run()` returns a `JobResult`, never throws.** Errors funnel into `result.error`. The scheduler emits `job:error` after all retries are exhausted.
8. **Jobs run one at a time by default.** Jobs that come due while one runs wait for it, then run in registration order (none is dropped); the tick keeps firing meanwhile. One long job therefore delays the others: use `runInParallel(true, n)` (cap default 10) when jobs are safe to run side by side.
9. **Tick interval is drift-compensated.** A tick that takes 200 ms is followed by an 800 ms delay so the cadence between tick _starts_ averages `tickInterval`, not `tickInterval + work-time`.

10. **Hot reload replaces jobs by name.** Under `warlock dev`, a job a reloaded file adds again takes the place of the one it added before (a run in progress finishes first; a plain interval such as `everyHour()` runs once right after the reload, `at()` and `cron()` jobs wait for their time), and `start()` may stay in the file. A renamed or deleted job keeps running until the dev server restarts. Outside a reload, same-named jobs both stay.

## 30-second example

```ts
import { scheduler, job } from "@warlock.js/scheduler";

scheduler.on("job:error", (name, error) => logger.error({ name, error }));

scheduler.addJob(
  job("nightly-cleanup", async () => {
    await db.deleteExpiredTokens();
  })
    .daily()
    .at("03:00")
    .inTimezone("America/New_York")
    .preventOverlap()
    .retry(3, 1000),
);

scheduler.start();

process.on("SIGTERM", async () => {
  await scheduler.shutdown(30_000);
  process.exit(0);
});
```

> Registering jobs alone runs nothing — you must call `scheduler.start()`. As a safety net, in development (`NODE_ENV !== "production"`) the scheduler logs a one-shot `console.warn` if jobs are registered but `start()` is never called.

## Run scheduled jobs inside a context

Use `scheduler.around(hook)` to wrap every callback execution — each retry attempt too — for example in an `AsyncLocalStorage` context:

```ts
scheduler.around((job, run) => storage.run({ job: job.name }, run));
```

- First registered hook is the outermost; `around` returns an unsubscribe function.
- A hook that never calls `run` skips the execution (`job:skip`, `result.skipped`); a hook that throws is treated as a callback error (retry/error path applies).

## Pick a skill

| If the task is about…                                                                                 | Load                                    |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Building schedules via `every*`/`daily`/`weekly`/`monthly`/`at`/`on`/`beginOf`/`endOf`                | the `schedule-fluently` topic           |
| Writing `.cron("…")` expressions, debugging DOM/DOW behavior, using `parseCron()` for preview         | the `schedule-with-cron` topic          |
| Configuring `.retry()` / exponential backoff, `.preventOverlap()`, understanding failure rescheduling | the `configure-retry-and-overlap` topic |
| Subscribing to scheduler events, reading `JobResult`, lifecycle, graceful shutdown                    | the `observe-scheduler` topic           |
| Per-job `.inTimezone()`, multi-region patterns, DST handling                                          | the `pin-schedule-timezone` topic       |

## When NOT to use this skill

- Jobs imported from `bullmq`, `agenda`, `node-cron`, etc. — those are different libraries.
- Long-running queue workers (consumer processes) — this is a scheduler, not a queue.
- One-off "run this at a specific date once" — currently not supported (on the backlog as `runAt()`).
- Multi-replica deployments needing leader election — also on the backlog (distributed locking).

## Package structure

```
@warlock.js/scheduler
  src/
    index.ts        — barrel: Scheduler, scheduler, Job, job, CronParser, parseCron, types
    scheduler.ts    — Scheduler class + default singleton
    job.ts          — Job class + job() factory
    cron-parser.ts  — CronParser class + parseCron() factory
    types.ts        — TimeType, Day, JobIntervals, JobResult, RetryConfig, SchedulerEvents
```
