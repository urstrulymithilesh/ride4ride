import { describe, expect, it } from "vitest";
import {
  abbreviateStreet,
  formatActiveAgo,
  formatAge,
  formatDistance,
  formatMiles,
  formatDob,
  formatJoined,
  formatPlace,
  formatRideWhen,
} from "@/lib/utils/format";
import {
  addDays,
  formatMonthDay,
  todayInZone,
  timezoneForState,
} from "@/lib/pickup-tz";

describe("formatDistance", () => {
  it("returns null for null/undefined", () => {
    expect(formatDistance(null)).toBeNull();
    expect(formatDistance(undefined)).toBeNull();
  });

  it("shows one decimal under 10 miles", () => {
    // 3218m ≈ 2.0 mi
    expect(formatDistance(3218)).toBe("2.0 mi");
  });

  it("rounds to whole miles at 10+", () => {
    // 92000m ≈ 57.2 mi
    expect(formatDistance(92000)).toBe("57 mi");
  });
});

describe("formatMiles", () => {
  it("uses the singular only for exactly one mile", () => {
    // 1609m ≈ 1.0 mi
    expect(formatMiles(1609)).toBe("1 mile");
  });

  it("keeps 11/21/31-mile distances plural (regression: suffix match)", () => {
    // 17703m ≈ 11 mi, 33796m ≈ 21 mi — both end in "1 mi" as strings.
    expect(formatMiles(17703)).toBe("11 miles");
    expect(formatMiles(33796)).toBe("21 miles");
  });

  it("pluralizes fractional miles", () => {
    // 1931m ≈ 1.2 mi
    expect(formatMiles(1931)).toBe("1.2 miles");
  });
});

describe("formatPlace", () => {
  it("joins city and state", () => {
    expect(formatPlace("Riverside", "CA")).toBe("Riverside, CA");
  });

  it("appends zip when present", () => {
    expect(formatPlace("Riverside", "CA", "92521")).toBe("Riverside, CA 92521");
  });
});

describe("abbreviateStreet", () => {
  it("shortens trailing suffixes", () => {
    expect(abbreviateStreet("Newberry Court")).toBe("Newberry Ct");
    expect(abbreviateStreet("East New York Street")).toBe("East New York St");
    expect(abbreviateStreet("Bromley Lane")).toBe("Bromley Ln");
    expect(abbreviateStreet("Station Boulevard")).toBe("Station Blvd");
    expect(abbreviateStreet("Modaff Road")).toBe("Modaff Rd");
    expect(abbreviateStreet("Royal Saint George Drive")).toBe(
      "Royal Saint George Dr",
    );
  });
  it("leaves names and nulls alone", () => {
    expect(abbreviateStreet("Main")).toBe("Main");
    expect(abbreviateStreet("Park Glen")).toBe("Park Glen");
    expect(abbreviateStreet(null)).toBeNull();
  });
});

describe("profile header", () => {
  it("computes whole-year ages", () => {
    const now = new Date("2026-11-19T12:00:00Z");
    expect(formatAge("2002-11-19", now)).toBe(24);
    expect(formatAge("2002-11-20", now)).toBe(23);
    expect(formatAge(null, now)).toBeNull();
    expect(formatAge("not-a-date", now)).toBeNull();
  });
  it("renders joined month", () => {
    expect(formatJoined("2026-11-02T10:00:00Z")).toBe("Nov 2026");
    expect(formatJoined("garbage")).toBe("");
  });
  it("renders date of birth as day Mon year (DobPicker style)", () => {
    expect(formatDob("2002-01-05")).toBe("5 Jan 2002");
    expect(formatDob("2002-11-19")).toBe("19 Nov 2002");
    expect(formatDob(null)).toBe("—");
    expect(formatDob("not-a-date")).toBe("—");
    expect(formatDob("2002-13-40")).toBe("—");
  });
  it("renders compact activity recency", () => {
    const now = new Date("2026-11-19T12:00:00Z").getTime();
    expect(
      formatActiveAgo(new Date(now - 30 * 1000).toISOString(), now),
    ).toBe("just now");
    expect(
      formatActiveAgo(new Date(now - 55 * 60000).toISOString(), now),
    ).toBe("55m");
    expect(
      formatActiveAgo(new Date(now - 60 * 60000).toISOString(), now),
    ).toBe("1h");
    expect(
      formatActiveAgo(new Date(now - 5 * 86400000).toISOString(), now),
    ).toBe("5d");
    expect(
      formatActiveAgo(new Date(now - 8 * 86400000).toISOString(), now),
    ).toBeNull();
    expect(
      formatActiveAgo(new Date(now - 40 * 86400000).toISOString(), now),
    ).toBeNull();
    expect(formatActiveAgo(null, now)).toBeNull();
  });
});

describe("formatRideWhen", () => {
  it("labels dateless and past rides today", () => {
    expect(formatRideWhen(null, "IL")).toBe("Today");
    expect(formatRideWhen("2020-01-01", "IL")).toBe("Today");
  });

  it("labels tomorrow and later dates", () => {
    const today = todayInZone(timezoneForState("IL"));
    expect(formatRideWhen(addDays(today, 1), "IL")).toBe("Tomorrow");
    expect(formatRideWhen(addDays(today, 5), "IL")).toBe(
      formatMonthDay(addDays(today, 5)),
    );
  });
});
