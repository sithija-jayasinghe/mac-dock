// When night mode is on. No DOM here, so the tests can import it.
//
// Night mode turns itself on at NIGHT_START and off at NIGHT_END (local time).
// A tap overrides that until the next of those two times.

export const NIGHT_START = 21;
export const NIGHT_END = 7;

export function inNightHours(date, start = NIGHT_START, end = NIGHT_END) {
  const hour = date.getHours();
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

/** The next time night mode would turn on or off by itself, after `date`. */
export function nextChange(date, start = NIGHT_START, end = NIGHT_END) {
  const times = [];
  for (const day of [0, 1]) {
    for (const hour of [start, end]) {
      times.push(new Date(date.getFullYear(), date.getMonth(), date.getDate() + day, hour));
    }
  }
  return times.filter((t) => t > date).sort((a, b) => a - b)[0];
}

/** Whether night mode is on, given an optional `{ on, until }` override. */
export function isNight(now, override) {
  if (override && typeof override.on === 'boolean' && now.getTime() < override.until) return override.on;
  return inNightHours(now);
}

/** The override a tap makes: the opposite of now, until the next change. */
export function toggled(now, override) {
  return { on: !isNight(now, override), until: nextChange(now).getTime() };
}
