import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SHOTS_DIR = "C:\\Users\\harle\\skybench\\worlds-host\\public\\aftershock\\shots";
const OUT_SQL = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\aftershock_shots.sql";

const defs = [
  { idx: 0, file: "hero.webp", role: "hero", caption: "Aftershock 3D destruction arena built with OpenAI Astra 6.3" },
  { idx: 1, file: "play-1.webp", role: "gameplay", caption: "Active physics destruction and structural collapse in Aftershock" },
  { idx: 2, file: "play-2.webp", role: "gameplay", caption: "Dynamic camera angle across the Aftershock 3D environment" },
  { idx: 3, file: "play-3.webp", role: "gameplay", caption: "Real-time debris and shockwave interaction in Aftershock" },
];

const lines = [];
for (const d of defs) {
  const buf = fs.readFileSync(path.join(SHOTS_DIR, d.file));
  const b64 = buf.toString("base64");
  const sha = crypto.createHash("sha256").update(buf).digest("hex");
  if (d.idx === 0) {
    lines.push(
      `UPDATE worlds SET preview_b64 = '${b64}', preview_bytes = ${buf.length}, preview_mime = 'image/webp' WHERE slug = 'aftershock';`
    );
  }
}

fs.writeFileSync(OUT_SQL, lines.join("\n") + "\n", "utf8");
console.log("Wrote", OUT_SQL);
