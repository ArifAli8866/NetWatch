// Structured parsers for Linux, macOS, and Windows diagnostic tool outputs.

export type PingSummary = {
  sent: number;
  received: number;
  lossPct: number;
  minMs: number | null;
  avgMs: number | null;
  maxMs: number | null;
};

export type TraceHop = {
  hop: number;
  host: string;
  rtts: number[];
  avgMs: number | null;
  timedOut: boolean;
};

export type DnsRecord = {
  name: string;
  ttl: number;
  rtype: string;
  value: string;
};

export type ParsedDnsResult = {
  server: string;
  status: string;
  latencyMs: number | null;
  question: string;
  records: DnsRecord[];
};

export function parsePingOutput(output: string): PingSummary | null {
  if (!output.trim()) return null;
  const rtts = [...output.matchAll(/time[=<]\s*([\d.]+)\s*ms/gi)].map((m) => Number(m[1])).filter(Number.isFinite);
  let sent = 0;
  let received = rtts.length;

  const unixStats = output.match(/(\d+)\s+packets transmitted,\s+(\d+)\s+(?:packets\s+)?received/i);
  const winStats = output.match(/Sent\s*=\s*(\d+),\s*Received\s*=\s*(\d+)/i);
  if (unixStats) {
    sent = Number(unixStats[1]);
    received = Number(unixStats[2]);
  } else if (winStats) {
    sent = Number(winStats[1]);
    received = Number(winStats[2]);
  } else if (rtts.length) {
    sent = rtts.length;
  } else {
    return null;
  }

  const lossPct = sent > 0 ? Math.max(0, Math.round(((sent - received) / sent) * 100)) : 0;
  const unixRtt = output.match(/=\s*([\d.]+)\/([\d.]+)\/([\d.]+)/);
  const winRtt = output.match(/Minimum\s*=\s*([\d.]+)ms,\s*Maximum\s*=\s*([\d.]+)ms,\s*Average\s*=\s*([\d.]+)ms/i);
  if (unixRtt) {
    return { sent, received, lossPct, minMs: Number(unixRtt[1]), avgMs: Number(unixRtt[2]), maxMs: Number(unixRtt[3]) };
  }
  if (winRtt) {
    return { sent, received, lossPct, minMs: Number(winRtt[1]), avgMs: Number(winRtt[3]), maxMs: Number(winRtt[2]) };
  }
  const minMs = rtts.length ? Math.min(...rtts) : null;
  const maxMs = rtts.length ? Math.max(...rtts) : null;
  const avgMs = rtts.length ? Math.round((rtts.reduce((s, n) => s + n, 0) / rtts.length) * 10) / 10 : null;
  return { sent, received, lossPct, minMs, avgMs, maxMs };
}

export function parseTracerouteOutput(output: string): TraceHop[] {
  const hops: TraceHop[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    // Skip header lines cleanly
    const hopMatch = line.match(/^(\d+):?\s+(.+)$/);
    if (!hopMatch) continue;
    const hop = Number(hopMatch[1]);
    const rest = hopMatch[2].trim();
    if (!rest || rest.startsWith("hops max")) continue;

    if (/^\*(\s+\*)*$/i.test(rest) || /Request timed out/i.test(rest) || /^no reply$/i.test(rest)) {
      hops.push({ hop, host: "*", rtts: [], avgMs: null, timedOut: true });
      continue;
    }

    const rtts = [...rest.matchAll(/(?:<\s*|)(\d+(?:\.\d+)?)\s*ms/gi)].map((m) => Number(m[1])).filter(Number.isFinite);
    const cleaned = rest
      .replace(/(?:<\s*|)\d+(?:\.\d+)?\s*ms/gi, "")
      .replace(/\*/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const hostToken = cleaned.split(" ").find((t) => t && t !== "ms") ?? "*";
    const avgMs = rtts.length ? Math.round((rtts.reduce((a, b) => a + b, 0) / rtts.length) * 10) / 10 : null;
    hops.push({ hop, host: hostToken, rtts, avgMs, timedOut: hostToken === "*" && rtts.length === 0 });
  }
  return hops;
}

export function parseDnsOutput(output: string): ParsedDnsResult | null {
  const lines = output.split(/\r?\n/);
  const hdr = lines[0]?.match(/;;\s*server\s+(\S+)\s+status\s+(\S+)\s+time\s+([\d.]+)\s+ms/i);
  if (!hdr) return null;
  const qLine = lines[1]?.match(/;;\s*QUESTION:\s*(.+)$/i);
  const records: DnsRecord[] = [];
  for (const line of lines.slice(2)) {
    const m = line.trim().match(/^(\S+)\s+(\d+)\s+IN\s+(\S+)\s+(.+)$/i);
    if (!m) continue;
    records.push({ name: m[1], ttl: Number(m[2]), rtype: m[3], value: m[4].trim() });
  }
  return {
    server: hdr[1],
    status: hdr[2],
    latencyMs: Number(hdr[3]),
    question: qLine?.[1]?.trim() ?? "",
    records,
  };
}
