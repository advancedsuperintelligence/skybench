import { createDioramaScene } from "./diorama.js";
import {
  createSimulation,
  ROOM_CATALOG,
  TECH_CATALOG,
  EXPEDITION_MISSIONS,
} from "./sim.js";
import { createAudioEngine } from "./audio.js";

const canvas = document.getElementById("diorama-canvas");
const diorama = createDioramaScene(canvas);
const sim = createSimulation();
const audio = createAudioEngine();

// UI State
let selectedCell = null; // { row, col } | null
let selectedColonistId = null; // string | null
let activeDockTab = null; // "pioneers" | "expeditions" | "tech" | null
let activeCameraPreset = "diorama";
let lastNonZeroSpeed = 1;
let welcomeDismissed = false;
let victoryShown = false;
let lastUiSyncTime = 0;
let lastInspectorSignature = "";
let lastDockSignature = "";
let lastEventId = null;
const selectedMissionPioneer = {};

// DOM References
const elDay = document.getElementById("day-display");
const elWeather = document.getElementById("weather-display");
const elSynergyCount = document.getElementById("synergy-count");
const elWelcome = document.getElementById("welcome-banner");
const elInspector = document.getElementById("inspector-drawer");
const elInspectorKicker = document.getElementById("inspector-kicker");
const elInspectorTitle = document.getElementById("inspector-title");
const elInspectorBody = document.getElementById("inspector-body");
const elDockDrawer = document.getElementById("dock-drawer");
const elDockTitle = document.getElementById("dock-drawer-title");
const elDockContent = document.getElementById("dock-drawer-content");
const elTickerText = document.getElementById("ticker-text");
const elTickerDot = document.querySelector(".ticker-dot");
const elBadgePioneers = document.getElementById("badge-pioneers");
const elBadgeExpeditions = document.getElementById("badge-expeditions");
const elBadgeTech = document.getElementById("badge-tech");
const elHelpModal = document.getElementById("help-modal");
const elVictoryModal = document.getElementById("victory-modal");
const elToastStack = document.getElementById("toast-stack");
const btnAudio = document.getElementById("btn-audio");

const RES_KEYS = ["power", "food", "water", "alloys", "science", "morale"];
const resValEls = {};
const resRateEls = {};
for (const key of RES_KEYS) {
  resValEls[key] = document.getElementById(`res-${key}-val`);
  resRateEls[key] = document.getElementById(`res-${key}-rate`);
}

// ============================================================
// HELPERS
// ============================================================
function showToast(text, kind = "info") {
  const node = document.createElement("div");
  node.className = `toast ${kind}`;
  node.textContent = text;
  elToastStack.appendChild(node);
  setTimeout(() => {
    node.remove();
  }, 2600);
}

function dismissWelcome(enableAudio = false) {
  if (!welcomeDismissed) {
    welcomeDismissed = true;
    elWelcome.classList.add("dismissed");
    setTimeout(() => elWelcome.classList.add("hidden"), 260);
  }
  if (enableAudio && !audio.enabled) {
    audio.setEnabled(true);
    updateAudioButton();
  }
}

function updateAudioButton() {
  btnAudio.textContent = audio.enabled ? "SFX: ON" : "SFX: OFF";
  btnAudio.classList.toggle("audio-on", Boolean(audio.enabled));
}

function setCameraPreset(presetName) {
  activeCameraPreset = presetName;
  diorama.setCameraPreset(presetName);
  document.querySelectorAll("[data-cam]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cam === presetName);
  });
}

function setSimSpeed(speed) {
  if (speed > 0) lastNonZeroSpeed = speed;
  sim.setSpeed(speed);
  document.querySelectorAll("[data-speed]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.speed) === sim.state.speed);
  });
}

function formatWeather(weather) {
  const map = {
    clear: "CLEAR",
    ash_storm: "ASH STORM",
    aurora: "AURORA",
    dawn: "ALPINE DAWN",
  };
  return map[weather] || String(weather || "CLEAR").toUpperCase();
}

function formatRate(val) {
  const n = Math.round(Number(val) || 0);
  if (n > 0) return `+${n}`;
  return `${n}`;
}

function formatProduces(produces) {
  if (!produces) return "Utility";
  const parts = [];
  for (const [k, v] of Object.entries(produces)) {
    if (!v) continue;
    const label = k.slice(0, 3).toUpperCase();
    parts.push(`+${v} ${label}`);
  }
  return parts.length ? parts.join(" / ") : "Utility";
}

function getUpgradeCost(roomDef, tier) {
  const mult = tier === 1 ? 1.5 : 2.3;
  const alloys = Math.round(((roomDef && roomDef.baseCost && roomDef.baseCost.alloys) || 25) * mult);
  return { alloys };
}

function getPotentialSynergies(row, col, roomType) {
  const hints = [];
  const grid = sim.state.grid;
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  const pairs = [
    ["geothermal", "aquifer", "Steam Turbine (+25% Power)"],
    ["conservatory", "aquifer", "Hydro-Bloom (+25% Food)"],
    ["foundry", "geothermal", "Superheated Forge (+30% Alloys)"],
    ["observatory", "atrium", "Eureka Lounge (+25% Science)"],
  ];
  for (const [dr, dc] of dirs) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr < 0 || nr >= grid.length || nc < 0 || nc >= grid[0].length) continue;
    const neighbor = grid[nr][nc];
    if (!neighbor || neighbor.status !== "built" || !neighbor.roomType) continue;
    const nt = neighbor.roomType;
    if (nt === roomType) {
      hints.push("Linked Conduit (+15% Output)");
    }
    for (const [a, b, label] of pairs) {
      if ((roomType === a && nt === b) || (roomType === b && nt === a)) {
        hints.push(label);
      }
    }
  }
  return [...new Set(hints)];
}

