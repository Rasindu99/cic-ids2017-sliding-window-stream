const fs = require("fs");
const csv = require("csv-parser");
const dayjs = require("dayjs");
const customParseFormat = require("dayjs/plugin/customParseFormat");

dayjs.extend(customParseFormat);

const INPUT = process.argv[2];
const OUTPUT = process.argv[3] || "processed.ndjson";
const WINDOW_MS = Number(process.argv[4]);

if (!INPUT || !WINDOW_MS || Number.isNaN(WINDOW_MS)) {
  console.error(
    "Usage: node process-window.js <input.csv> <output.ndjson> <window_ms>"
  );
  process.exit(1);
}

// ---------- helpers ----------

function normalizeHeader(header) {
  return String(header)
    .trim()
    .toLowerCase()
    .replace(/[()]/g, "")
    .replace(/[/\\-]/g, " ")
    .replace(/\s+/g, "_");
}

function formatTs(ts) {
  return dayjs(ts).format("YYYY-MM-DD HH:mm:ss");
}

function logWindowSummary({
  index,
  ts,
  srcIp,
  dstIp,
  protocol,
  expiredSrcFlows,
  expiredDstFlows,
  newPort1,
  newPort2,
  cnt1,
  cnt2,
  label,
}) {
  console.log(
    `[flow ${index}] ${formatTs(ts)} | ${protocol.toUpperCase()} | ` +
      `${srcIp} -> ${dstIp} | ` +
      `expired(src=${expiredSrcFlows}, dst=${expiredDstFlows}) | ` +
      `newPorts(src=${newPort1 ? "Y" : "N"}, dst=${newPort2 ? "Y" : "N"}) | ` +
      `srcWinFlows(TCP=${cnt1.flows.tcp}, UDP=${cnt1.flows.udp}, OTH=${cnt1.flows.other}, Ports=${cnt1.ports.total}) | ` +
      `dstWinFlows(TCP=${cnt2.flows.tcp}, UDP=${cnt2.flows.udp}, OTH=${cnt2.flows.other}, Ports=${cnt2.ports.total}) | ` +
      `label=${label ?? "N/A"}`
  );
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

function toNumber(value) {
  if (value === undefined || value === null) return 0;
  const s = String(value).trim();
  if (s === "" || s.toLowerCase() === "nan") return 0;
  if (s.toLowerCase() === "infinity" || s.toLowerCase() === "inf") return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function getField(row, aliases, required = true) {
  for (const key of aliases) {
    if (row[key] !== undefined) return row[key];
  }
  if (required) {
    throw new Error(`Missing required field. Tried: ${aliases.join(", ")}`);
  }
  return undefined;
}

function protocolBucket(protocolValue) {
  const p = String(protocolValue).trim().toLowerCase();
  if (p === "6" || p === "tcp") return "tcp";
  if (p === "17" || p === "udp") return "udp";
  return "other";
}

function createHostState() {
  return {
    tcp: [],
    udp: [],
    other: [],
  };
}

function allFlows(host) {
  return [...host.tcp, ...host.udp, ...host.other];
}

// function pruneHost(host, nowTs, windowMs) {
//   for (const bucket of ["tcp", "udp", "other"]) {
//     while (
//       host[bucket].length > 0 &&
//       nowTs - host[bucket][0].ts > windowMs
//     ) {
//       host[bucket].shift();
//     }
//   }
// }

function pruneHost(host, nowTs, windowMs) {
  let removed = 0;

  for (const bucket of ["tcp", "udp", "other"]) {
    while (
      host[bucket].length > 0 &&
      nowTs - host[bucket][0].ts > windowMs
    ) {
      host[bucket].shift();
      removed += 1;
    }
  }

  return removed;
}

function hasPortInUse(host, port) {
  for (const bucket of ["tcp", "udp", "other"]) {
    for (const flow of host[bucket]) {
      if (flow.port === port) return true;
    }
  }
  return false;
}

function summarizeList(list) {
  const n = list.length;
  if (n === 0) {
    return {
      count: 0,
      avg_duration: 0,
      avg_packets_out: 0,
      avg_packets_in: 0,
      avg_bytes_out: 0,
      avg_bytes_in: 0,
      sum_duration: 0,
      sum_packets_out: 0,
      sum_packets_in: 0,
      sum_bytes_out: 0,
      sum_bytes_in: 0,
    };
  }

  let sumDuration = 0;
  let sumPacketsOut = 0;
  let sumPacketsIn = 0;
  let sumBytesOut = 0;
  let sumBytesIn = 0;

  for (const f of list) {
    sumDuration += f.duration;
    sumPacketsOut += f.packetsOut;
    sumPacketsIn += f.packetsIn;
    sumBytesOut += f.bytesOut;
    sumBytesIn += f.bytesIn;
  }

  return {
    count: n,
    avg_duration: sumDuration / n,
    avg_packets_out: sumPacketsOut / n,
    avg_packets_in: sumPacketsIn / n,
    avg_bytes_out: sumBytesOut / n,
    avg_bytes_in: sumBytesIn / n,
    sum_duration: sumDuration,
    sum_packets_out: sumPacketsOut,
    sum_packets_in: sumPacketsIn,
    sum_bytes_out: sumBytesOut,
    sum_bytes_in: sumBytesIn,
  };
}

function aggregateHost(host) {
  const tcpStats = summarizeList(host.tcp);
  const udpStats = summarizeList(host.udp);
  const otherStats = summarizeList(host.other);

  const totalList = allFlows(host);
  const totalStats = summarizeList(totalList);

  const tcpPorts = new Set(host.tcp.map((f) => f.port));
  const udpPorts = new Set(host.udp.map((f) => f.port));
  const otherPorts = new Set(); // paper says zero for other protocols

  return {
    total: totalStats,
    tcp: tcpStats,
    udp: udpStats,
    other: otherStats,
    unique_ports: {
      tcp: tcpPorts.size,
      udp: udpPorts.size,
      other: 0,
      total: tcpPorts.size + udpPorts.size,
    },
  };
}

function countPerProtocol(host) {
  const tcpPorts = new Set(host.tcp.map((f) => f.port));
  const udpPorts = new Set(host.udp.map((f) => f.port));

  return {
    flows: {
      tcp: host.tcp.length,
      udp: host.udp.length,
      other: host.other.length,
      total: host.tcp.length + host.udp.length + host.other.length,
    },
    ports: {
      tcp: tcpPorts.size,
      udp: udpPorts.size,
      other: 0,
      total: tcpPorts.size + udpPorts.size,
    },
  };
}

// ---------- column aliases ----------

const aliases = {
  timestamp: ["timestamp"],
  srcIp: ["source_ip", "src_ip"],
  srcPort: ["source_port", "src_port"],
  dstIp: ["destination_ip", "dst_ip"],
  dstPort: ["destination_port", "dst_port"],
  protocol: ["protocol"],
  duration: ["flow_duration", "duration"],
  srcPackets: ["total_fwd_packets", "tot_fwd_pkts", "src_packets"],
  dstPackets: ["total_backward_packets", "total_bwd_packets", "tot_bwd_pkts", "dst_packets"],
  srcBytes: ["total_length_of_fwd_packets", "totlen_fwd_pkts", "src_bytes"],
  dstBytes: ["total_length_of_bwd_packets", "totlen_bwd_pkts", "dst_bytes"],
  label: ["label"],
};

// ---------- main processing ----------

const hosts = {};
let index = 0;
let lastTs = -Infinity;

const out = fs.createWriteStream(OUTPUT, { encoding: "utf8" });

fs.createReadStream(INPUT)
  .pipe(
    csv({
      mapHeaders: ({ header }) => normalizeHeader(header),
    })
  )
  .on("data", (row) => {
    try {
      const ts = parseTimestamp(getField(row, aliases.timestamp));
      if (ts < lastTs) {
        throw new Error(
          `CSV is not sorted by timestamp. Current ts ${ts} < previous ts ${lastTs}`
        );
      }
      lastTs = ts;

      const srcIp = String(getField(row, aliases.srcIp)).trim();
      const dstIp = String(getField(row, aliases.dstIp)).trim();
      const srcPort = toNumber(getField(row, aliases.srcPort));
      const dstPort = toNumber(getField(row, aliases.dstPort));
      const protocolRaw = getField(row, aliases.protocol);
      const protocol = protocolBucket(protocolRaw);

      const duration = toNumber(getField(row, aliases.duration));
      const srcPackets = toNumber(getField(row, aliases.srcPackets));
      const dstPackets = toNumber(getField(row, aliases.dstPackets));
      const srcBytes = toNumber(getField(row, aliases.srcBytes));
      const dstBytes = toNumber(getField(row, aliases.dstBytes));
      const label = getField(row, aliases.label, false);

      // data1 = source-host perspective
      const data1 = {
        ts,
        protocol,
        port: srcPort,
        duration,
        packetsOut: srcPackets,
        packetsIn: dstPackets,
        bytesOut: srcBytes,
        bytesIn: dstBytes,
      };

      // data2 = destination-host perspective
      const data2 = {
        ts,
        protocol,
        port: dstPort,
        duration,
        packetsOut: dstPackets,
        packetsIn: srcPackets,
        bytesOut: dstBytes,
        bytesIn: srcBytes,
      };

      let expiredSrcFlows = 0;
      let expiredDstFlows = 0;

      // lines 6-10
      // if (!hosts[srcIp]) {
      //   hosts[srcIp] = createHostState();
      // } else {
      //   pruneHost(hosts[srcIp], ts, WINDOW_MS);
      // }
      if (!hosts[srcIp]) {
        hosts[srcIp] = createHostState();
      } else {
        expiredSrcFlows = pruneHost(hosts[srcIp], ts, WINDOW_MS);
      }

      // lines 11-15
      // if (!hosts[dstIp]) {
      //   hosts[dstIp] = createHostState();
      // } else {
      //   pruneHost(hosts[dstIp], ts, WINDOW_MS);
      // }
      if (!hosts[dstIp]) {
        hosts[dstIp] = createHostState();
      } else {
        expiredDstFlows = pruneHost(hosts[dstIp], ts, WINDOW_MS);
      }

      // lines 16-17
      const aggr1 = aggregateHost(hosts[srcIp]);
      const aggr2 = aggregateHost(hosts[dstIp]);

      // lines 18-19
      const newPort1 = !hasPortInUse(hosts[srcIp], srcPort);
      const newPort2 = !hasPortInUse(hosts[dstIp], dstPort);

      // lines 23-24
      const cnt1 = countPerProtocol(hosts[srcIp]);
      const cnt2 = countPerProtocol(hosts[dstIp]);

      // line 20 + all saved structures
      const outputRecord = {
        index,
        timestamp_ms: ts,
        label: label !== undefined ? String(label).trim() : null,
        FLOW: {
          src_ip: srcIp,
          dst_ip: dstIp,
          src_port: srcPort,
          dst_port: dstPort,
          protocol,
          duration,
          src_packets: srcPackets,
          dst_packets: dstPackets,
          src_bytes: srcBytes,
          dst_bytes: dstBytes,
          new_port1: newPort1 ? 1 : 0,
          new_port2: newPort2 ? 1 : 0,
        },
        AGGR1: aggr1,
        AGGR2: aggr2,
        CNT1: cnt1,
        CNT2: cnt2,
      };

      out.write(JSON.stringify(outputRecord) + "\n");

      if (index < 20 || index % 10000 === 0) {
        logWindowSummary({
          index,
          ts,
          srcIp,
          dstIp,
          protocol,
          expiredSrcFlows,
          expiredDstFlows,
          newPort1,
          newPort2,
          cnt1,
          cnt2,
          label: label !== undefined ? String(label).trim() : null,
        });
      }

      // lines 25-26
      hosts[srcIp][protocol].push(data1);
      hosts[dstIp][protocol].push(data2);

      // line 27
      index += 1;

      
    } catch (err) {
      console.error(`Error at row ${index}: ${err.message}`);
      process.exit(1);
    }
  })
  .on("end", () => {
    out.end();
    console.log(`Done. Wrote ${index} processed rows to ${OUTPUT}`);
  })
  .on("error", (err) => {
    console.error(err);
    process.exit(1);
  });