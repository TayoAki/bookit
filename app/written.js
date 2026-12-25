// Days and times as the staff's pages write them: "Jan 9", and "Sat, Jan 9 10 AM".
import { clockText } from "./lib";

// Kept once written: the list of orders asks for thousands of them at every letter somebody
// types in the form above it, and writing one takes long.
const monthDay = { month: "short", day: "numeric" },
  written = new Map();
export const fmt = (s, opt = monthDay) => {
  const kept = opt === monthDay && written.get(s);
  if (kept) return kept;
  const text = new Date(s + "T12:00:00").toLocaleDateString("en-US", opt);
  if (opt === monthDay) written.set(s, text);
  return text;
};
export const when = (at) =>
  fmt(at.slice(0, 10), { weekday: "short", month: "short", day: "numeric" }) +
  " " +
  clockText(at.slice(11));