function getCellSynergies(row, col) {
  const list = sim.state.synergies || [];
  return list.filter(
    (s) =>
      (s.a && s.a[0] === row && s.a[1] === col) ||
      (s.b && s.b[0] === row && s.b[1] === col)
  );
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// ============================================================
// SELECTION & INSPECTOR RENDERING
// ============================================================
function closeDock() {
  activeDockTab = null;
  document.querySelectorAll(".dock-tab").forEach((t) => t.classList.remove("active"));
  elDockDrawer.classList.add("hidden");
  lastDockSignature = "";
}

function selectCell(row, col) {
  closeDock();
  selectedCell = { row, col };
  selectedColonistId = null;
  diorama.setHighlight(selectedCell, null);
  elInspector.classList.remove("hidden");
  lastInspectorSignature = "";
  renderInspector();
}

function selectColonist(id, focusOn3D = false) {
  closeDock();
  selectedColonistId = id;
  selectedCell = null;
  diorama.setHighlight(null, id);
  elInspector.classList.remove("hidden");
  lastInspectorSignature = "";
  renderInspector();
  if (focusOn3D) {
    const colObj = sim.state.colonists.find((c) => c.id === id);
    if (colObj && typeof colObj.row === "number" && typeof colObj.col === "number") {
      diorama.focusCell(colObj.row, colObj.col);
    }
  }
}

function clearSelection() {
  selectedCell = null;
  selectedColonistId = null;
  diorama.setHighlight(null, null);
  elInspector.classList.add("hidden");
  lastInspectorSignature = "";
}

function computeInspectorSignature() {
  if (selectedColonistId) {
    const c = sim.state.colonists.find((x) => x.id === selectedColonistId);
    if (!c) return "none";
    return `col:${c.id}:${c.state}:${Math.round(c.stamina)}:${Math.round(c.morale)}:${c.level}:${c.assignedCell ? `${c.assignedCell.row},${c.assignedCell.col}` : "idle"}`;
  }
  if (selectedCell) {
    const cell = sim.state.grid[selectedCell.row]?.[selectedCell.col];
    if (!cell) return "none";
    const res = sim.state.resources;
    const synCount = getCellSynergies(selectedCell.row, selectedCell.col).length;
    return `cell:${cell.row},${cell.col}:${cell.status}:${cell.roomType}:${cell.tier}:${cell.readyHarvest}:${cell.crisis ? cell.crisis.type : "ok"}:${Math.round((cell.productionProgress || 0) * 20)}:${(cell.workers || []).join(",")}:${Math.floor(res.alloys)}:${Math.floor(res.power)}:${synCount}`;
  }
  return "none";
}

function renderInspector() {
  const sig = computeInspectorSignature();
  if (sig === lastInspectorSignature) return;
  lastInspectorSignature = sig;

  if (selectedColonistId) {
    renderColonistInspector(selectedColonistId);
    return;
  }
  if (selectedCell) {
    const cell = sim.state.grid[selectedCell.row]?.[selectedCell.col];
    if (!cell) {
      clearSelection();
      return;
    }
    if (cell.status === "rock") {
      renderRockInspector(cell);
    } else if (cell.status === "empty") {
      renderEmptyCellInspector(cell);
    } else {
      renderBuiltRoomInspector(cell);
    }
    return;
  }
  elInspector.classList.add("hidden");
}

function renderRockInspector(cell) {
  const depthName = ["Upper Granite", "Alpine Shale", "Copper Seam", "Deep Basalt"][cell.row] || "Bedrock";
  const cost = cell.excavateCost ?? 20;
  const canAfford = sim.state.resources.alloys >= cost;
  const veinRow = cell.vein
    ? `<div class="meta-row"><span class="meta-label">Detected Vein</span><span class="meta-val" style="color:var(--accent-emerald)">${escapeHtml(cell.vein.label)} (+${cell.vein.excavateBonus} ${escapeHtml(String(cell.vein.resource || "").toUpperCase())})</span></div>`
    : "";

  elInspectorKicker.textContent = `LEVEL ${cell.row + 1} | SECTOR ${cell.col + 1}`;
  elInspectorTitle.textContent = "Unexcavated Rock";

  elInspectorBody.innerHTML = `
    <div class="insp-card">
      <div class="insp-section-title">Geological Survey</div>
      <div class="meta-row"><span class="meta-label">Stratum</span><span class="meta-val">${escapeHtml(depthName)}</span></div>
      ${veinRow}
      <div class="meta-row"><span class="meta-label">Excavation Cost</span><span class="meta-val">${cost} Alloys</span></div>
      <p class="insp-desc" style="margin-top:8px;">Clear this rock block to open a buildable subterranean chamber. Deeper strata unlock room for high-yield synergy clusters.</p>
    </div>
    <button class="action-btn btn-amber" id="insp-excavate-btn" ${canAfford ? "" : "disabled"}>
      <span>Excavate Cavern</span>
      <span class="cost-tag">${cost} ALY</span>
    </button>
  `;

  const btn = document.getElementById("insp-excavate-btn");
  if (btn) {
    btn.addEventListener("click", () => {
      const res = sim.excavate(cell.row, cell.col);
      if (res && res.ok) {
        audio.playExcavate();
        diorama.triggerEffect("excavate", cell.col, cell.row);
        showToast(res.msg || "Cavern excavated", "good");
        lastInspectorSignature = "";
        renderInspector();
      } else {
        audio.playAlert();
        showToast((res && res.msg) || "Cannot excavate", "warn");
      }
    });
  }
}

function renderEmptyCellInspector(cell) {
  elInspectorKicker.textContent = `LEVEL ${cell.row + 1} | SECTOR ${cell.col + 1}`;
  elInspectorTitle.textContent = "Excavated Cavern";

  const buildables = Object.values(ROOM_CATALOG).filter((r) => r.buildable);
  const alloys = sim.state.resources.alloys;

  const cardsHtml = buildables
    .map((room) => {
      const alloyCost = (room.baseCost && room.baseCost.alloys) || 0;
      const powerUpkeep = (room.baseCost && room.baseCost.power) || 0;
      const canAfford = alloys >= alloyCost;
      const hints = getPotentialSynergies(cell.row, cell.col, room.id);
      const hintsHtml = hints.length
        ? `<div class="synergy-chip-list">${hints.map((h) => `<span class="synergy-chip">+ ${escapeHtml(h)}</span>`).join("")}</div>`
        : "";
      const costStr = powerUpkeep > 0 ? `${alloyCost} ALY (-${powerUpkeep} PWR/m)` : `${alloyCost} ALY`;
      return `
        <button class="build-card" data-build-room="${escapeHtml(room.id)}" style="--room-color:${escapeHtml(room.color || "#22d3ee")}" ${canAfford ? "" : "disabled"}>
          <div class="build-head">
            <span class="build-name">${escapeHtml(room.name)}</span>
            <span class="build-stat-tag">${escapeHtml(room.stat || "ENG")}</span>
          </div>
          <div class="insp-desc">${escapeHtml(room.desc || "")}</div>
          <div class="build-meta">
            <span>${escapeHtml(formatProduces(room.produces))}</span>
            <span class="cost-tag">${costStr}</span>
          </div>
          ${hintsHtml}
        </button>
      `;
    })
    .join("");

  elInspectorBody.innerHTML = `
    <div class="insp-section-title">Select Module to Construct</div>
    <div class="build-list">${cardsHtml}</div>
  `;

  elInspectorBody.querySelectorAll("[data-build-room]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const roomType = btn.dataset.buildRoom;
      const res = sim.buildRoom(cell.row, cell.col, roomType);
      if (res && res.ok) {
        audio.playBuild();
        diorama.triggerEffect("build", cell.col, cell.row);
        showToast(res.msg || `Constructed ${ROOM_CATALOG[roomType]?.name || roomType}`, "good");
        lastInspectorSignature = "";
        renderInspector();
      } else {
        audio.playAlert();
        showToast((res && res.msg) || "Construction failed", "warn");
      }
    });
  });
}

