// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CronDefinition } from "../types";
import { handleCronAlarm, scheduleNextAlarm } from "./cron";

const cron = (schedule: string): CronDefinition => ({
  schedule,
  handler: async () => {},
});

const crons = {
  hourly: cron("0 * * * *"),
  fivePastMidnight: cron("5 0 * * *"),
};

const now = new Date("2026-01-01T00:00:00Z");
const at = (iso: string) => Date.parse(iso);

afterEach(() => {
  vi.useRealTimers();
});

describe("scheduleNextAlarm", () => {
  it("schedules the soonest next run across all crons", async () => {
    const setAlarm = vi.fn(async () => {});

    await scheduleNextAlarm(crons, setAlarm, now);

    expect(setAlarm).toHaveBeenCalledTimes(1);
    expect(setAlarm).toHaveBeenCalledWith(at("2026-01-01T00:05:00Z"));
  });

  it("does not replace an existing earlier alarm", async () => {
    const setAlarm = vi.fn(async () => {});

    await scheduleNextAlarm(crons, setAlarm, now, at("2026-01-01T00:01:00Z"));

    expect(setAlarm).not.toHaveBeenCalled();
  });

  it("does not replace an overdue alarm", async () => {
    const setAlarm = vi.fn(async () => {});

    await scheduleNextAlarm(crons, setAlarm, now, at("2025-12-31T23:59:00Z"));

    expect(setAlarm).not.toHaveBeenCalled();
  });

  it("replaces an existing later alarm", async () => {
    const setAlarm = vi.fn(async () => {});

    await scheduleNextAlarm(crons, setAlarm, now, at("2026-01-01T00:10:00Z"));

    expect(setAlarm).toHaveBeenCalledWith(at("2026-01-01T00:05:00Z"));
  });

  it("deletes a stale alarm when there are no crons", async () => {
    const setAlarm = vi.fn(async () => {});
    const deleteAlarm = vi.fn(async () => {});

    await scheduleNextAlarm({}, setAlarm, now, at("2026-01-01T00:05:00Z"), deleteAlarm);

    expect(setAlarm).not.toHaveBeenCalled();
    expect(deleteAlarm).toHaveBeenCalledTimes(1);
  });
});

describe("handleCronAlarm", () => {
  it("schedules the next alarm before running a long handler", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const events: string[] = [];
    const setAlarm = vi.fn(async () => {
      events.push("alarm");
    });

    const execute = vi.fn(async (name: string) => {
      events.push(`execute:${name}`);
      // Simulate a handler that runs past the next cron's scheduled time.
      vi.setSystemTime(new Date("2026-01-01T00:10:00Z"));
    });

    await handleCronAlarm(crons, setAlarm, {}, {}, new Map(), new Map(), () => {}, execute as any);

    expect(events).toEqual(["alarm", "execute:hourly"]);
    expect(setAlarm).toHaveBeenCalledWith(at("2026-01-01T00:05:00Z"));
  });
});
