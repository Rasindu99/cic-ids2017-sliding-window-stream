const fs = require("fs");
const csv = require("csv-parser");
const dayjs = require("dayjs");
const customParseFormat = require("dayjs/plugin/customParseFormat");

dayjs.extend(customParseFormat);

const INPUT = process.argv[2];
const OUTPUT = process.argv[3] || "sorted.csv";

if (!INPUT) {
  console.error("Usage: node sort-by-timestamp.js <input.csv> <output.csv>");
  process.exit(1);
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

const rows = [];
let headers = null;
let timestampHeader = null;

fs.createReadStream(INPUT)
  .pipe(csv())
  .on("headers", (h) => {
    headers = h;
    timestampHeader = h.find((name) =>
      name.toLowerCase().includes("timestamp")
    );
    if (!timestampHeader) {
      throw new Error("Timestamp column not found");
    }
  })
  .on("data", (row) => {
    row.__ts = parseTimestamp(row[timestampHeader]);
    rows.push(row);
  })
  .on("end", () => {
    rows.sort((a, b) => a.__ts - b.__ts);

    const out = fs.createWriteStream(OUTPUT, { encoding: "utf8" });
    out.write(headers.join(",") + "\n");

    for (const row of rows) {
      delete row.__ts;

      const values = headers.map((h) => {
        const v = row[h] ?? "";
        const s = String(v);
        if (s.includes(",") || s.includes('"') || s.includes("\n")) {
          return `"${s.replace(/"/g, '""')}"`;
        }
        return s;
      });

      out.write(values.join(",") + "\n");
    }

    out.end();
    console.log(`Sorted ${rows.length} rows into ${OUTPUT}`);
  })
  .on("error", (err) => {
    console.error(err.message);
    process.exit(1);
  });