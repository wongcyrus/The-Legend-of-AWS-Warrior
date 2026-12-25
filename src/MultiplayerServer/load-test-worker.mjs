/**
 * Isolated MultiplayerServer child process for Level 1 load testing.
 * Reports peak RSS, V8 heap, CPU usage, and Node event-loop delay over stdout/IPC.
 */
import { monitorEventLoopDelay } from "node:perf_hooks";
import { createMultiplayerServer } from "./server.mjs";

const devSecret = process.env.MP_DEV_SECRET || "local-load-test-secret-0123456789";
const devRoomId = process.env.MP_DEV_ROOM_ID || "cloudlands";
const tickMs = Number(process.env.MP_TICK_MS || 100);

const eld = monitorEventLoopDelay({ resolution: 10 });
eld.enable();

const server = createMultiplayerServer({
  port: 0,
  hooksPort: 0,
  host: "127.0.0.1",
  devSecret,
  devRoomId,
  tickMs,
});

let peakRssBytes = 0;
let peakHeapBytes = 0;
let rssSamples = [];
let phaseCpuStart = process.cpuUsage();
let phaseWallStart = process.hrtime.bigint();
let phaseCompressOpsBase = 0;
let phaseSkippedIdleBase = 0;
let phaseSkippedBackpressureBase = 0;

const sampler = setInterval(() => {
  const mem = process.memoryUsage();
  if (mem.rss > peakRssBytes) peakRssBytes = mem.rss;
  if (mem.heapUsed > peakHeapBytes) peakHeapBytes = mem.heapUsed;
  rssSamples.push(mem.rss);
}, 250);
sampler.unref();

function snapshotStats(reset = false) {
  const mem = process.memoryUsage();
  const cpuDelta = process.cpuUsage(phaseCpuStart);
  const wallNs = Number(process.hrtime.bigint() - phaseWallStart);
  const wallSec = Math.max(0.001, wallNs / 1e9);
  const cpuSec = (cpuDelta.user + cpuDelta.system) / 1e6;
  const avgRss = rssSamples.length
    ? rssSamples.reduce((a, b) => a + b, 0) / rssSamples.length
    : mem.rss;
  const srvState = server.getState();
  const phaseCompressOps = Math.max(0, (srvState.compressOps || 0) - phaseCompressOpsBase);
  const phaseSkippedIdle = Math.max(0, (srvState.skippedIdleSnapshots || 0) - phaseSkippedIdleBase);
  const phaseSkippedBp = Math.max(0, (srvState.skippedSnapshots || 0) - phaseSkippedBackpressureBase);
  const stats = {
    rssCurrentMiB: Number((mem.rss / (1024 * 1024)).toFixed(2)),
    rssAvgMiB: Number((avgRss / (1024 * 1024)).toFixed(2)),
    rssPeakMiB: Number((Math.max(peakRssBytes, mem.rss) / (1024 * 1024)).toFixed(2)),
    heapPeakMiB: Number((Math.max(peakHeapBytes, mem.heapUsed) / (1024 * 1024)).toFixed(2)),
    cpuPctOf1Core: Number(((cpuSec / wallSec) * 100).toFixed(1)),
    eventLoopDelayMs: {
      p50: Number((eld.percentile(50) / 1e6).toFixed(2)),
      p95: Number((eld.percentile(95) / 1e6).toFixed(2)),
      p99: Number((eld.percentile(99) / 1e6).toFixed(2)),
      max: Number((eld.max / 1e6).toFixed(2)),
    },
    playerCount: server.sim.players.size,
    compress: Boolean(srvState.compress),
    compressOps: phaseCompressOps,
    compressOpsPerSec: Number((phaseCompressOps / wallSec).toFixed(1)),
    skippedSnapshots: phaseSkippedBp,
    skippedIdleSnapshots: phaseSkippedIdle,
  };
  if (reset) {
    peakRssBytes = mem.rss;
    peakHeapBytes = mem.heapUsed;
    rssSamples = [mem.rss];
    eld.reset();
    phaseCpuStart = process.cpuUsage();
    phaseWallStart = process.hrtime.bigint();
    phaseCompressOpsBase = srvState.compressOps || 0;
    phaseSkippedIdleBase = srvState.skippedIdleSnapshots || 0;
    phaseSkippedBackpressureBase = srvState.skippedSnapshots || 0;
  }
  return stats;
}

const info = await server.start();
if (process.send) {
  process.send({ type: "ready", port: info.port, hooksPort: info.hooksPort });
}

process.on("message", async msg => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "reset") {
    snapshotStats(true);
    process.send?.({ type: "reset_ok", id: msg.id });
  } else if (msg.type === "stats") {
    process.send?.({ type: "stats_ok", id: msg.id, stats: snapshotStats(Boolean(msg.reset)) });
  } else if (msg.type === "stop") {
    clearInterval(sampler);
    eld.disable();
    const finalStats = snapshotStats(false);
    await Promise.race([server.close().catch(() => {}), new Promise(r => setTimeout(r, 1000))]);
    if (process.send) {
      process.send({ type: "stopped", id: msg.id, stats: finalStats }, () => process.exit(0));
    } else {
      process.exit(0);
    }
  }
});
