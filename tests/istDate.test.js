import test from "node:test";
import assert from "node:assert/strict";
import {
  getIstDayBoundsUtc,
  getIstMonthBoundsUtc,
  getIstRangeBoundsUtc,
  toIstDateString,
} from "../src/lib/istDate.js";
import { filterRecordsByUtcBounds } from "../src/lib/archiveService.js";

test("6. IST day boundaries for 25 December 2026 match exact UTC specification", () => {
  const bounds = getIstDayBoundsUtc("2026-12-25");
  assert.ok(bounds);
  assert.equal(bounds.startUtc, "2026-12-24T18:30:00.000Z");
  assert.equal(bounds.endUtc, "2026-12-25T18:30:00.000Z");

  // Just before midnight IST (still 24 Dec 2026 IST)
  assert.equal(toIstDateString("2026-12-24T18:29:59Z"), "2026-12-24");
  // Exact midnight IST (start of 25 Dec 2026 IST)
  assert.equal(toIstDateString("2026-12-24T18:30:00Z"), "2026-12-25");
  // Just before end of 25 Dec 2026 IST
  assert.equal(toIstDateString("2026-12-25T18:29:59Z"), "2026-12-25");
  // Exact exclusive end (start of 26 Dec 2026 IST)
  assert.equal(toIstDateString("2026-12-25T18:30:00Z"), "2026-12-26");
});

test("7. Date-range filtering enforces inclusive start and exclusive end", () => {
  const records = [
    { id: "before", upload_timestamp: "2026-12-24T18:29:59Z" },
    { id: "start-exact", upload_timestamp: "2026-12-24T18:30:00Z" },
    { id: "midday", upload_timestamp: "2026-12-25T06:45:00Z" },
    { id: "end-minus-1s", upload_timestamp: "2026-12-25T18:29:59Z" },
    { id: "end-exact-excluded", upload_timestamp: "2026-12-25T18:30:00Z" },
    { id: "unverified-null", upload_timestamp: null },
  ];

  const dayBounds = getIstDayBoundsUtc("2026-12-25");
  const matched = filterRecordsByUtcBounds(records, dayBounds.startUtc, dayBounds.endUtc);
  assert.deepEqual(
    matched.map((r) => r.id),
    ["start-exact", "midday", "end-minus-1s"]
  );

  const monthBounds = getIstMonthBoundsUtc("2026-12");
  assert.equal(monthBounds.startUtc, "2026-11-30T18:30:00.000Z");
  assert.equal(monthBounds.endUtc, "2026-12-31T18:30:00.000Z");

  const rangeBounds = getIstRangeBoundsUtc("2026-12-24", "2026-12-26");
  assert.equal(rangeBounds.startUtc, "2026-12-23T18:30:00.000Z");
  assert.equal(rangeBounds.endUtc, "2026-12-26T18:30:00.000Z");

  // Reversed range must fail
  assert.equal(getIstRangeBoundsUtc("2026-12-26", "2026-12-24"), null);
});
