import { formatDay } from "@marketone/ui";

export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const dayCount = (n: number): string => count(n, "day");
/** "2 minutes", or "1 minute 20 seconds" when it is not whole. */
export function duration(seconds: number): string {
  const m = Math.floor(seconds / 60), s = Math.round(seconds % 60);
  if (!m) return count(s, "second");
  return s ? `${count(m, "minute")} ${count(s, "second")}` : count(m, "minute");
}
export const longDay = (day: string): string => formatDay(day, { weekday: "long", month: "long", day: "numeric" });
/** What a countdown says. It moves in steps of five seconds, because the clock waits for results and is never exact to the second. */
export function timeLeft(seconds: number): string {
  const left = Math.round(seconds / 5) * 5;
  return left < 5 ? "nearly there" : `about ${duration(left)} left`;
}
