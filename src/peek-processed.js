const fs = require("fs");
const readline = require("readline");

const file = process.argv[2] || "processed.ndjson";
const rl = readline.createInterface({
  input: fs.createReadStream(file),
  crlfDelay: Infinity,
});

let count = 0;

rl.on("line", (line) => {
  const obj = JSON.parse(line);
  console.dir(obj, { depth: 4 });
  count += 1;
  if (count >= 1) {
    rl.close();
  }
});