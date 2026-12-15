import type { History } from "./data";
import history from "../../data/history.json";

/** The last good price history, committed to the repo by the data job. */
export function loadHistory(): History {
  return history as History;
}
