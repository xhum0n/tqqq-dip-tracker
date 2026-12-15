// Build data/history.json from the two source files.
//
//   tsx scripts/build-data.ts <qqq.tsv> <tqqq.tsv>
//
// Step 4 (daily refresh) will extend this to download the files and check them
// before replacing the last good data.

import { readFileSync, writeFileSync } from "node:fs";
import { seriesFromTsv, type History } from "../src/lib/data";

const [qPath, tPath] = process.argv.slice(2);
if (!qPath || !tPath) {
  console.error("usage: tsx scripts/build-data.ts <qqq.tsv> <tqqq.tsv>");
  process.exit(1);
}

const series = seriesFromTsv(readFileSync(qPath, "utf8"), readFileSync(tPath, "utf8"));
const history: History = {
  asOf: series.dates[series.dates.length - 1],
  fetchedAt: new Date().toISOString(),
  ...series,
};
writeFileSync("data/history.json", JSON.stringify(history));
console.log(`Wrote data/history.json: ${series.dates.length} days, ${series.dates[0]} to ${history.asOf}`);
