import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { job } from "./job";
import type { ReloadFile } from "./reload-file";
import { Scheduler } from "./scheduler";

const host = globalThis as { __currentModuleFile?: ReloadFile };

/** Stands in for the dev server's per-file object: same instance across reloads. */
class FakeFile implements ReloadFile {
  private cleanups: (() => void)[] = [];

  public addCleanup(cleanup: () => void): void {
    this.cleanups.push(cleanup);
  }

  public load(run: () => void): void {
    host.__currentModuleFile = this;

    try {
      run();
    } finally {
      host.__currentModuleFile = undefined;
    }
  }

  public reload(run: () => void): void {
    const cleanups = this.cleanups;
    this.cleanups = [];

    for (const cleanup of cleanups) cleanup();

    this.load(run);
  }
}

const schedulers: Scheduler[] = [];

function createScheduler(): Scheduler {
  const scheduler = new Scheduler();
  schedulers.push(scheduler);

  return scheduler;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-05-11T10:00:00Z"));
});

afterEach(() => {
  for (const scheduler of schedulers.splice(0)) scheduler.stop();

  host.__currentModuleFile = undefined;
  vi.useRealTimers();
});

const noop = async () => {};

describe("Scheduler — hot reload", () => {
  it("keeps jobCount constant and runs the new callback", async () => {
    const scheduler = createScheduler();
    const file = new FakeFile();
    const first = vi.fn(async () => {});
    const latest = vi.fn(async () => {});
    const boot = (callback: () => Promise<void>) => () => {
      scheduler.newJob("demo", callback).everySecond();
      scheduler.start();
    };

    file.load(boot(first));
    await vi.advanceTimersByTimeAsync(2000);

    for (let i = 0; i < 4; i++) file.reload(boot(latest));

    const firstCalls = first.mock.calls.length;
    await vi.advanceTimersByTimeAsync(2000);

    expect(scheduler.jobCount).toBe(1);
    expect(first).toHaveBeenCalledTimes(firstCalls);
    expect(latest).toHaveBeenCalled();
  });

  it("keeps the schedule of a pinned job re-added to a running scheduler", async () => {
    const scheduler = createScheduler();
    const file = new FakeFile();
    const daily = vi.fn(async () => {});
    const cron = vi.fn(async () => {});
    const hourly = vi.fn(async () => {});
    const run = () => {
      scheduler.newJob("daily", daily).daily().at("03:00");
      scheduler.newJob("zoned", daily).daily().at("03:00").inTimezone("Africa/Cairo");
      scheduler.newJob("cron", cron).cron("0 3 * * *");
      scheduler.newJob("hourly", hourly).everyHour();
      scheduler.start();
    };

    file.load(run);
    await vi.advanceTimersByTimeAsync(3000);
    file.reload(run);
    await vi.advanceTimersByTimeAsync(3000);

    expect(daily).not.toHaveBeenCalled();
    expect(cron).not.toHaveBeenCalled();
    expect(scheduler.getJob("daily")!.nextRun!.toISOString()).toBe("2026-05-12T03:00:00.000Z");
    // A plain interval runs at start, and once more after each reload.
    expect(hourly).toHaveBeenCalledTimes(2);
  });

  it("replaces jobs added through addJobs, including two of the same name", () => {
    const scheduler = createScheduler();
    const file = new FakeFile();
    const run = () => {
      scheduler.addJobs([job("a", noop).everyMinute(), job("a", noop).everyMinute()]);
    };

    file.load(run);
    file.reload(run);

    expect(scheduler.jobCount).toBe(2);
  });

  it("keeps a job added by a cached module that is not re-run", async () => {
    const scheduler = createScheduler();
    const file = new FakeFile();
    const cached = vi.fn(async () => {});

    // Added while main.ts loads, by a module main.ts imports.
    file.load(() => {
      scheduler.newJob("cached", cached).everySecond();
      scheduler.start();
    });
    file.reload(() => scheduler.start());

    await vi.advanceTimersByTimeAsync(2000);

    expect(scheduler.jobCount).toBe(1);
    expect(cached).toHaveBeenCalled();
  });

  it("keeps two same-named jobs added without a reload", () => {
    const scheduler = createScheduler();

    new FakeFile().load(() => {
      scheduler.newJob("demo", noop).everyMinute();
      scheduler.newJob("demo", noop).everyMinute();
    });

    expect(scheduler.jobCount).toBe(2);
  });

  it("does not start the replacement while the replaced run is still going", async () => {
    const scheduler = createScheduler().runInParallel(true);
    const file = new FakeFile();
    let finish!: () => void;
    const slow = () => new Promise<void>((resolve) => (finish = resolve));
    const replacement = vi.fn(async () => {});

    file.load(() => {
      scheduler.newJob("demo", slow).everySecond();
      scheduler.start();
    });
    await vi.advanceTimersByTimeAsync(1000);

    file.reload(() => {
      scheduler.newJob("demo", replacement).everySecond();
      scheduler.start();
    });
    await vi.advanceTimersByTimeAsync(3000);

    expect(replacement).not.toHaveBeenCalled();

    let shutDown = false;
    const shutdown = scheduler.shutdown().then(() => (shutDown = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(shutDown).toBe(false);

    finish();
    await shutdown;
    expect(shutDown).toBe(true);
  });

  it("start() on a running scheduler still throws without a reload", () => {
    const scheduler = createScheduler();
    const file = new FakeFile();

    file.load(() => {
      scheduler.newJob("demo", noop).everyMinute();
      scheduler.start();

      expect(() => scheduler.start()).toThrow("already running");
    });

    expect(() => scheduler.start()).toThrow("already running");
  });

  it("start() throws on the second call within one reloaded run", () => {
    const scheduler = createScheduler();
    const file = new FakeFile();

    file.load(() => {
      scheduler.newJob("demo", noop).everyMinute();
      scheduler.start();
    });

    file.reload(() => {
      expect(() => scheduler.start()).not.toThrow();
      expect(() => scheduler.start()).toThrow("already running");
    });
  });

  it("stops the previous instance when the reloaded file starts a new one", () => {
    const file = new FakeFile();
    const instances: Scheduler[] = [];
    const run = () => {
      const scheduler = createScheduler();
      scheduler.newJob("demo", noop).everyMinute();
      scheduler.start();
      instances.push(scheduler);
    };

    file.load(run);
    file.reload(run);
    file.reload(run);

    expect(instances.map((scheduler) => scheduler.isRunning)).toEqual([false, false, true]);
  });

  it("keeps both schedulers a file starts running across a reload", () => {
    const first = createScheduler();
    const second = createScheduler();
    const file = new FakeFile();

    first.newJob("a", noop).everyMinute();
    second.newJob("b", noop).everyMinute();

    const run = () => {
      first.start();
      second.start();
    };

    file.load(run);
    file.reload(run);

    expect(first.isRunning).toBe(true);
    expect(second.isRunning).toBe(true);
  });
});

describe("Job.isDue — millisecond comparison", () => {
  it("turns true exactly at nextRun for a job with a timezone", () => {
    const subject = job("tz", noop).daily().at("15:00").inTimezone("Africa/Cairo");

    expect(subject.isDue()).toBe(false);

    subject.prepare();
    const boundary = subject.nextRun!.valueOf();

    vi.setSystemTime(boundary - 1);
    expect(subject.isDue()).toBe(false);

    vi.setSystemTime(boundary);
    expect(subject.isDue()).toBe(true);
  });
});
