import { describe, expect, it } from "vitest";

import { authHref, safeReturnPath } from "@/lib/auth-links";
import { chooseHomePath, getChallengePhase, phaseBoardRow, phaseLabel } from "@/lib/challenge-phase";
import { formatDateRange } from "@/lib/date-only";

const march = { startDate: "2027-03-01", endDate: "2027-03-30" };

describe("challenge phase", () => {
  it.each([
    ["2026-12-21", "70 DAYS", "70 days to go"],
    ["2026-11-01", "120DAYS", "120 days to go"],
    ["2027-02-28", " 1 DAY ", "Starts tomorrow"],
    ["2027-03-01", "DAY   1", "Day 1 of 30"],
    ["2027-03-30", "DAY  30", "Day 30 of 30"],
    ["2027-03-31", " FINAL ", "Finished"],
  ])("on %s shows %s", (today, row, label) => {
    const phase = getChallengePhase(march, today);
    expect(phaseBoardRow(phase)).toBe(row);
    expect(phaseBoardRow(phase)).toHaveLength(7);
    expect(phaseLabel(phase)).toBe(label);
  });
});

describe("chooseHomePath", () => {
  const past = { id: "past", startDate: "2026-03-01", endDate: "2026-03-30" };
  const next = { id: "next", ...march };

  it("prefers the running challenge, then the next joined one", () => {
    expect(chooseHomePath([next, past], next, "2026-03-30")).toBe("/challenges/past/dashboard");
    expect(chooseHomePath([next, past], null, "2026-12-21")).toBe("/challenges/next/dashboard");
  });

  it("offers the featured challenge to people who haven't joined it", () => {
    expect(chooseHomePath([past], next, "2026-12-21")).toBe("/challenges/next");
  });

  it("falls back to the latest finished challenge, then the list", () => {
    expect(chooseHomePath([past], null, "2026-12-21")).toBe("/challenges/past/dashboard");
    expect(chooseHomePath([], null, "2026-12-21")).toBe("/challenges");
  });
});

describe("return addresses", () => {
  it("keeps paths on this site", () => {
    expect(safeReturnPath("/challenges/a/invite/b?x=1")).toBe("/challenges/a/invite/b?x=1");
    expect(authHref("/sign-up", "/challenges/a")).toBe("/sign-up?redirect_url=%2Fchallenges%2Fa");
    expect(authHref("/sign-in")).toBe("/sign-in");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "", null])(
    "ignores %j",
    (value) => expect(safeReturnPath(value)).toBe("/"),
  );
});

it("formats date ranges", () => {
  expect(formatDateRange("2027-03-01", "2027-03-30")).toBe("March 1 to 30, 2027");
  expect(formatDateRange("2027-02-15", "2027-03-15")).toBe("February 15 to March 15, 2027");
  expect(formatDateRange("2026-12-15", "2027-01-15")).toBe("December 15, 2026 to January 15, 2027");
});
