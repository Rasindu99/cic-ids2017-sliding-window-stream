const fs = require("fs");
const readline = require("readline");



const INPUT = process.argv[2] || "processed.ndjson";
const OUTPUT = process.argv[3] || "training.csv";

function encodeProtocol(p) {
  if (p === "tcp") return 0;
  if (p === "udp") return 1;
  return 2;
}

const rl = readline.createInterface({
  input: fs.createReadStream(INPUT),
  crlfDelay: Infinity,
});

const out = fs.createWriteStream(OUTPUT, { encoding: "utf8" });

const headers = [
  "duration",
  "src_packets",
  "dst_packets",
  "src_bytes",
  "dst_bytes",
  "protocol_encoded",
  "new_port1",
  "new_port2",
  "src_tcp_flows",
  "src_udp_flows",
  "src_other_flows",
  "src_total_ports",
  "dst_tcp_flows",
  "dst_udp_flows",
  "dst_other_flows",
  "dst_total_ports",
  "label",
];

out.write(headers.join(",") + "\n");

let count = 0;

rl.on("line", (line) => {
  const obj = JSON.parse(line);

  const row = [
    obj.FLOW?.duration ?? 0,
    obj.FLOW?.src_packets ?? 0,
    obj.FLOW?.dst_packets ?? 0,
    obj.FLOW?.src_bytes ?? 0,
    obj.FLOW?.dst_bytes ?? 0,
    encodeProtocol(obj.FLOW?.protocol),
    obj.FLOW?.new_port1 ?? 0,
    obj.FLOW?.new_port2 ?? 0,
    obj.CNT1?.flows?.tcp ?? 0,
    obj.CNT1?.flows?.udp ?? 0,
    obj.CNT1?.flows?.other ?? 0,
    obj.CNT1?.ports?.total ?? 0,
    obj.CNT2?.flows?.tcp ?? 0,
    obj.CNT2?.flows?.udp ?? 0,
    obj.CNT2?.flows?.other ?? 0,
    obj.CNT2?.ports?.total ?? 0,
    obj.label ?? "",
  ];

  out.write(row.join(",") + "\n");
  count += 1;
});

rl.on("close", () => {
  out.end();
  console.log(`Done. Wrote ${count} rows to ${OUTPUT}`);
});