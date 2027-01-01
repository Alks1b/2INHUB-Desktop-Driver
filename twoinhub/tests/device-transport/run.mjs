// Build test-only CJS bundles in the OS temp directory. Electron and every Node HID host are fake:
// the real backend activation and node-host-link code runs, but no process is spawned and no HID binding loads.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { build } from "rolldown";
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const dist = process.env.NODE_TRANSPORT_DIST ?? mkdtempSync(join(tmpdir(), "twoinhub-transport-test-"));
const ownDist = !process.env.NODE_TRANSPORT_DIST;
const fakeElectron = join(here, "electron.fake.cjs");
const dirs = ["keyboard-k98pro", "keyboard-s99", "keyboard-ks99", "keyboard-lingbao-g5"];
const localShared = new Set(["config", "device", "gif", "keyboard-layout", "keymap-defaults", "macro-file", "model-data"]);
function sharedPlugin(dir) {
  return {
    name: "offline-shared-" + dir,
    resolveId(source) {
      if (source === "electron") return fakeElectron;
      const match = /^@shared\/(.+)$/.exec(source);
      if (!match) return null;
      const key = match[1];
      const local = join(root, "module-src", dir, "shared", key + ".ts");
      if (localShared.has(key) && existsSync(local)) return local;
      const fallback = join(root, "src", "shared", key + ".ts");
      return existsSync(fallback) ? fallback : null;
    },
  };
}
const entries = [{ name: "transport-mode", entry: "module-src/kit/main/transport-mode.ts", dir: null }];
for (const dir of dirs) entries.push({ name: "backend-" + dir, entry: "module-src/" + dir + "/main/backend.ts", dir });
try {
  for (const { name, entry, dir } of entries) {
    await build({
      input: join(root, entry),
      cwd: root,
      platform: "node",
      external: [/^node:/],
      plugins: [sharedPlugin(dir ?? "keyboard-k98pro")],
      output: { format: "cjs", file: join(dist, name + ".cjs"), minify: false },
    });
  }
  const args = process.argv.slice(2);
  if (args.length === 0) throw new Error("pass at least one test file to the offline transport runner");
  const t = spawnSync(process.execPath, ["--test", ...args], { cwd: root, env: { ...process.env, NODE_TRANSPORT_DIST: dist }, encoding: "utf8" });
  if (t.error) throw t.error;
  process.stdout.write(t.stdout ?? "");
  process.stderr.write(t.stderr ?? "");
  process.exitCode = t.status ?? 1;
} finally {
  if (ownDist) rmSync(dist, { recursive: true, force: true });
}
