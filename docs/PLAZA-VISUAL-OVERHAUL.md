# SkyBench Plaza Visual Overhaul (Plan + Progress Log)

Goal: make the main `/` 3D Sky Plaza look dramatically better in BOTH Light Mode (day) and Dark Mode (moonlit night sky, NOT outer space). Islands stay rock-steady (no bobbing), no vertical light beams, no flicker.

Owner file: `worker/public/skyplaza.js` (scene section, roughly the block between the
`// ===== SCENE START =====` and `// ===== SCENE END =====` markers once Phase 1 lands).
UI logic below the scene block (inspect card, portal overlay, radar, input) must keep working unchanged.

## Diagnosis of the old look (why it read as "terrible")
1. No MSAA: `EffectComposer` render targets had 0 samples, so every edge was jagged even with `antialias: true`.
2. Flat sky gradient with no real cloud layer; light mode looked like a blank pale wall.
3. Islands were inverted dark cones ("ink drips") with flat discs on top; no grass, no silhouette interest.
4. Thin ring torus lines cut a hard horizontal line across the view.
5. Heavy box frames and dark slabs made portals look like cheap billboards.
6. No depth cues: nothing in the far distance, fog matched poorly.

## Art direction
Stylized premium "sky archipelago" (Ghibli / Monument Valley quality bar), not fake photorealism.
- Day: deep cerulean zenith to soft haze horizon, warm sun disc + glow, bright sea of clouds below with blue-lavender shadows.
- Night: indigo zenith, teal-violet twilight band at horizon, crisp moon with halo, static stars (no twinkle, epilepsy-safe), moonlit silver cloud sea, warm lanterns on islands.

## Phases (check off as completed, with commit hash)
- [x] P1 Render quality: MSAA (samples 4) HalfFloat composer target, pixel ratio up to 2, ACES, tuned exposure, subtle bloom only on true emissives.
- [x] P2 Sky dome shader v3: day + night palettes, sun/moon disc + halo, static procedural stars in shader, horizon twilight band.
- [x] P3 Sea of clouds: large shader plane below islands (fbm, fake sun lighting, distance fade into horizon) plus soft billboard cloud puffs drifting between rings.
- [x] P4 Floating islands v3: icosphere-derived island (grassy domed top, noisy tapered rock underside, vertex color strata + AO), small low-poly trees, boulders, hanging moss strands, soft under-island mist sprite.
- [x] P5 Portals v3: slim brass frame, stone plinth, company-tinted soft glow halo sprite behind screen, crisp nameplate, play button on plinth.
- [x] P6 Depth & life: distant silhouette islands in fog ring, lantern glow sprites at night, gentle cloud drift only (islands never move), remove torus ring lines.
- [x] P7 Theme wiring: `applyThemeToScene()` drives all palettes; verify toggle both ways.
- [x] P8 QA: syntax check, `npm test`, deploy, browser screenshots in both modes, commit, history log entry.

## Progress log
- 2026-12-08 20:20 PT: Plan written. Starting P1 to P7 as one rewrite of the scene block.
- 2026-12-08 20:45 PT: P1 to P7 code written (scene block between `===== SCENE START/END =====` markers in `skyplaza.js`; source draft also kept outside repo). Syntax check + `npm test` pass. Next: deploy, screenshot both themes, tune.
- 2026-12-08 20:55 PT: Deployed v3 (Version 415d283a). Tuning pass: deeper day zenith + HDR-boosted cloud whites (ACES was graying them), moss hangs below rims, shorter rock undersides. Headless QA in both themes: 0 console errors. QA script: tools/plaza_qa_capture.mjs.

## Next ideas if continuing
- Add StepFun filter chip + radar color.
- Optional subtle bird flocks far away; optional golden-hour third theme.
- Mobile perf: drop shadow map to 2048 and MSAA to 2 when devicePixelRatio >= 2 on small screens.

