const fs = require("fs");
const csv = require("csv-parser");
const dayjs = require("dayjs");
const customParseFormat = require("dayjs/plugin/customParseFormat");

dayjs.extend(customParseFormat);

const INPUT = process.argv[2];
if (!INPUT) {
  console.error("Usage: node check-sorted.js <csv-file>");
  process.exit(1);
}

function normalizeHeader(header) {
  return String(header)
    .trim()
    .toLowerCase()
    .replace(/[()]/g, "")
    .replace(/[/\\-]/g, " ")
    .replace(/\s+/g, "_");
}

function parseTimestamp(raw) {
  const s = String(raw).trim();

  const formats = [
    "D/M/YYYY H:mm",
    "D/M/YYYY H:mm:ss",
    "DD/MM/YYYY H:mm",
    "DD/MM/YYYY H:mm:ss",
  ];

  for (const fmt of formats) {
    const d = dayjs(s, fmt, true);
    if (d.isValid()) return d.valueOf();
  }

  throw new Error(`Unrecognized timestamp: ${s}`);
}

let prevTs = -Infinity;
let prevRaw = null;
let rowIndex = 0;

fs.createReadStream(INPUT)
  .pipe(csv({ mapHeaders: ({ header }) => normalizeHeader(header) }))
  .on("data", (row) => {
    rowIndex += 1;
    const rawTs = row["timestamp"];
    const ts = parseTimestamp(rawTs);

    if (ts < prevTs) {
      console.error("NOT SORTED");
      console.error("row:", rowIndex);
      console.error("prev raw:", prevRaw, "prev ts:", prevTs);
      console.error("curr raw:", rawTs, "curr ts:", ts);
      process.exit(1);
    }

    prevTs = ts;
    prevRaw = rawTs;
  })
  .on("end", () => {
    console.log(`Sorted OK through ${rowIndex} rows`);
  })
  .on("error", (err) => {
    console.error(err.message);
    process.exit(1);
  });