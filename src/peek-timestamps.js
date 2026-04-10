const fs = require("fs");
const csv = require("csv-parser");

let count = 0;

fs.createReadStream("Wednesday-workingHours.pcap_ISCX.csv")
  .pipe(csv())
  .on("data", (row) => {
    const tsKey = Object.keys(row).find((k) =>
      k.toLowerCase().includes("timestamp")
    );
    console.log(count, row[tsKey]);
    count += 1;
    if (count >= 20) process.exit(0);
  })
  .on("error", (err) => {
    console.error(err.message);
    process.exit(1);
  });