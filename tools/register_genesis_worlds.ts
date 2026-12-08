/**
 * Validates (dry-run) and registers all 4 cardinal v2 3D Genesis Worlds from skybench-worlds
 * into the live SkyBench Hub Worker via POST /api/validate and POST /api/register.
 *
 * Usage:
 *   cd worker && npx tsx ../tools/register_genesis_worlds.ts [--origin https://...]
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

const args = process.argv.slice(2);
const originIdx = args.indexOf("--origin");
const origin =
  originIdx !== -1 && args[originIdx + 1]
    ? args[originIdx + 1].replace(/\/+$/, "")
    : "https://skybench.advancedsuperintelligence.workers.dev";
const worldsHost = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const curatorKey = process.env.SKYBENCH_CURATOR_KEY || "";

const CARDINAL_WORLDS = [
  { slug: "aether-glider", ring: 1, slot: 0, dir: "N" },
  { slug: "orbital-forge", ring: 1, slot: 1, dir: "E" },
  { slug: "neon-synth-isle", ring: 1, slot: 2, dir: "S" },
  { slug: "sky-pinball", ring: 1, slot: 3, dir: "W" },
];

function fmtBytes(b: number): string {
  if (b >= 1_000_000) return `${(b / 1048576).toFixed(2)} MB`;
  return `${(b / 1024).toFixed(1)} KB`;
}

async function main() {
  console.log(`Validating and registering 4 cardinal v2 3D worlds (N, E, S, W) into ${origin} ...`);
  for (const w of CARDINAL_WORLDS) {
    const manifestUrl = `${worldsHost}/${w.slug}/world.json`;

    const vRes = await fetch(`${origin}/api/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manifest_url: manifestUrl }),
    });
    const vJson = (await vRes.json()) as {
      ok: boolean;
      errors?: string[];
      validated?: { initial_download_bytes: number; screenshots: Array<{ role: string; bytes: number }> };
    };
    if (!vRes.ok || !vJson.ok) {
      throw new Error(`Validate FAILED for ${w.slug}: ${JSON.stringify(vJson)}`);
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (curatorKey) headers["X-Curator-Key"] = curatorKey;

    const rRes = await fetch(`${origin}/api/register`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        manifest_url: manifestUrl,
        genesis_ring: w.ring,
        genesis_slot: w.slot,
      }),
    });
    const rJson = (await rRes.json()) as { ok: boolean; slug?: string; errors?: string[] };
    if (!rRes.ok || !rJson.ok) {
      throw new Error(`Register FAILED for ${w.slug}: ${JSON.stringify(rJson)}`);
    }

    const sz = fmtBytes(vJson.validated?.initial_download_bytes || 0);
    const shots = vJson.validated?.screenshots?.length || 0;
    console.log(`  [OK] ${w.dir} | ${w.slug.padEnd(16)} | initial ${sz.padStart(9)} | ${shots} real gameplay shots`);
  }

  const pRes = (await fetch(`${origin}/api/plaza`).then((r) => r.json())) as {
    stats: unknown;
    worlds: Array<{ slug: string; ring: number; cardinal_label: string; status: string }>;
  };
  console.log("\nLIVE PLAZA STATS:", JSON.stringify(pRes.stats));
  console.log(
    "PLACED WORLDS:",
    pRes.worlds.map((x) => `${x.cardinal_label}: ${x.slug} (Ring ${x.ring}, ${x.status})`).join(" | ")
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
