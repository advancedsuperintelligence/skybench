# SkyBench: Instructions for AI Agents

1. Read `README.md`, then `docs/SKYBENCH-V2-PLAN.md`. The v2 plan is the active work order. Execute it phase by phase in the order of section 10, starting with the Phase 0 spike.
2. Follow section 1 of the plan (non-negotiable rules) at all times: zero em dashes, public identity `@advancedsuperintelligence` only, no local user paths in committed files, `cmd /c` for npm/npx/wrangler on Windows.
3. After each phase: run `npm run typecheck` and `npm test` in `worker/`, run the hygiene audit from section 10, deploy, verify live, and report evidence before moving on.
4. Stop and ask the owner before: changing byte caps, changing the CDN allowlist beyond section 4, deleting live D1 data other than the 4 Genesis rows, or placing any world on Ring 1 by curator key.
