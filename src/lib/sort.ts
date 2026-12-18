import { type Entry, isoDate } from "./entry";

export type SortMode = "latest" | "subs" | "name";

export const SORT_MODES: SortMode[] = ["latest", "subs", "name"];

export const SORT_LABELS: Record<SortMode, string> = {
  latest: "Latest",
  subs: "Subscriptions",
  name: "Name A–Z",
};

/** The same three modes spelled out, for the button tooltips. */
export const SORT_HINTS: Record<SortMode, string> = {
  latest: "Newest release first",
  subs: "Most subscriptions first",
  name: "Name, A to Z",
};

export const DEFAULT_SORT: SortMode = "latest";

/** An absent or unknown ?sort= is the default, never an error. */
export function parseSort(value: string | null): SortMode {
  return SORT_MODES.includes(value as SortMode) ? (value as SortMode) : DEFAULT_SORT;
}

/** The value a mode writes to ?sort=; the default stays out of the URL. */
export const sortParam = (mode: SortMode): SortMode | null => (mode === DEFAULT_SORT ? null : mode);

const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name);

/**
 * "Latest releases" leads with the newest release_date, so the head of the
 * directory is the launch list. A model whose lab published no date goes to the
 * end rather than to the top: silence is not a release. release_date is an ISO
 * string (a day, or only a month), so it compares as text, and a month-only
 * date sits below every dated model of that month: the source names the month
 * and not the day, so we never place it above a day we actually know.
 */
export function sortEntries(list: Entry[], mode: SortMode): Entry[] {
  const out = [...list];
  if (mode === "name") return out.sort(byName);
  if (mode === "subs") return out.sort((a, b) => b.plans - a.plans || byName(a, b));
  return out.sort((a, b) => {
    const [left, right] = [isoDate(a.released), isoDate(b.released)];
    if (left === right) return byName(a, b);
    if (!left) return 1;
    if (!right) return -1;
    return right.localeCompare(left);
  });
}