function renderBuiltRoomInspector(cell) {
  const def = ROOM_CATALOG[cell.roomType] || {
    name: cell.roomType,
    desc: "",
    stat: "ENG",
    maxTier: 3,
    maxWorkers: 2,
    baseCost: { alloys: 25, power: 0 },
  };
  const tier = cell.tier || 1;
  const maxTier = def.maxTier || 3;
  const synergies = getCellSynergies(cell.row, cell.col);
  const workers = (cell.workers || [])
    .map((id) => sim.state.colonists.find((c) => c.id === id))
    .filter(Boolean);
  const availablePioneers = sim.state.colonists.filter(
    (c) =>
      c.state !== "expedition" &&
      !(cell.workers || []).includes(c.id)
  );
  const upgCost = getUpgradeCost(def, tier);
  const canUpgrade = tier < maxTier && sim.state.resources.alloys >= upgCost.alloys;

  elInspectorKicker.textContent = `LEVEL ${cell.row + 1} | SECTOR ${cell.col + 1} | TIER ${tier}/${maxTier}`;
  elInspectorTitle.textContent = def.name || cell.roomType;

  const crisisHtml = cell.crisis
    ? `
      <div class="crisis-banner">
        <div class="crisis-title">ALERT: ${escapeHtml(cell.crisis.label || cell.crisis.type)}</div>
        <div class="bar-track"><div class="bar-fill rose" style="width:${Math.round((cell.crisis.progress || 0) * 100)}%"></div></div>
        <button class="action-btn btn-danger" id="insp-crisis-btn">
          <span>Dispatch Crisis Response</span>
          <span>ACT NOW</span>
        </button>
      </div>
    `
    : "";

  const harvestHtml = cell.readyHarvest
    ? `
      <button class="action-btn btn-emerald" id="insp-harvest-btn">
        <span>Harvest Surplus Yield</span>
        <span>READY</span>
      </button>
    `
    : "";

  const synHtml = synergies.length
    ? `
      <div class="insp-card">
        <div class="insp-section-title">Active Synergies</div>
        <div class="synergy-chip-list">
          ${synergies.map((s) => `<span class="synergy-chip">${escapeHtml(s.name)} ${escapeHtml(s.bonusText || "")}</span>`).join("")}
        </div>
      </div>
    `
    : "";

  const workersHtml = workers.length
    ? workers
        .map(
          (w) => `
          <div class="worker-chip" data-inspect-col="${escapeHtml(w.id)}">
            <span style="display:flex;align-items:center;gap:6px;">
              <span class="role-dot" style="background:${escapeHtml(w.roleColor || w.color || "#38bdf8")}"></span>
              <strong>${escapeHtml(w.name)}</strong>
              <span style="color:var(--text-muted);font-size:11px;">(${escapeHtml(w.callsign || "")})</span>
            </span>
            <span style="font-family:var(--font-mono);font-size:11px;color:var(--accent-cyan);">${escapeHtml(def.stat || "ENG")} ${w.stats?.[def.stat] ?? ""}</span>
          </div>
        `
        )
        .join("")
    : `<p class="insp-desc">No pioneers assigned. Output runs at baseline automation.</p>`;

  const assignOptionsHtml =
    workers.length < (def.maxWorkers || 2) && availablePioneers.length > 0
      ? `
        <div style="display:flex;gap:6px;margin-top:8px;">
          <select class="dock-select" id="insp-assign-select">
            ${availablePioneers
              .map(
                (p) =>
                  `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(def.stat || "ENG")} ${p.stats?.[def.stat] ?? 0})</option>`
              )
              .join("")}
          </select>
          <button class="hud-btn accent-btn" id="insp-assign-btn">Assign</button>
        </div>
      `
      : "";

  const upgradeHtml =
    tier < maxTier
      ? `
        <button class="action-btn btn-amber" id="insp-upgrade-btn" ${canUpgrade ? "" : "disabled"}>
          <span>Upgrade to Tier ${tier + 1}</span>
          <span class="cost-tag">${upgCost.alloys} ALY</span>
        </button>
      `
      : `<div class="insp-card"><div class="meta-row"><span class="meta-label">Upgrade Status</span><span class="meta-val" style="color:var(--accent-emerald)">MAX TIER</span></div></div>`;

  elInspectorBody.innerHTML = `
    ${crisisHtml}
    ${harvestHtml}
    <div class="insp-card">
      <p class="insp-desc">${escapeHtml(def.desc || "")}</p>
      <div class="meta-row" style="margin-top:8px;"><span class="meta-label">Primary Stat</span><span class="meta-val">${escapeHtml(def.stat || "ENG")}</span></div>
      <div class="meta-row"><span class="meta-label">Output</span><span class="meta-val">${escapeHtml(formatProduces(def.produces))}</span></div>
      <div class="meta-row"><span class="meta-label">Cycle Progress</span><span class="meta-val">${Math.round((cell.productionProgress || 0) * 100)}%</span></div>
      <div class="bar-track" style="margin-top:4px;"><div class="bar-fill" style="width:${Math.round((cell.productionProgress || 0) * 100)}%"></div></div>
    </div>
    ${synHtml}
    <div class="insp-card">
      <div class="insp-section-title">Assigned Pioneers (${workers.length}/${def.maxWorkers || 2})</div>
      ${workersHtml}
      ${assignOptionsHtml}
    </div>
    ${upgradeHtml}
  `;

  const crisisBtn = document.getElementById("insp-crisis-btn");
  if (crisisBtn) {
    crisisBtn.addEventListener("click", () => {
      const res = sim.resolveCrisis(cell.row, cell.col);
      if (res && res.ok) {
        audio.playUpgrade();
        diorama.triggerEffect("crisis_fixed", cell.col, cell.row);
        showToast(res.msg || "Crisis resolved", "good");
        lastInspectorSignature = "";
        renderInspector();
      } else {
        showToast((res && res.msg) || "Could not resolve crisis", "warn");
      }
    });
  }

  const harvestBtn = document.getElementById("insp-harvest-btn");
  if (harvestBtn) {
    harvestBtn.addEventListener("click", () => {
      const res = sim.harvestRoom(cell.row, cell.col);
      if (res && res.ok) {
        audio.playHarvest();
        diorama.triggerEffect("harvest", cell.col, cell.row);
        showToast(res.msg || "Harvest collected", "good");
        lastInspectorSignature = "";
        renderInspector();
      }
    });
  }

  const upgBtn = document.getElementById("insp-upgrade-btn");
  if (upgBtn) {
    upgBtn.addEventListener("click", () => {
      const res = sim.upgradeRoom(cell.row, cell.col);
      if (res && res.ok) {
        audio.playUpgrade();
        diorama.triggerEffect("upgrade", cell.col, cell.row);
        showToast(res.msg || `Upgraded to Tier ${tier + 1}`, "good");
        lastInspectorSignature = "";
        renderInspector();
      } else {
        audio.playAlert();
        showToast((res && res.msg) || "Cannot upgrade", "warn");
      }
    });
  }

  const assignBtn = document.getElementById("insp-assign-btn");
  if (assignBtn) {
    assignBtn.addEventListener("click", () => {
      const select = document.getElementById("insp-assign-select");
      if (!select || !select.value) return;
      const res = sim.assignColonist(select.value, cell.row, cell.col);
      if (res && res.ok) {
        audio.playElevator();
        showToast(res.msg || "Pioneer assigned", "good");
        lastInspectorSignature = "";
        renderInspector();
      } else {
        showToast((res && res.msg) || "Assignment failed", "warn");
      }
    });
  }

  elInspectorBody.querySelectorAll("[data-inspect-col]").forEach((chip) => {
    chip.addEventListener("click", () => {
      audio.playClick();
      selectColonist(chip.dataset.inspectCol, false);
    });
  });
}

