import { describe, expect, it } from "vitest";

import {
  formatCount,
  formatHour,
  formatLeadTime,
  formatRate,
  niceTicks,
} from "./format";

describe("niceTicks", () => {
  it("steps by 1, 2 or 5 times a power of ten, up past the maximum", () => {
    expect(niceTicks(64)).toEqual([0, 20, 40, 60, 80]);
    expect(niceTicks(100)).toEqual([0, 50, 100]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(1240)).toEqual([0, 500, 1000, 1500]);
  });

  it("never makes a fractional step for small counts", () => {
    expect(niceTicks(1)).toEqual([0, 1]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
  });

  it("has only zero when there is nothing to show", () => {
    expect(niceTicks(0)).toEqual([0]);
    expect(niceTicks(Number.NaN)).toEqual([0]);
  });
});

describe("formatting", () => {
  it("separates thousands", () => {
    expect(formatCount(1284)).toBe("1,284");
    expect(formatCount(0)).toBe("0");
  });

  it("gives small rates a decimal and large ones none", () => {
    expect(formatRate(0)).toBe("0%");
    expect(formatRate(0.075)).toBe("7.5%");
    expect(formatRate(1 / 3)).toBe("33%");
    expect(formatRate(1)).toBe("100%");
  });

  it("picks the unit that reads best for a lead time", () => {
    expect(formatLeadTime(45)).toBe("45 min");
    expect(formatLeadTime(60)).toBe("1 hour");
    expect(formatLeadTime(32 * 60)).toBe("32 hours");
    expect(formatLeadTime(48 * 60)).toBe("2 days");
    expect(formatLeadTime(44 * 60 + 24 * 60 * 2)).toBe("3.8 days");
    expect(formatLeadTime(24 * 60 * 1)).toBe("24 hours");
  });

  it("writes hours on a 12-hour clock", () => {
    expect(formatHour(0)).toBe("12 am");
    expect(formatHour(11)).toBe("11 am");
    expect(formatHour(12)).toBe("12 pm");
    expect(formatHour(19)).toBe("7 pm");
  });
});
