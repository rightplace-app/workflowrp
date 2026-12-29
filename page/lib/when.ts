/**
 * A time as people say it: the clock alone for today, with the day in front for any other.
 * Always in English and with 24 hours, whatever this computer writes, as the sentences around it are.
 */
import { clockWords } from "./run/words.ts";

const dayOf = (at: number): string => new Date(at).toDateString();

/** "", "yesterday", "23 December", "23 December 2025". */
function dayWords(at: number, now: number): string {
  if (dayOf(at) === dayOf(now)) return "";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayOf(at) === yesterday.toDateString()) return "yesterday";
  const isSameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(isSameYear ? {} : { year: "numeric" }) });
}

/** "10:42", "yesterday, 10:42", "23 December, 10:42": behind "since". */
export const whenWords = (at: number, now = Date.now()): string => [dayWords(at, now), clockWords(at)].filter(Boolean).join(", ");

/** "Today, 10:42", "Yesterday, 10:42": where the time stands alone. */
export function standingWords(at: number, now = Date.now()): string {
  const day = dayWords(at, now) || "today";
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${clockWords(at)}`;
}

/** "Saved at 10:42", "Saved yesterday, 10:42", "Saved on 23 December, 10:42". */
export function savedWords(at: number, now = Date.now()): string {
  const day = dayWords(at, now);
  return `Saved ${day === "" ? "at " : /^\d/.test(day) ? "on " : ""}${whenWords(at, now)}`;
}