function renderColonistInspector(id) {
  const c = sim.state.colonists.find((x) => x.id === id);
  if (!c) {
    clearSelection();
    return;
  }
  const assignedCell = c.assignedCell
    ? sim.state.grid[c.assignedCell.row]?.[c.assignedCell.col]
    : null;
  const assignedRoomName =
    assignedCell && assignedCell.roomType
      ? ROOM_CATALOG[assignedCell.roomType]?.name || assignedCell.roomType
      : "Unassigned";

  elInspectorKicker.textContent = `EXOSUIT PIONEER | LVL ${c.level || 1}`;
  elInspectorTitle.textContent = `${c.name} "${c.callsign || ""}"`;

  const stats = c.stats || { ENG: 5, BIO: 5, SCI: 5, GRIT: 5 };
  const statEntries = [
    ["ENG", stats.ENG ?? 5, "amber"],
    ["BIO", stats.BIO ?? 5, "emerald"],
    ["SCI", stats.SCI ?? 5, "violet"],
    ["GRIT", stats.GRIT ?? 5, ""],
  ];

  elInspectorBody.innerHTML = `
    <div class="insp-card">
      <div class="meta-row">
        <span class="meta-label">Trait</span>
        <span class="meta-val" style="color:var(--accent-amber)">${escapeHtml(c.trait || "Steady")}</span>
      </div>
      <div class="meta-row">
        <span class="meta-label">Status</span>
        <span class="meta-val">${escapeHtml(String(c.state || "working").toUpperCase())}</span>
      </div>
      <div class="meta-row">
        <span class="meta-label">Assignment</span>
        <span class="meta-val">${escapeHtml(assignedRoomName)}</span>
      </div>
    </div>

    <div class="insp-card">
      <div class="insp-section-title">Suit Telemetry</div>
      <div class="meta-row"><span class="meta-label">Stamina</span><span class="meta-val">${Math.round(c.stamina ?? 100)}%</span></div>
      <div class="bar-track" style="margin-bottom:8px;"><div class="bar-fill emerald" style="width:${Math.round(c.stamina ?? 100)}%"></div></div>
      <div class="meta-row"><span class="meta-label">Morale</span><span class="meta-val">${Math.round(c.morale ?? 80)}%</span></div>
      <div class="bar-track"><div class="bar-fill amber" style="width:${Math.round(c.morale ?? 80)}%"></div></div>
    </div>

    <div class="insp-card">
      <div class="insp-section-title">Capabilities</div>
      <div class="stat-grid">
        ${statEntries
          .map(
            ([label, val, cls]) => `
            <div class="stat-box">
              <div class="stat-head"><span>${label}</span><span>${val}</span></div>
              <div class="bar-track"><div class="bar-fill ${cls}" style="width:${Math.min(100, val * 10)}%"></div></div>
            </div>
          `
          )
          .join("")}
      </div>
    </div>

    <div class="reassign-hint">
      Click any built room in the 3D cutaway to reassign ${escapeHtml(c.name)} there.
    </div>
  `;
}

