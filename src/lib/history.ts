import type { History } from "./data";
import history from "../../data/history.json";
import status from "../../data/status.json";

export interface DataStatus {
  ok: boolean;
  asOf: string; // last close in the data in use
  failedOn: string | null; // New York date of the last rejected refresh, while failing
  message: string | null;
}

/** The last good price history, committed to the repo by the data job. */
export function loadHistory(): History {
  return history as History;
}

/** Result of the latest data refresh. */
export function loadStatus(): DataStatus {
  return status as DataStatus;
}
