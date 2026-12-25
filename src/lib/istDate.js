import { IST_OFFSET_MS, TIMEZONE_IST } from "./constants.js";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

function assertValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Convert a Date or ISO string to an IST YYYY-MM-DD date string.
 * @param {Date|string|number} input
 * @returns {string|null}
 */
export function toIstDateString(input) {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Return today's date string in Asia/Kolkata (IST), formatted as YYYY-MM-DD.
 * @param {Date} [now]
 * @returns {string}
 */
export function getTodayIst(now = new Date()) {
  return toIstDateString(now);
}

/**
 * Return current month string in IST, formatted as YYYY-MM.
 * @param {Date} [now]
 * @returns {string}
 */
export function getCurrentMonthIst(now = new Date()) {
  return getTodayIst(now).slice(0, 7);
}

/**
 * Given an IST date string (YYYY-MM-DD), return the exact UTC boundaries:
 *   startUtc: inclusive ISO string (00:00:00 IST -> previous day 18:30:00Z)
 *   endUtc:   exclusive ISO string (next day 00:00:00 IST -> same day 18:30:00Z)
 *
 * Example for "2026-12-25":
 *   startUtc = "2026-12-24T18:30:00.000Z"
 *   endUtc   = "2026-12-25T18:30:00.000Z"
 *
 * @param {string} dateStr
 * @returns {{ startUtc: string, endUtc: string, startMs: number, endMs: number } | null}
 */
export function getIstDayBoundsUtc(dateStr) {
  if (typeof dateStr !== "string") return null;
  const match = dateStr.trim().match(DATE_RE);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!assertValidCalendarDate(year, month, day)) return null;

  const startMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endMs = startMs + 24 * 60 * 60 * 1000;
  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
    startMs,
    endMs,
  };
}

/**
 * Given an IST month string (YYYY-MM), return UTC start (inclusive) and end (exclusive).
 * @param {string} monthStr
 */
export function getIstMonthBoundsUtc(monthStr) {
  if (typeof monthStr !== "string") return null;
  const match = monthStr.trim().match(MONTH_RE);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;

  const startMs = Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 0 : month;
  const endMs = Date.UTC(nextYear, nextMonth, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
    startMs,
    endMs,
  };
}

/**
 * Given an inclusive IST date range [fromDate, toDate], return UTC start (inclusive)
 * and end (exclusive).
 * @param {string} fromDate
 * @param {string} toDate
 */
export function getIstRangeBoundsUtc(fromDate, toDate) {
  const start = getIstDayBoundsUtc(fromDate);
  const end = getIstDayBoundsUtc(toDate);
  if (!start || !end) return null;
  if (start.startMs >= end.endMs) return null;
  return {
    startUtc: start.startUtc,
    endUtc: end.endUtc,
    startMs: start.startMs,
    endMs: end.endMs,
  };
}

/**
 * Format a UTC timestamp as a readable IST date string (e.g., "25 Dec 2026").
 * @param {Date|string|null} input
 * @returns {string}
 */
export function formatIstDate(input) {
  if (!input) return "Unknown";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: TIMEZONE_IST,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * Format a UTC timestamp as a readable IST time string (e.g., "07:39:52 PM IST").
 * @param {Date|string|null} input
 * @returns {string}
 */
export function formatIstTime(input) {
  if (!input) return "Unknown";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return (
    new Intl.DateTimeFormat("en-IN", {
      timeZone: TIMEZONE_IST,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(date) + " IST"
  );
}