// ============================================================
// BOTTOM DOCK DRAWERS (PIONEERS / EXPEDITIONS / TECH)
// ============================================================
function setDockTab(tabName) {
  if (activeDockTab === tabName) {
    closeDock();
    return;
  }
  clearSelection();
  activeDockTab = tabName;
  document.querySelectorAll(".dock-tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.tab === activeDockTab);
  });
  elDockDrawer.classList.remove("hidden");
  lastDockSignature = "";
  renderDock();
}

function computeDockSignature() {
  if (!activeDockTab) return "closed";
  if (activeDockTab === "pioneers") {
    return (
      "p:" +
      selectedColonistId +
      ":" +
      sim.state.colonists
        .map((c) => `${c.id}:${c.state}:${Math.round(c.stamina)}:${c.assignedCell ? `${c.assignedCell.row},${c.assignedCell.col}` : "-"}`)
        .join("|")
    );
  }
  if (activeDockTab === "expeditions") {
    return (
      "e:" +
      sim.state.expeditions
        .map((e) => `${e.id}:${Math.round(e.progress * 20)}:${e.completed}`)
        .join("|") +
      ":" +
      sim.state.colonists.filter((c) => c.state !== "expedition").length
    );
  }
  if (activeDockTab === "tech") {
    return (
      "t:" +
      (sim.state.unlockedTech || []).join(",") +
      ":" +
      Math.floor(sim.state.resources.science) +
      ":" +
      Math.floor(sim.state.resources.alloys)
    );
  }
  return activeDockTab;
}

