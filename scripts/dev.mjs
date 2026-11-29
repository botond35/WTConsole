#!/usr/bin/env node
/**
 * `npm run dev`: local Firebase emulators (Auth, Firestore, Storage) + the
 * website. Data you create is kept in .emulator-data between runs.
 * Stop with Ctrl+C.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataDir = ".emulator-data";
const importArgs = existsSync(`${root}/${dataDir}/firebase-export-metadata.json`) ? ["--import", dataDir] : [];
const PORTS = { 5173: "website", 8080: "Firestore", 9099: "Auth", 9199: "Storage", 4000: "emulator UI" };

/** Resolves true when nothing listens on the port. */
function isFree(port) {
  return new Promise((resolve) => {
    const s = createServer()
      .once("error", () => resolve(false))
      .once("listening", () => s.close(() => resolve(true)))
      .listen(port, "127.0.0.1");
  });
}

const busy = [];
for (const [port, what] of Object.entries(PORTS)) if (!(await isFree(Number(port)))) busy.push(`${port} (${what})`);
if (busy.length) {
  console.error(`\nThese ports are already in use: ${busy.join(", ")}.`);
  console.error("Probably an earlier `npm run dev` is still running (or did not shut down).");
  console.error("Stop it with Ctrl+C in its terminal, or free the ports with:\n");
  console.error(`  lsof -ti ${Object.keys(PORTS).map((p) => `:${p}`).join(" ")} | xargs kill\n`);
  process.exit(1);
}

// Each child gets its own process group, so stopping it also stops whatever it started (the Java emulator).
const opts = { cwd: root, detached: true };
const procs = [
  spawn(
    "npx",
    ["firebase", "emulators:start", "--only", "auth,firestore,storage", "--project", "demo-wtconsole", ...importArgs, "--export-on-exit", dataDir],
    { ...opts, stdio: ["ignore", "pipe", "inherit"] },
  ),
  // stdin ignored: a background process group must not read the terminal
  spawn("npm", ["run", "dev", "-w", "@wt/web"], { ...opts, stdio: ["ignore", "inherit", "inherit"] }),
];

// Only show the emulator lines that matter, to keep the terminal readable.
procs[0].stdout.on("data", (buf) => {
  for (const line of String(buf).split("\n")) {
    if (/All emulators ready|Error|error|⚠|Export/i.test(line)) console.log("[firebase]", line.trim());
  }
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const p of procs) {
    try {
      process.kill(-p.pid, "SIGINT"); // the whole group
    } catch {
      /* already gone */
    }
  }
  // If the emulator hangs on shutdown, don't leave it behind.
  setTimeout(() => {
    for (const p of procs) {
      try {
        process.kill(-p.pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }
    process.exit(0);
  }, 15000).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const p of procs) p.on("exit", stop);
