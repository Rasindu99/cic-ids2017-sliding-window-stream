const fs = require("fs");
const csv = require("csv-parser");

const file = process.argv[2];
if (!file) {
  console.error("Usage: node inspect-headers.js <csv-file>");
  process.exit(1);
}

fs.createReadStream(file)
  .pipe(csv())
  .on("data", (row) => {
    console.log(Object.keys(row));
    process.exit(0);
  })
  .on("error", (err) => {
    console.error(err);
    process.exit(1);
  });