function renderDock() {
  if (!activeDockTab) return;
  const sig = computeDockSignature();
  if (sig === lastDockSignature) return;
  lastDockSignature = sig;

  if (activeDockTab === "pioneers") {
    elDockTitle.textContent = "Exosuit Pioneers Roster";
    elDockContent.innerHTML = `
      <div class="pioneer-strip">
        ${sim.state.colonists
          .map((c) => {
            const cell = c.assignedCell
              ? sim.state.grid[c.assignedCell.row]?.[c.assignedCell.col]
              : null;
            const roomName =
              cell && cell.roomType
                ? ROOM_CATALOG[cell.roomType]?.name || cell.roomType
                : "Standby";
            return `
              <button class="pioneer-card ${selectedColonistId === c.id ? "selected" : ""}" data-pioneer-id="${escapeHtml(c.id)}">
                <div class="pioneer-top">
                  <span class="pioneer-name">
                    <span class="role-dot" style="background:${escapeHtml(c.roleColor || c.color || "#38bdf8")}"></span>
                    ${escapeHtml(c.name)}
                  </span>
                  <span class="pioneer-state">${escapeHtml(c.state || "idle")}</span>
                </div>
                <div class="pioneer-sub">${escapeHtml(c.callsign || "")} | ${escapeHtml(roomName)}</div>
                <div class="bar-track"><div class="bar-fill emerald" style="width:${Math.round(c.stamina ?? 100)}%"></div></div>
              </button>
            `;
          })
          .join("")}
      </div>
    `;
    elDockContent.querySelectorAll("[data-pioneer-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        audio.playClick();
        selectColonist(btn.dataset.pioneerId, true);
        lastDockSignature = "";
        renderDock();
      });
    });
    return;
  }

  if (activeDockTab === "expeditions") {
    elDockTitle.textContent = "Surface Expeditions";
    const idlePioneers = sim.state.colonists.filter((c) => c.state !== "expedition");

    const activeCards = (sim.state.expeditions || [])
      .map((exp) => {
        const col = sim.state.colonists.find((c) => c.id === exp.colonistId);
        const lastLog = exp.log && exp.log.length ? exp.log[exp.log.length - 1] : "Traversing alpine ridge...";
        return `
          <div class="dock-card">
            <div class="dock-card-head">
              <span class="dock-card-title">${escapeHtml(exp.title || exp.missionId)}</span>
              <span class="build-stat-tag">${exp.completed ? "COMPLETE" : `${Math.round((exp.progress || 0) * 100)}%`}</span>
            </div>
            <div class="insp-desc">${escapeHtml(col ? col.name : "Pioneer")} - ${escapeHtml(lastLog)}</div>
            <div class="bar-track"><div class="bar-fill amber" style="width:${Math.round((exp.progress || 0) * 100)}%"></div></div>
            ${
              exp.completed
                ? `<button class="action-btn btn-emerald" data-claim-exp="${escapeHtml(exp.id)}"><span>Claim Rewards</span><span>${escapeHtml(exp.rewardSummary || "CLAIM")}</span></button>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    const missionCards = EXPEDITION_MISSIONS.map((m) => {
      const savedChoice = selectedMissionPioneer[m.id];
      const options = idlePioneers
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.id === savedChoice ? "selected" : ""}>${escapeHtml(p.name)} (GRIT ${p.stats?.GRIT ?? 5})</option>`
        )
        .join("");
      return `
        <div class="dock-card">
          <div class="dock-card-head">
            <span class="dock-card-title">${escapeHtml(m.title || m.name || m.id)}</span>
            <span class="build-stat-tag">${escapeHtml(m.risk || m.difficulty || "SURFACE")}</span>
          </div>
          <div class="insp-desc">${escapeHtml(m.desc || "")}</div>
          <div style="display:flex;gap:6px;margin-top:4px;">
            <select class="dock-select" data-exp-select="${escapeHtml(m.id)}" ${idlePioneers.length ? "" : "disabled"}>
              ${idlePioneers.length ? options : "<option>No available pioneers</option>"}
            </select>
            <button class="hud-btn accent-btn" data-launch-mission="${escapeHtml(m.id)}" ${idlePioneers.length ? "" : "disabled"}>Launch</button>
          </div>
        </div>
      `;
    }).join("");

    elDockContent.innerHTML = `<div class="dock-grid">${activeCards}${missionCards}</div>`;

    elDockContent.querySelectorAll("[data-exp-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        selectedMissionPioneer[sel.dataset.expSelect] = sel.value;
      });
    });

    elDockContent.querySelectorAll("[data-launch-mission]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const missionId = btn.dataset.launchMission;
        const sel = elDockContent.querySelector(`[data-exp-select="${missionId}"]`);
        const colonistId = sel ? sel.value : null;
        if (!colonistId) return;
        const res = sim.launchExpedition(colonistId, missionId);
        if (res && res.ok) {
          audio.playElevator();
          showToast(res.msg || "Expedition launched", "good");
          lastDockSignature = "";
          renderDock();
        } else {
          audio.playAlert();
          showToast((res && res.msg) || "Launch failed", "warn");
        }
      });
    });

    elDockContent.querySelectorAll("[data-claim-exp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const res = sim.claimExpedition(btn.dataset.claimExp);
        if (res && res.ok) {
          audio.playHarvest();
          showToast(res.msg || "Expedition rewards claimed", "good");
          lastDockSignature = "";
          renderDock();
        }
      });
    });
    return;
  }

  if (activeDockTab === "tech") {
    elDockTitle.textContent = "Deep-Earth Tech Tree";
    const unlocked = new Set(sim.state.unlockedTech || []);
    const sci = sim.state.resources.science;
    const aly = sim.state.resources.alloys;

    elDockContent.innerHTML = `
      <div class="dock-grid">
        ${TECH_CATALOG.map((tech) => {
          const isUnlocked = unlocked.has(tech.id);
          const costSci = (tech.cost && tech.cost.science) || tech.scienceCost || 0;
          const costAly = (tech.cost && tech.cost.alloys) || tech.alloyCost || 0;
          const canAfford = !isUnlocked && sci >= costSci && aly >= costAly;
          const isBeacon = tech.id === "mountain_beacon";
          return `
            <div class="dock-card ${isUnlocked ? "unlocked" : ""} ${isBeacon ? "beacon-card" : ""}">
              <div class="dock-card-head">
                <span class="dock-card-title">${escapeHtml(tech.name || tech.id)}</span>
                <span class="build-stat-tag">${isUnlocked ? "UNLOCKED" : `${costSci} SCI | ${costAly} ALY`}</span>
              </div>
              <div class="insp-desc">${escapeHtml(tech.desc || "")}</div>
              ${
                isUnlocked
                  ? ""
                  : `<button class="action-btn ${isBeacon ? "btn-amber" : ""}" data-unlock-tech="${escapeHtml(tech.id)}" ${canAfford ? "" : "disabled"}>
                      <span>${isBeacon ? "Ignite Mountain Beacon" : "Research Tech"}</span>
                      <span class="cost-tag">${costSci} SCI</span>
                    </button>`
              }
            </div>
          `;
        }).join("")}
      </div>
    `;

    elDockContent.querySelectorAll("[data-unlock-tech]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const techId = btn.dataset.unlockTech;
        const res = sim.unlockTech(techId);
        if (res && res.ok) {
          if (techId === "mountain_beacon" || sim.state.milestoneWon) {
            audio.playVictory();
          } else {
            audio.playUpgrade();
          }
          showToast(res.msg || "Technology unlocked", "good");
          lastDockSignature = "";
          renderDock();
        } else {
          audio.playAlert();
          showToast((res && res.msg) || "Insufficient resources", "warn");
        }
      });
    });
  }
}

// ============================================================
// HUD TELEMETRY SYNC
// ============================================================
function syncHud() {
  const st = sim.state;
  elDay.textContent = `DAY ${String(st.day || 1).padStart(2, "0")}`;

  const weatherKey = st.weather || "clear";
  elWeather.textContent = formatWeather(weatherKey);
  elWeather.className = `pill weather-pill weather-${weatherKey}`;

  for (const key of RES_KEYS) {
    const val = Math.floor(st.resources[key] || 0);
    if (resValEls[key]) {
      resValEls[key].textContent = key === "morale" ? `${val}%` : `${val}`;
    }
    const rate = st.rates ? st.rates[key] || 0 : 0;
    if (resRateEls[key]) {
      resRateEls[key].textContent = formatRate(rate);
      resRateEls[key].className = `res-rate ${rate > 0.2 ? "pos" : rate < -0.2 ? "neg" : ""}`;
    }
  }

  elSynergyCount.textContent = String((st.synergies || []).length);
  elBadgePioneers.textContent = String((st.colonists || []).length);
  const readyExps = (st.expeditions || []).filter((e) => e.completed).length;
  elBadgeExpeditions.textContent =
    readyExps > 0 ? `${readyExps} READY` : String((st.expeditions || []).length);
  elBadgeTech.textContent = `${(st.unlockedTech || []).length}/${TECH_CATALOG.length}`;

  if (st.events && st.events.length > 0) {
    const latest = st.events[0].time >= st.events[st.events.length - 1].time
      ? st.events[0]
      : st.events[st.events.length - 1];
    if (latest && latest.id !== lastEventId) {
      lastEventId = latest.id;
      elTickerText.textContent = latest.text;
      elTickerDot.className = `ticker-dot ${latest.kind || "info"}`;
    }
  }

  if (st.milestoneWon && !victoryShown) {
    victoryShown = true;
    audio.playVictory();
    elVictoryModal.classList.remove("hidden");
  }

  renderInspector();
  renderDock();
}

// ============================================================
// POINTER & KEYBOARD CONTROLS
// ============================================================
let pointerDown = false;
let pointerButton = 0;
let pointerShift = false;
let startX = 0;
let startY = 0;
let lastX = 0;
let lastY = 0;
let dragged = false;

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("pointerdown", (e) => {
  dismissWelcome(false);
  pointerDown = true;
  pointerButton = e.button;
  pointerShift = e.shiftKey;
  startX = e.clientX;
  startY = e.clientY;
  lastX = e.clientX;
  lastY = e.clientY;
  dragged = false;
  canvas.classList.add("dragging");
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!pointerDown) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;

  if (Math.hypot(e.clientX - startX, e.clientY - startY) > 5) {
    dragged = true;
  }

  if (pointerButton === 2 || pointerShift) {
    diorama.panCamera(-dx * 0.015, dy * 0.015);
  } else if (pointerButton === 0) {
    diorama.orbitCamera(-dx * 0.0055, dy * 0.0045);
  }
});

canvas.addEventListener("pointerup", (e) => {
  if (!pointerDown) return;
  pointerDown = false;
  canvas.classList.remove("dragging");
  try {
    canvas.releasePointerCapture(e.pointerId);
  } catch {
    // ignore if capture was already released
  }

  if (!dragged && pointerButton === 0) {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    const hit = diorama.pickTarget(ndcX, ndcY);

    if (hit && hit.kind === "colonist") {
      audio.playClick();
      selectColonist(hit.id, false);
      return;
    }

    if (hit && hit.kind === "cell") {
      const targetCell = sim.state.grid[hit.row]?.[hit.col];
      if (selectedColonistId && targetCell && targetCell.status === "built") {
        const res = sim.assignColonist(selectedColonistId, hit.row, hit.col);
        if (res && res.ok) {
          audio.playElevator();
          showToast(res.msg || "Pioneer reassigned", "good");
          selectCell(hit.row, hit.col);
          return;
        }
      }
      audio.playClick();
      selectCell(hit.row, hit.col);
      return;
    }

    clearSelection();
  }
});

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    diorama.zoomCamera(e.deltaY * 0.012);
  },
  { passive: false }
);

const pressedKeys = new Set();

function captureScreenshot16x9() {
  diorama.render();
  const src = canvas;
  const targetW = 1920;
  const targetH = 1080;
  const off = document.createElement("canvas");
  off.width = targetW;
  off.height = targetH;
  const ctx = off.getContext("2d");
  ctx.fillStyle = "#080b12";
  ctx.fillRect(0, 0, targetW, targetH);

  const srcAspect = src.width / src.height;
  const dstAspect = targetW / targetH;
  let sx = 0;
  let sy = 0;
  let sw = src.width;
  let sh = src.height;
  if (srcAspect > dstAspect) {
    sw = src.height * dstAspect;
    sx = (src.width - sw) * 0.5;
  } else {
    sh = src.width / dstAspect;
    sy = (src.height - sh) * 0.5;
  }
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, targetW, targetH);

  const link = document.createElement("a");
  link.download = `substrata-mount-aegis-day${sim.state.day || 1}.png`;
  link.href = off.toDataURL("image/png");
  link.click();
  showToast("Saved 16:9 PNG screenshot", "good");
}

window.addEventListener("keydown", (e) => {
  const tag = e.target && e.target.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

  if (e.code === "F9") {
    e.preventDefault();
    captureScreenshot16x9();
    return;
  }
  if (e.code === "Space") {
    e.preventDefault();
    setSimSpeed(sim.state.speed === 0 ? lastNonZeroSpeed : 0);
    audio.playClick();
    return;
  }
  if (e.key === "1") {
    setCameraPreset("diorama");
    audio.playClick();
    return;
  }
  if (e.key === "2") {
    setCameraPreset("front");
    audio.playClick();
    return;
  }
  if (e.key === "3") {
    setCameraPreset("surface");
    audio.playClick();
    return;
  }
  if (e.key === "r" || e.key === "R") {
    setCameraPreset("diorama");
    audio.playClick();
    return;
  }
  if (e.key === "Escape") {
    if (!elHelpModal.classList.contains("hidden")) {
      elHelpModal.classList.add("hidden");
    } else if (selectedCell || selectedColonistId) {
      clearSelection();
    } else if (activeDockTab) {
      setDockTab(activeDockTab);
    }
    return;
  }
  pressedKeys.add(e.code);
});

window.addEventListener("keyup", (e) => {
  pressedKeys.delete(e.code);
});

// ============================================================
// HUD BUTTON WIRING
// ============================================================
document.getElementById("btn-start-command").addEventListener("click", () => {
  dismissWelcome(true);
  audio.playClick();
});

document.querySelectorAll("[data-speed]").forEach((btn) => {
  btn.addEventListener("click", () => {
    dismissWelcome(false);
    setSimSpeed(Number(btn.dataset.speed));
    audio.playClick();
  });
});

document.querySelectorAll("[data-cam]").forEach((btn) => {
  btn.addEventListener("click", () => {
    setCameraPreset(btn.dataset.cam);
    audio.playClick();
  });
});

document.getElementById("btn-auto-assign").addEventListener("click", () => {
  dismissWelcome(false);
  const res = sim.autoAssignAll();
  audio.playElevator();
  showToast((res && res.msg) || "Pioneers auto-assigned", "good");
  lastInspectorSignature = "";
  lastDockSignature = "";
  syncHud();
});

btnAudio.addEventListener("click", () => {
  audio.setEnabled(!audio.enabled);
  updateAudioButton();
  if (audio.enabled) audio.playClick();
});

document.getElementById("btn-help").addEventListener("click", () => {
  elHelpModal.classList.toggle("hidden");
  audio.playClick();
});

document.getElementById("btn-close-help").addEventListener("click", () => {
  elHelpModal.classList.add("hidden");
});

document.getElementById("btn-help-ok").addEventListener("click", () => {
  elHelpModal.classList.add("hidden");
});

document.getElementById("btn-reset-save").addEventListener("click", () => {
  sim.reset();
  victoryShown = false;
  clearSelection();
  elHelpModal.classList.add("hidden");
  showToast("Sanctuary reset to Day 1", "info");
  syncHud();
});

document.getElementById("btn-victory-continue").addEventListener("click", () => {
  elVictoryModal.classList.add("hidden");
});

document.getElementById("btn-victory-reset").addEventListener("click", () => {
  sim.reset();
  victoryShown = false;
  clearSelection();
  elVictoryModal.classList.add("hidden");
  showToast("New expedition initialized", "good");
  syncHud();
});

document.getElementById("btn-close-inspector").addEventListener("click", () => {
  clearSelection();
  audio.playClick();
});

document.getElementById("btn-close-dock").addEventListener("click", () => {
  if (activeDockTab) setDockTab(activeDockTab);
});

document.querySelectorAll(".dock-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    dismissWelcome(false);
    audio.playClick();
    setDockTab(tab.dataset.tab);
  });
});

// ============================================================
// RESIZE & MAIN LOOP
// ============================================================
function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  diorama.resize(w, h);
}
window.addEventListener("resize", handleResize);
handleResize();

// Expose QA & automation hook
window.__SUBSTRATA__ = {
  sim,
  diorama,
  setCameraPreset,
};

let prevTime = performance.now();
let elapsed = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.1, (now - prevTime) / 1000);
  prevTime = now;
  elapsed += dt;

  // Keyboard smooth camera motion
  if (pressedKeys.size > 0) {
    const panMode = pressedKeys.has("ShiftLeft") || pressedKeys.has("ShiftRight");
    const orbitSpeed = 1.15 * dt;
    const panSpeed = 4.2 * dt;
    if (pressedKeys.has("KeyA") || pressedKeys.has("ArrowLeft")) {
      if (panMode) diorama.panCamera(-panSpeed, 0);
      else diorama.orbitCamera(-orbitSpeed, 0);
    }
    if (pressedKeys.has("KeyD") || pressedKeys.has("ArrowRight")) {
      if (panMode) diorama.panCamera(panSpeed, 0);
      else diorama.orbitCamera(orbitSpeed, 0);
    }
    if (pressedKeys.has("KeyW") || pressedKeys.has("ArrowUp")) {
      if (panMode) diorama.panCamera(0, panSpeed);
      else diorama.orbitCamera(0, orbitSpeed * 0.7);
    }
    if (pressedKeys.has("KeyS") || pressedKeys.has("ArrowDown")) {
      if (panMode) diorama.panCamera(0, -panSpeed);
      else diorama.orbitCamera(0, -orbitSpeed * 0.7);
    }
  }

  // Advance simulation & trigger VFX/SFX
  const effects = sim.tick(dt);
  if (Array.isArray(effects)) {
    for (const fx of effects) {
      if (!fx) continue;
      diorama.triggerEffect(fx.type, fx.col, fx.row);
      if (fx.type === "crisis" || fx.type === "alert") audio.playAlert();
      else if (fx.type === "harvest") audio.playHarvest();
      else if (fx.type === "elevator") audio.playElevator();
    }
  }

  // Sync 3D diorama & render
  diorama.syncState(sim.state, dt, elapsed);
  diorama.render();

  // Throttled HUD sync (~6 Hz)
  if (now - lastUiSyncTime > 160) {
    lastUiSyncTime = now;
    syncHud();
  }
}

updateAudioButton();
syncHud();
requestAnimationFrame(animate);
