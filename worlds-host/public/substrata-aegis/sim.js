// Gameplay simulation engine for Substrata: Mount Aegis
// Pure ES module, zero external dependencies.

const SAVE_KEY = "substrata_aegis_save_v1";
const ROWS = 4;
const COLS = 4;
const COL_X = [-5.4, -2.2, 2.2, 5.4];
const ELEVATOR_X = 0;
const DAY_DURATION_SEC = 90;

function cellX(col) {
  return COL_X[col] ?? 0;
}

function cellY(row) {
  return 2.7 - row * 2.4;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function randInt(min, max) {
  return Math.floor(randRange(min, max + 1));
}

export const ROOM_CATALOG = {
  airlock: {
    id: "airlock",
    name: "Surface Airlock",
    category: "logistics",
    desc: "Pressurized mountain portal for surface expeditions and rover bays.",
    color: "#64748b",
    baseCost: { alloys: 40, power: 2 },
    buildable: false,
    stat: "GRIT",
    produces: { morale: 2 },
    maxWorkers: 2,
    maxTier: 3
  },
  geothermal: {
    id: "geothermal",
    name: "Geothermal Core",
    category: "power",
    desc: "Taps deep basalt heat veins to generate clean sanctuary power.",
    color: "#f59e0b",
    baseCost: { alloys: 35, power: 0 },
    buildable: true,
    stat: "ENG",
    produces: { power: 14 },
    maxWorkers: 2,
    maxTier: 3
  },
  conservatory: {
    id: "conservatory",
    name: "Bio-Conservatory",
    category: "sustenance",
    desc: "Bioluminescent aeroponic towers cultivating high-yield alpine crops.",
    color: "#10b981",
    baseCost: { alloys: 30, power: 4 },
    buildable: true,
    stat: "BIO",
    produces: { food: 12 },
    maxWorkers: 2,
    maxTier: 3
  },
  aquifer: {
    id: "aquifer",
    name: "Aquifer Cistern",
    category: "sustenance",
    desc: "Subterranean glacier-melt filtration and pressurized water loop.",
    color: "#06b6d4",
    baseCost: { alloys: 30, power: 4 },
    buildable: true,
    stat: "BIO",
    produces: { water: 12 },
    maxWorkers: 2,
    maxTier: 3
  },
  foundry: {
    id: "foundry",
    name: "Alloy Foundry",
    category: "industry",
    desc: "Automated smelter and robotic fabricator refining deep-earth ore.",
    color: "#f97316",
    baseCost: { alloys: 40, power: 6 },
    buildable: true,
    stat: "ENG",
    produces: { alloys: 10 },
    maxWorkers: 2,
    maxTier: 3
  },
  observatory: {
    id: "observatory",
    name: "Seismic Observatory",
    category: "research",
    desc: "Holographic strata scanner generating deep-earth telemetry and research.",
    color: "#8b5cf6",
    baseCost: { alloys: 45, power: 6 },
    buildable: true,
    stat: "SCI",
    produces: { science: 9 },
    maxWorkers: 2,
    maxTier: 3
  },
  atrium: {
    id: "atrium",
    name: "Hearth Atrium",
    category: "habitat",
    desc: "Warm tungsten living lounge that restores pioneer stamina and morale.",
    color: "#eab308",
    baseCost: { alloys: 35, power: 4 },
    buildable: true,
    stat: "GRIT",
    produces: { morale: 10 },
    maxWorkers: 2,
    maxTier: 3
  },
  storage: {
    id: "storage",
    name: "Alloy Storage",
    category: "logistics",
    desc: "Reinforced subterranean warehouse expanding resource caps and alloy yield.",
    color: "#94a3b8",
    baseCost: { alloys: 30, power: 2 },
    buildable: true,
    stat: "GRIT",
    produces: { alloys: 4 },
    maxWorkers: 2,
    maxTier: 3
  }
};

export const TECH_CATALOG = [
  {
    id: "magma_tap",
    name: "Magma Tap Conduits",
    cost: { science: 30, alloys: 40 },
    desc: "Deep thermal pipes boost Geothermal Core output by +35%."
  },
  {
    id: "hydro_reclaim",
    name: "Closed-Loop Hydro Reclaim",
    cost: { science: 40, alloys: 45 },
    desc: "Boosts Conservatory and Aquifer output by +30% and trims upkeep."
  },
  {
    id: "exo_boots",
    name: "Mag-Grip Exo Boots",
    cost: { science: 45, alloys: 55 },
    desc: "Pioneers move 45% faster, recover stamina quicker, and run expeditions 25% faster."
  },
  {
    id: "auto_drones",
    name: "Autonomous Harvest Drones",
    cost: { science: 60, alloys: 70 },
    desc: "Automatically harvests ready rooms and boosts Alloy Foundry output by +25%."
  },
  {
    id: "seismic_shield",
    name: "Seismic Dampener Grid",
    cost: { science: 75, alloys: 85 },
    desc: "Halves crisis impact, speeds crisis recovery, and boosts Observatory output by +25%."
  },
  {
    id: "mountain_beacon",
    name: "Mount Aegis Beacon",
    cost: { science: 110, alloys: 130 },
    desc: "Ignites the summit quantum relay to unite the alpine sanctuary network (Victory Milestone).",
    isVictory: true
  }
];

export const EXPEDITION_MISSIONS = [
  {
    id: "ridge_survey",
    title: "Ridge Survey",
    risk: "Low",
    duration: 28,
    staminaCost: 16,
    desc: "Quick alpine perimeter sweep for surface alloys and atmospheric telemetry.",
    rewards: { alloys: [22, 34], science: [12, 20] },
    recruitChance: 0.1
  },
  {
    id: "relay_salvage",
    title: "Relay Salvage",
    risk: "Medium",
    duration: 46,
    staminaCost: 28,
    desc: "Recover intact cores and optical relays from a snowbound weather station.",
    rewards: { alloys: [44, 66], science: [26, 40] },
    recruitChance: 0.22
  },
  {
    id: "crater_core",
    title: "Crater Core Dive",
    risk: "High",
    duration: 66,
    staminaCost: 42,
    desc: "High-altitude trek into the caldera fissure for rare ore, data, and stranded scouts.",
    rewards: { alloys: [78, 114], science: [46, 72] },
    recruitChance: 0.48
  }
];

const STARTING_PIONEERS = [
  {
    id: "p1",
    name: "Kira Solis",
    callsign: "VANGUARD",
    roleColor: "#f59e0b",
    trait: "Thermal Savant (+15% Power)",
    bonusRoom: "geothermal",
    stats: { ENG: 8, BIO: 4, SCI: 5, GRIT: 6 },
    startCell: { row: 0, col: 1 }
  },
  {
    id: "p2",
    name: "Taren Moss",
    callsign: "BOTANICA",
    roleColor: "#10b981",
    trait: "Greenhouse Whisperer (+15% Food)",
    bonusRoom: "conservatory",
    stats: { ENG: 4, BIO: 9, SCI: 5, GRIT: 5 },
    startCell: { row: 0, col: 2 }
  },
  {
    id: "p3",
    name: "Nadia Vex",
    callsign: "HYDROS",
    roleColor: "#06b6d4",
    trait: "Pressure Ace (+15% Water)",
    bonusRoom: "aquifer",
    stats: { ENG: 6, BIO: 7, SCI: 6, GRIT: 5 },
    startCell: { row: 0, col: 3 }
  },
  {
    id: "p4",
    name: "Dorian Rook",
    callsign: "ANVIL",
    roleColor: "#f97316",
    trait: "Forge Master (+15% Alloys)",
    bonusRoom: "foundry",
    stats: { ENG: 8, BIO: 3, SCI: 5, GRIT: 8 },
    startCell: { row: 1, col: 2 }
  },
  {
    id: "p5",
    name: "Sora Lind",
    callsign: "COMPASS",
    roleColor: "#8b5cf6",
    trait: "Trailblazer (+20% Expedition Speed)",
    bonusRoom: "observatory",
    stats: { ENG: 5, BIO: 5, SCI: 8, GRIT: 7 },
    startCell: { row: 1, col: 1 }
  }
];

const RECRUIT_POOL = [
  {
    id: "p6",
    name: "Maren Frost",
    callsign: "GLACIER",
    roleColor: "#38bdf8",
    trait: "Deep Bore Specialist (+15% Alloys)",
    bonusRoom: "foundry",
    stats: { ENG: 7, BIO: 5, SCI: 7, GRIT: 8 }
  },
  {
    id: "p7",
    name: "Calder Reed",
    callsign: "SEISMIC",
    roleColor: "#a78bfa",
    trait: "Strata Analyst (+15% Science)",
    bonusRoom: "observatory",
    stats: { ENG: 5, BIO: 6, SCI: 9, GRIT: 6 }
  },
  {
    id: "p8",
    name: "Yuki Tan",
    callsign: "BLOOM",
    roleColor: "#34d399",
    trait: "Aeroponic Architect (+15% Food)",
    bonusRoom: "conservatory",
    stats: { ENG: 5, BIO: 9, SCI: 7, GRIT: 5 }
  },
  {
    id: "p9",
    name: "Bram Orlov",
    callsign: "TURBINE",
    roleColor: "#fbbf24",
    trait: "Grid Warden (+15% Power)",
    bonusRoom: "geothermal",
    stats: { ENG: 9, BIO: 4, SCI: 6, GRIT: 8 }
  }
];

const DEEP_VEINS = {
  "2,0": { label: "Copper-Shale Vein", resource: "alloys", excavateBonus: 18 },
  "2,2": { label: "Glacial Aquifer Pocket", resource: "water", excavateBonus: 15 },
  "3,1": { label: "Magma Fissure", resource: "power", excavateBonus: 22 },
  "3,3": { label: "Quartz Telemetry Cavern", resource: "science", excavateBonus: 20 }
};

const WEATHER_CYCLE = ["clear", "dawn", "aurora", "ash_storm"];

const EXPEDITION_LOGS = {
  ridge_survey: [
    "Departed Mount Aegis Airlock into crisp alpine wind.",
    "Mapped wind-scoured granite ridge and tagged exposed alloy cache.",
    "Collected clean atmospheric core samples at Beacon Marker 4.",
    "Returned to ridge crest with full haul and intact exosuit seals."
  ],
  relay_salvage: [
    "Descended snowfield toward the buried northern relay mast.",
    "Cut through ice crust to extract intact optical telemetry blades.",
    "Bypassed frozen capacitor bank and recovered high-grade alloy struts.",
    "Pack sled loaded; homing in on Mount Aegis radio transponder."
  ],
  crater_core: [
    "Scaled the basalt lip overlooking the smoking caldera fissure.",
    "Anchored thermal grapple lines and descended into mineral shelf.",
    "Extracted rare crystalline core fragments and decoded stray distress ping.",
    "Ascended out of ash updraft; returning to Mount Aegis airlock."
  ]
};

export function createSimulation() {
  let nextEventId = 1;
  let nextExpId = 1;
  let pendingEffects = [];
  let crisisCooldown = 50;
  let weatherTimer = 42;
  let autoDroneTimer = 0;

  function makeInitialGrid() {
    const grid = [];
    for (let r = 0; r < ROWS; r += 1) {
      const row = [];
      for (let c = 0; c < COLS; c += 1) {
        const vein = DEEP_VEINS[`${r},${c}`] || null;
        row.push({
          row: r,
          col: c,
          status: "rock",
          excavateCost: r === 2 ? 25 + (c % 2) * 5 : 40 + (c % 2) * 5,
          roomType: null,
          tier: 1,
          workers: [],
          productionProgress: 0,
          readyHarvest: false,
          crisis: null,
          vein
        });
      }
      grid.push(row);
    }

    const startingRooms = [
      [0, 0, "airlock"],
      [0, 1, "geothermal"],
      [0, 2, "conservatory"],
      [0, 3, "aquifer"],
      [1, 1, "atrium"],
      [1, 2, "foundry"]
    ];
    for (const [r, c, roomType] of startingRooms) {
      grid[r][c].status = "built";
      grid[r][c].roomType = roomType;
      grid[r][c].tier = 1;
      grid[r][c].excavateCost = 0;
      grid[r][c].productionProgress = 0.35;
    }

    grid[1][0].status = "empty";
    grid[1][0].excavateCost = 0;
    grid[1][3].status = "empty";
    grid[1][3].excavateCost = 0;

    return grid;
  }

  function makeInitialColonists(grid) {
    return STARTING_PIONEERS.map((tpl) => {
      const { row, col } = tpl.startCell;
      grid[row][col].workers.push(tpl.id);
      return {
        id: tpl.id,
        name: tpl.name,
        callsign: tpl.callsign,
        roleColor: tpl.roleColor,
        trait: tpl.trait,
        bonusRoom: tpl.bonusRoom,
        stats: { ...tpl.stats },
        stamina: 92,
        morale: 86,
        xp: 0,
        level: 1,
        state: "working",
        row,
        col,
        x: cellX(col),
        y: cellY(row),
        targetRow: row,
        targetCol: col,
        assignedCell: { row, col },
        expeditionId: null
      };
    });
  }

  function createInitialState() {
    nextEventId = 1;
    nextExpId = 1;
    pendingEffects = [];
    crisisCooldown = 52;
    weatherTimer = 45;
    autoDroneTimer = 0;

    const grid = makeInitialGrid();
    const colonists = makeInitialColonists(grid);

    const state = {
      day: 1,
      timeOfDay: 0.28,
      speed: 1,
      weather: "clear",
      resources: {
        power: 72,
        food: 66,
        water: 68,
        alloys: 90,
        science: 22,
        morale: 84
      },
      caps: {
        power: 120,
        food: 120,
        water: 120,
        alloys: 250,
        science: 200,
        morale: 100
      },
      rates: {
        power: 0,
        food: 0,
        water: 0,
        alloys: 0,
        science: 0,
        morale: 0
      },
      grid,
      synergies: [],
      colonists,
      elevator: {
        y: cellY(0),
        targetY: cellY(0),
        busy: false
      },
      expeditions: [],
      unlockedTech: [],
      events: [
        {
          id: nextEventId++,
          text: "Mount Aegis Sanctuary online. 5 Exosuit Pioneers reporting for duty.",
          kind: "good",
          time: "Day 1"
        },
        {
          id: nextEventId++,
          text: "Hydro-Bloom synergy active on Level 1. Two caverns ready to build on Level 2.",
          kind: "info",
          time: "Day 1"
        }
      ],
      milestoneWon: false
    };

    return state;
  }

  const state = createInitialState();

  function hasTech(techId) {
    return state.unlockedTech.includes(techId);
  }

  function pushEvent(text, kind = "info") {
    state.events.unshift({
      id: nextEventId++,
      text,
      kind,
      time: `Day ${state.day}`
    });
    if (state.events.length > 6) {
      state.events.length = 6;
    }
  }

  function queueEffect(type, col, row) {
    pendingEffects.push({ type, col, row });
  }

  function getCell(row, col) {
    if (row < 0 || row >= ROWS || col < 0 || col >= COLS) return null;
    return state.grid[row][col];
  }

  function recomputeCaps() {
    let storagePower = 0;
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const cell = state.grid[r][c];
        if (cell.status === "built" && cell.roomType === "storage") {
          storagePower += cell.tier;
        }
      }
    }
    state.caps.power = 120 + storagePower * 35;
    state.caps.food = 120 + storagePower * 35;
    state.caps.water = 120 + storagePower * 35;
    state.caps.alloys = 250 + storagePower * 80;
    state.caps.science = 200 + storagePower * 60;
    state.caps.morale = 100;
  }

  function getPairSynergy(typeA, typeB) {
    if (!typeA || !typeB) return null;
    if (typeA === typeB) {
      return {
        name: "Linked Conduit",
        bonusText: "+15% Output",
        targetTypes: [typeA],
        mult: 0.15
      };
    }
    const pair = [typeA, typeB].sort().join("+");
    if (pair === "aquifer+geothermal") {
      return {
        name: "Steam Turbine",
        bonusText: "+25% Power",
        targetTypes: ["geothermal"],
        mult: 0.25
      };
    }
    if (pair === "aquifer+conservatory") {
      return {
        name: "Hydro-Bloom",
        bonusText: "+25% Food",
        targetTypes: ["conservatory"],
        mult: 0.25
      };
    }
    if (pair === "foundry+geothermal") {
      return {
        name: "Superheated Forge",
        bonusText: "+30% Alloys",
        targetTypes: ["foundry"],
        mult: 0.30
      };
    }
    if (pair === "atrium+observatory") {
      return {
        name: "Eureka Lounge",
        bonusText: "+25% Science",
        targetTypes: ["observatory"],
        mult: 0.25
      };
    }
    return null;
  }

  function recomputeSynergies() {
    const found = [];
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const cell = state.grid[r][c];
        if (cell.status !== "built" || !cell.roomType) continue;
        const neighbors = [
          [r, c + 1],
          [r + 1, c]
        ];
        for (const [nr, nc] of neighbors) {
          const other = getCell(nr, nc);
          if (!other || other.status !== "built" || !other.roomType) continue;
          const syn = getPairSynergy(cell.roomType, other.roomType);
          if (syn) {
            found.push({
              a: [r, c],
              b: [nr, nc],
              name: syn.name,
              bonusText: syn.bonusText
            });
          }
        }
      }
    }
    state.synergies = found;
  }

  function getCellSynergyMultiplier(row, col, roomType) {
    let bonus = 0;
    for (const syn of state.synergies) {
      const isA = syn.a[0] === row && syn.a[1] === col;
      const isB = syn.b[0] === row && syn.b[1] === col;
      if (!isA && !isB) continue;
      if (syn.name === "Linked Conduit") {
        bonus += 0.15;
      } else if (syn.name === "Steam Turbine" && roomType === "geothermal") {
        bonus += 0.25;
      } else if (syn.name === "Hydro-Bloom" && roomType === "conservatory") {
        bonus += 0.25;
      } else if (syn.name === "Superheated Forge" && roomType === "foundry") {
        bonus += 0.30;
      } else if (syn.name === "Eureka Lounge" && roomType === "observatory") {
        bonus += 0.25;
      }
    }
    return 1 + bonus;
  }

  function getRoomOutputPerMin(cell) {
    if (cell.status !== "built" || !cell.roomType) return {};
    const def = ROOM_CATALOG[cell.roomType];
    if (!def) return {};

    const tierMult = 1 + (cell.tier - 1) * 0.55;
    const synMult = getCellSynergyMultiplier(cell.row, cell.col, cell.roomType);
    const veinMult = cell.vein ? 1.15 : 1.0;

    // Worker contribution
    let workerMult = 0.45; // Automated baseline even without a pioneer
    let activeWorkers = 0;
    for (const cid of cell.workers) {
      const col = state.colonists.find((p) => p.id === cid);
      if (!col || col.state === "expedition") continue;
      if (col.state === "working" || col.state === "resting") {
        activeWorkers += 1;
        const statVal = col.stats[def.stat] || 5;
        const staminaFactor = 0.65 + (col.stamina / 100) * 0.35;
        const traitBonus = col.bonusRoom === cell.roomType ? 0.15 : 0;
        workerMult += (0.35 + statVal * 0.055 + traitBonus) * staminaFactor;
      }
    }

    // Tech bonuses
    let techMult = 1.0;
    if (cell.roomType === "geothermal" && hasTech("magma_tap")) techMult += 0.35;
    if ((cell.roomType === "conservatory" || cell.roomType === "aquifer") && hasTech("hydro_reclaim")) {
      techMult += 0.30;
    }
    if (cell.roomType === "foundry" && hasTech("auto_drones")) techMult += 0.25;
    if (cell.roomType === "observatory" && hasTech("seismic_shield")) techMult += 0.25;

    // Morale & crisis modifier
    const moraleMult = state.resources.morale >= 75 ? 1.1 : state.resources.morale < 35 ? 0.8 : 1.0;
    const crisisMult = cell.crisis ? (hasTech("seismic_shield") ? 0.65 : 0.35) : 1.0;
    const weatherMult =
      state.weather === "aurora" && cell.roomType === "observatory"
        ? 1.25
        : state.weather === "ash_storm" && cell.roomType === "airlock"
          ? 0.75
          : 1.0;

    const totalMult = tierMult * synMult * veinMult * workerMult * techMult * moraleMult * crisisMult * weatherMult;
    const out = {};
    for (const [res, baseAmt] of Object.entries(def.produces)) {
      out[res] = baseAmt * totalMult;
    }
    return { out, activeWorkers };
  }

  function computeRates() {
    const net = {
      power: 0,
      food: 0,
      water: 0,
      alloys: 0,
      science: 0,
      morale: 0
    };

    const hydroDiscount = hasTech("hydro_reclaim") ? 0.75 : 1.0;

    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const cell = state.grid[r][c];
        if (cell.status !== "built" || !cell.roomType) continue;
        const def = ROOM_CATALOG[cell.roomType];
        const { out } = getRoomOutputPerMin(cell);
        for (const [res, amt] of Object.entries(out)) {
          net[res] += amt;
        }
        // Room power upkeep
        if (def.baseCost.power > 0) {
          net.power -= def.baseCost.power * (0.45 + (cell.tier - 1) * 0.15);
        }
        // Active crisis drag
        if (cell.crisis) {
          const damp = hasTech("seismic_shield") ? 0.5 : 1.0;
          net.morale -= 2.2 * damp;
          if (cell.crisis.type === "overpressure") net.power -= 3.5 * damp;
          if (cell.crisis.type === "spores") net.food -= 3.0 * damp;
          if (cell.crisis.type === "tremor") net.alloys -= 2.0 * damp;
          if (cell.crisis.type === "storm") net.power -= 2.0 * damp;
        }
      }
    }

    // Pioneer sustenance upkeep
    const activePioneers = state.colonists.filter((p) => p.state !== "expedition").length;
    net.food -= activePioneers * 1.45 * hydroDiscount;
    net.water -= activePioneers * 1.45 * hydroDiscount;

    // Low resource morale drag
    if (state.resources.power < 10) net.morale -= 3.5;
    if (state.resources.food < 10) net.morale -= 3.5;
    if (state.resources.water < 10) net.morale -= 3.5;
    if (state.resources.morale > 88 && net.morale > 0) {
      net.morale *= 0.35;
    }

    for (const key of Object.keys(net)) {
      state.rates[key] = Math.round(net[key] * 10) / 10;
    }
    return net;
  }

  function addColonistXp(col, amount) {
    col.xp += amount;
    const needed = col.level * 50;
    if (col.xp >= needed) {
      col.xp -= needed;
      col.level += 1;
      const statKeys = ["ENG", "BIO", "SCI", "GRIT"];
      const pick = statKeys[col.level % statKeys.length];
      col.stats[pick] = Math.min(12, col.stats[pick] + 1);
      pushEvent(`${col.name} reached Level ${col.level} (+1 ${pick}).`, "good");
    }
  }

  function unassignColonistFromCell(col) {
    if (!col.assignedCell) return;
    const prev = getCell(col.assignedCell.row, col.assignedCell.col);
    if (prev) {
      prev.workers = prev.workers.filter((id) => id !== col.id);
    }
    col.assignedCell = null;
  }

  function updateColonistsAndElevator(simDt) {
    const walkSpeed = hasTech("exo_boots") ? 4.2 : 2.9;
    const elevatorSpeed = hasTech("exo_boots") ? 4.8 : 3.4;

    // Determine if anyone needs the elevator
    let rider = null;
    for (const col of state.colonists) {
      if (col.state === "expedition") continue;
      if (col.row !== col.targetRow && Math.abs(col.x - ELEVATOR_X) < 0.14) {
        rider = col;
        break;
      }
    }

    if (rider) {
      state.elevator.busy = true;
      const riderY = cellY(rider.row);
      const destY = cellY(rider.targetRow);

      if (rider.state !== "elevator") {
        // Call elevator to rider's floor
        state.elevator.targetY = riderY;
        const dy = state.elevator.targetY - state.elevator.y;
        const step = elevatorSpeed * simDt;
        if (Math.abs(dy) <= step) {
          state.elevator.y = state.elevator.targetY;
          rider.state = "elevator";
        } else {
          state.elevator.y += Math.sign(dy) * step;
        }
      } else {
        // Carry rider to target floor
        state.elevator.targetY = destY;
        const dy = state.elevator.targetY - state.elevator.y;
        const step = elevatorSpeed * simDt;
        if (Math.abs(dy) <= step) {
          state.elevator.y = destY;
          rider.y = destY;
          rider.row = rider.targetRow;
          rider.state = "walking";
        } else {
          state.elevator.y += Math.sign(dy) * step;
          rider.y = state.elevator.y;
        }
      }
    } else {
      state.elevator.busy = false;
    }

    for (const col of state.colonists) {
      if (col.state === "expedition") {
        col.x = cellX(0) - 0.6;
        col.y = cellY(0);
        continue;
      }

      if (col.state === "elevator") {
        col.x = ELEVATOR_X;
        continue;
      }

      const targetCell = getCell(col.targetRow, col.targetCol);
      let slotOffset = 0;
      if (targetCell && targetCell.workers.length > 1) {
        const idx = targetCell.workers.indexOf(col.id);
        slotOffset = idx === 0 ? -0.42 : 0.42;
      }
      const destX = cellX(col.targetCol) + slotOffset;

      if (col.row !== col.targetRow) {
        // Walk toward elevator shaft at x = 0
        col.state = "walking";
        const dx = ELEVATOR_X - col.x;
        const step = walkSpeed * simDt;
        if (Math.abs(dx) <= step) {
          col.x = ELEVATOR_X;
        } else {
          col.x += Math.sign(dx) * step;
        }
        col.y = cellY(col.row);
      } else if (Math.abs(destX - col.x) > 0.08) {
        col.state = "walking";
        const dx = destX - col.x;
        const step = walkSpeed * simDt;
        if (Math.abs(dx) <= step) {
          col.x = destX;
          col.col = col.targetCol;
        } else {
          col.x += Math.sign(dx) * step;
        }
        col.y = cellY(col.row);
      } else {
        col.x = destX;
        col.y = cellY(col.targetRow);
        col.row = col.targetRow;
        col.col = col.targetCol;
        const inAtrium = targetCell && targetCell.roomType === "atrium";
        col.state = inAtrium && col.stamina < 95 ? "resting" : "working";
      }

      // Stamina & personal morale updates
      const restBonus = hasTech("exo_boots") ? 1.35 : 1.0;
      if (col.state === "resting") {
        col.stamina = clamp(col.stamina + 4.5 * restBonus * simDt, 0, 100);
        col.morale = clamp(col.morale + 1.8 * simDt, 0, 100);
      } else if (col.state === "working") {
        const inAtrium = targetCell && targetCell.roomType === "atrium";
        if (inAtrium) {
          col.stamina = clamp(col.stamina + 3.2 * restBonus * simDt, 0, 100);
        } else {
          col.stamina = clamp(col.stamina - 0.32 * simDt, 20, 100);
        }
        col.morale = clamp(
          col.morale + (state.resources.morale - col.morale) * 0.04 * simDt,
          10,
          100
        );
      }
    }
  }

  function spawnCrisis() {
    // Max 1 active crisis at a time
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        if (state.grid[r][c].crisis) return;
      }
    }

    const candidates = [];
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const cell = state.grid[r][c];
        if (cell.status === "built" && cell.roomType) {
          candidates.push(cell);
        }
      }
    }
    if (candidates.length === 0) return;

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    let type = "tremor";
    let label = "Subterranean Tremor";
    if (chosen.roomType === "geothermal" || chosen.roomType === "foundry") {
      type = "overpressure";
      label = "Thermal Overpressure";
    } else if (chosen.roomType === "conservatory" || chosen.roomType === "aquifer") {
      type = "spores";
      label = "Bioluminescent Spore Bloom";
    } else if (chosen.roomType === "airlock" || state.weather === "ash_storm") {
      type = "storm";
      label = "Ash Seal Breach";
    }

    chosen.crisis = {
      type,
      progress: 0.08,
      label
    };
    const roomName = ROOM_CATALOG[chosen.roomType]?.name || chosen.roomType;
    pushEvent(`ALERT: ${label} detected in ${roomName} (L${chosen.row + 1}-C${chosen.col + 1})!`, "warn");
  }

  function updateExpeditions(simDt) {
    const speedMult = hasTech("exo_boots") ? 1.25 : 1.0;

    for (const exp of state.expeditions) {
      if (exp.completed) continue;
      const pioneer = state.colonists.find((p) => p.id === exp.colonistId);
      const traitSpeed = pioneer && pioneer.callsign === "COMPASS" ? 1.2 : 1.0;
      const prevProg = exp.progress;
      exp.progress = clamp(exp.progress + (simDt * speedMult * traitSpeed) / exp.duration, 0, 1);

      const logLines = EXPEDITION_LOGS[exp.missionId] || EXPEDITION_LOGS.ridge_survey;
      const thresholds = [0.33, 0.66, 0.99];
      thresholds.forEach((th, idx) => {
        if (prevProg < th && exp.progress >= th && logLines[idx + 1]) {
          exp.log.push(logLines[idx + 1]);
        }
      });

      if (exp.progress >= 1) {
        exp.completed = true;
        const mission = EXPEDITION_MISSIONS.find((m) => m.id === exp.missionId);
        const alloys = randInt(mission.rewards.alloys[0], mission.rewards.alloys[1]);
        const science = randInt(mission.rewards.science[0], mission.rewards.science[1]);
        const gritBonus = pioneer ? Math.round(pioneer.stats.GRIT * 1.5) : 0;
        const totalAlloys = alloys + gritBonus;
        const recruit =
          Math.random() < mission.recruitChance &&
          state.colonists.length < STARTING_PIONEERS.length + RECRUIT_POOL.length;

        exp._rewards = {
          alloys: totalAlloys,
          science,
          recruit
        };
        exp.rewardSummary = `+${totalAlloys} Alloys, +${science} Science${recruit ? " + New Pioneer!" : ""}`;
        pushEvent(`Expedition "${exp.title}" returned! Ready to claim (${exp.rewardSummary}).`, "good");
      }
    }
  }

  function updateWeather(simDt) {
    weatherTimer -= simDt;
    if (weatherTimer <= 0) {
      weatherTimer = randRange(36, 62);
      const nextIdx = (WEATHER_CYCLE.indexOf(state.weather) + 1) % WEATHER_CYCLE.length;
      state.weather = WEATHER_CYCLE[nextIdx];
      if (state.weather === "aurora") {
        pushEvent("Alpine Aurora illuminating Mount Aegis (+25% Observatory output).", "good");
      } else if (state.weather === "ash_storm") {
        pushEvent("Volcanic ash squall sweeping the ridge. Airlock seals reinforced.", "warn");
      }
    }
  }

  function canExcavateCell(row, col) {
    const cell = getCell(row, col);
    if (!cell || cell.status !== "rock") return false;
    const adj = [
      getCell(row - 1, col),
      getCell(row + 1, col),
      getCell(row, col - 1),
      getCell(row, col + 1)
    ];
    return adj.some((n) => n && n.status !== "rock");
  }

  // Initialize derived values
  recomputeCaps();
  recomputeSynergies();
  computeRates();

  return {
    state,

    tick(dt) {
      const clampedDt = clamp(Number(dt) || 0, 0, 0.25);
      const effects = pendingEffects.splice(0, pendingEffects.length);

      if (state.speed === 0 || clampedDt <= 0) {
        return effects;
      }

      const simDt = clampedDt * state.speed;

      // Advance day & timeOfDay
      state.timeOfDay += simDt / DAY_DURATION_SEC;
      if (state.timeOfDay >= 1) {
        state.timeOfDay -= 1;
        state.day += 1;
        pushEvent(`Dawn of Day ${state.day} at Mount Aegis Sanctuary.`, "info");
      }

      updateWeather(simDt);
      updateColonistsAndElevator(simDt);
      updateExpeditions(simDt);

      // Compute & apply per-minute rates
      const netPerMin = computeRates();
      const dtMin = simDt / 60;
      for (const [res, rate] of Object.entries(netPerMin)) {
        state.resources[res] = clamp(
          state.resources[res] + rate * dtMin,
          0,
          state.caps[res]
        );
      }

      // Advance room production progress & handle active crises
      const droneEnabled = hasTech("auto_drones");
      if (droneEnabled) autoDroneTimer += simDt;

      for (let r = 0; r < ROWS; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          const cell = state.grid[r][c];
          if (cell.status !== "built" || !cell.roomType) continue;

          if (cell.crisis) {
            const workersOnSite = cell.workers.filter((id) => {
              const p = state.colonists.find((x) => x.id === id);
              return p && p.row === r && p.col === c && p.state !== "expedition";
            }).length;
            const resolveRate = (0.015 + workersOnSite * 0.045) * (hasTech("seismic_shield") ? 1.25 : 1.0);
            cell.crisis.progress = clamp(cell.crisis.progress + resolveRate * simDt, 0, 1);
            if (cell.crisis.progress >= 1) {
              const label = cell.crisis.label;
              cell.crisis = null;
              state.resources.morale = clamp(state.resources.morale + 4, 0, state.caps.morale);
              pushEvent(`Pioneers stabilized ${label} on L${r + 1}-C${c + 1}.`, "good");
              effects.push({ type: "crisis_fixed", col: c, row: r });
            }
          } else if (!cell.readyHarvest && cell.roomType !== "airlock") {
            const hasWorker = cell.workers.length > 0;
            const speed = (hasWorker ? 0.055 : 0.025) * (1 + (cell.tier - 1) * 0.2);
            cell.productionProgress = clamp(cell.productionProgress + speed * simDt, 0, 1);
            if (cell.productionProgress >= 1) {
              cell.readyHarvest = true;
            }
          }

          if (droneEnabled && cell.readyHarvest && autoDroneTimer >= 1.8) {
            const res = this.harvestRoom(r, c);
            if (res.ok) {
              effects.push({ type: "harvest", col: c, row: r });
            }
          }
        }
      }
      if (autoDroneTimer >= 1.8) autoDroneTimer = 0;

      // Occasional fun crises (~every 45-70s when speed > 0)
      crisisCooldown -= simDt;
      if (crisisCooldown <= 0) {
        spawnCrisis();
        crisisCooldown = randRange(46, 68);
      }

      // Flush any effects queued during tick
      if (pendingEffects.length > 0) {
        effects.push(...pendingEffects.splice(0, pendingEffects.length));
      }

      return effects;
    },

    excavate(row, col) {
      const cell = getCell(row, col);
      if (!cell) return { ok: false, msg: "Invalid cavern coordinates." };
      if (cell.status !== "rock") return { ok: false, msg: "Cavern is already excavated." };
      if (!canExcavateCell(row, col)) {
        return { ok: false, msg: "Excavate an adjacent cavern above or beside this rock first." };
      }
      if (state.resources.alloys < cell.excavateCost) {
        return { ok: false, msg: `Need ${cell.excavateCost} Alloys to excavate.` };
      }

      state.resources.alloys -= cell.excavateCost;
      cell.status = "empty";
      cell.excavateCost = 0;

      let bonusText = "";
      if (cell.vein) {
        const resKey = cell.vein.resource;
        if (state.resources[resKey] !== undefined) {
          state.resources[resKey] = clamp(
            state.resources[resKey] + cell.vein.excavateBonus,
            0,
            state.caps[resKey]
          );
        }
        bonusText = ` Discovered ${cell.vein.label} (+${cell.vein.excavateBonus} ${resKey})!`;
      }

      queueEffect("excavate", col, row);
      pushEvent(`Excavated cavern L${row + 1}-C${col + 1}.${bonusText}`, "good");
      return { ok: true, msg: `Cavern excavated!${bonusText}` };
    },

    buildRoom(row, col, roomType) {
      const cell = getCell(row, col);
      const def = ROOM_CATALOG[roomType];
      if (!cell) return { ok: false, msg: "Invalid cell." };
      if (!def || !def.buildable) return { ok: false, msg: "Room type is not buildable." };
      if (cell.status !== "empty") return { ok: false, msg: "Select an empty excavated cavern to build." };
      if (state.resources.alloys < def.baseCost.alloys) {
        return { ok: false, msg: `Need ${def.baseCost.alloys} Alloys to build ${def.name}.` };
      }

      state.resources.alloys -= def.baseCost.alloys;
      cell.status = "built";
      cell.roomType = roomType;
      cell.tier = 1;
      cell.productionProgress = 0.15;
      cell.readyHarvest = false;
      cell.crisis = null;

      recomputeCaps();
      recomputeSynergies();
      computeRates();
      queueEffect("build", col, row);
      pushEvent(`Constructed ${def.name} at L${row + 1}-C${col + 1}.`, "good");
      return { ok: true, msg: `Built ${def.name}.` };
    },

    upgradeRoom(row, col) {
      const cell = getCell(row, col);
      if (!cell || cell.status !== "built" || !cell.roomType) {
        return { ok: false, msg: "Select a built room to upgrade." };
      }
      const def = ROOM_CATALOG[cell.roomType];
      if (cell.tier >= def.maxTier) {
        return { ok: false, msg: `${def.name} is already at maximum Tier ${def.maxTier}.` };
      }
      const cost = Math.round(def.baseCost.alloys * (cell.tier === 1 ? 1.5 : 2.3));
      if (state.resources.alloys < cost) {
        return { ok: false, msg: `Need ${cost} Alloys to upgrade ${def.name} to Tier ${cell.tier + 1}.` };
      }

      state.resources.alloys -= cost;
      cell.tier += 1;
      recomputeCaps();
      computeRates();
      queueEffect("upgrade", col, row);
      pushEvent(`Upgraded ${def.name} (L${row + 1}-C${col + 1}) to Tier ${cell.tier}.`, "good");
      return { ok: true, msg: `Upgraded to Tier ${cell.tier}.` };
    },

    harvestRoom(row, col) {
      const cell = getCell(row, col);
      if (!cell || cell.status !== "built" || !cell.roomType) {
        return { ok: false, msg: "No built room here." };
      }
      if (!cell.readyHarvest) {
        return { ok: false, msg: "Room production cycle is not ready yet." };
      }

      const { out } = getRoomOutputPerMin(cell);
      const gainedParts = [];
      for (const [res, perMin] of Object.entries(out)) {
        const burst = Math.max(4, Math.round(perMin * 0.65));
        state.resources[res] = clamp(state.resources[res] + burst, 0, state.caps[res]);
        gainedParts.push(`+${burst} ${res}`);
      }

      for (const cid of cell.workers) {
        const p = state.colonists.find((x) => x.id === cid);
        if (p) addColonistXp(p, 14);
      }

      cell.productionProgress = 0;
      cell.readyHarvest = false;
      queueEffect("harvest", col, row);
      const summary = gainedParts.join(", ");
      pushEvent(`Harvested ${ROOM_CATALOG[cell.roomType].name}: ${summary}.`, "good");
      return { ok: true, msg: `Harvested ${summary}` };
    },

    assignColonist(colonistId, row, col) {
      const pioneer = state.colonists.find((p) => p.id === colonistId);
      const cell = getCell(row, col);
      if (!pioneer) return { ok: false, msg: "Pioneer not found." };
      if (pioneer.state === "expedition") {
        return { ok: false, msg: `${pioneer.name} is currently on a surface expedition.` };
      }
      if (!cell || cell.status !== "built" || !cell.roomType) {
        return { ok: false, msg: "Can only assign pioneers to built rooms." };
      }
      if (cell.workers.includes(pioneer.id)) {
        return { ok: true, msg: `${pioneer.name} is already assigned here.` };
      }

      const def = ROOM_CATALOG[cell.roomType];
      if (cell.workers.length >= def.maxWorkers) {
        // Swap out the first worker if full
        const displacedId = cell.workers.shift();
        const displaced = state.colonists.find((p) => p.id === displacedId);
        if (displaced) {
          displaced.assignedCell = null;
        }
      }

      unassignColonistFromCell(pioneer);
      cell.workers.push(pioneer.id);
      pioneer.assignedCell = { row, col };
      pioneer.targetRow = row;
      pioneer.targetCol = col;
      if (pioneer.row !== row || pioneer.col !== col) {
        pioneer.state = "walking";
      }

      computeRates();
      pushEvent(`Assigned ${pioneer.name} to ${def.name} (L${row + 1}-C${col + 1}).`, "info");
      return { ok: true, msg: `Assigned ${pioneer.name} to ${def.name}.` };
    },

    autoAssignAll() {
      const available = state.colonists.filter((p) => p.state !== "expedition");
      const builtRooms = [];
      for (let r = 0; r < ROWS; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          const cell = state.grid[r][c];
          if (cell.status === "built" && cell.roomType && cell.roomType !== "airlock") {
            cell.workers = [];
            builtRooms.push(cell);
          }
        }
      }
      for (const p of available) {
        p.assignedCell = null;
      }

      // Prioritize rooms by highest matching stat + crisis urgency
      const remaining = [...available];
      builtRooms.sort((a, b) => (b.crisis ? 1 : 0) - (a.crisis ? 1 : 0));

      for (const room of builtRooms) {
        if (remaining.length === 0) break;
        const def = ROOM_CATALOG[room.roomType];
        let bestIdx = 0;
        let bestScore = -1;
        remaining.forEach((p, idx) => {
          const statScore = (p.stats[def.stat] || 5) + (p.bonusRoom === room.roomType ? 3 : 0);
          if (statScore > bestScore) {
            bestScore = statScore;
            bestIdx = idx;
          }
        });
        const chosen = remaining.splice(bestIdx, 1)[0];
        room.workers.push(chosen.id);
        chosen.assignedCell = { row: room.row, col: room.col };
        chosen.targetRow = room.row;
        chosen.targetCol = room.col;
        if (chosen.row !== room.row || chosen.col !== room.col) {
          chosen.state = "walking";
        }
      }

      // Assign any leftover pioneers to second slots
      for (const p of remaining) {
        let bestRoom = null;
        let bestScore = -1;
        for (const room of builtRooms) {
          const def = ROOM_CATALOG[room.roomType];
          if (room.workers.length >= def.maxWorkers) continue;
          const score = (p.stats[def.stat] || 5) + (p.bonusRoom === room.roomType ? 3 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestRoom = room;
          }
        }
        if (bestRoom) {
          bestRoom.workers.push(p.id);
          p.assignedCell = { row: bestRoom.row, col: bestRoom.col };
          p.targetRow = bestRoom.row;
          p.targetCol = bestRoom.col;
          if (p.row !== bestRoom.row || p.col !== bestRoom.col) {
            p.state = "walking";
          }
        }
      }

      computeRates();
      pushEvent("Auto-assigned Exosuit Pioneers to optimal sanctuary stations.", "good");
      return { ok: true, msg: "Pioneers auto-assigned by specialty." };
    },

    launchExpedition(colonistId, missionId) {
      const pioneer = state.colonists.find((p) => p.id === colonistId);
      const mission = EXPEDITION_MISSIONS.find((m) => m.id === missionId);
      if (!pioneer) return { ok: false, msg: "Select a pioneer first." };
      if (!mission) return { ok: false, msg: "Mission not found." };
      if (pioneer.state === "expedition") {
        return { ok: false, msg: `${pioneer.name} is already on an expedition.` };
      }
      if (pioneer.stamina < mission.staminaCost) {
        return { ok: false, msg: `${pioneer.name} needs at least ${mission.staminaCost} stamina.` };
      }

      unassignColonistFromCell(pioneer);
      pioneer.stamina = clamp(pioneer.stamina - mission.staminaCost, 10, 100);
      pioneer.state = "expedition";
      pioneer.row = 0;
      pioneer.col = 0;
      pioneer.targetRow = 0;
      pioneer.targetCol = 0;

      const expId = `exp_${nextExpId++}`;
      pioneer.expeditionId = expId;

      const initialLog = (EXPEDITION_LOGS[mission.id] || EXPEDITION_LOGS.ridge_survey)[0];
      state.expeditions.push({
        id: expId,
        colonistId: pioneer.id,
        missionId: mission.id,
        title: mission.title,
        progress: 0,
        duration: mission.duration,
        log: [initialLog],
        completed: false,
        rewardSummary: "In progress..."
      });

      computeRates();
      pushEvent(`${pioneer.name} departed on ${mission.title} (${mission.risk} Risk).`, "info");
      return { ok: true, msg: `Launched ${mission.title} with ${pioneer.name}.` };
    },

    claimExpedition(expId) {
      const idx = state.expeditions.findIndex((e) => e.id === expId);
      if (idx === -1) return { ok: false, msg: "Expedition not found." };
      const exp = state.expeditions[idx];
      if (!exp.completed) return { ok: false, msg: "Expedition is still underway." };

      const rewards = exp._rewards || { alloys: 30, science: 15, recruit: false };
      state.resources.alloys = clamp(state.resources.alloys + rewards.alloys, 0, state.caps.alloys);
      state.resources.science = clamp(state.resources.science + rewards.science, 0, state.caps.science);
      state.resources.morale = clamp(state.resources.morale + 5, 0, state.caps.morale);

      const pioneer = state.colonists.find((p) => p.id === exp.colonistId);
      if (pioneer) {
        pioneer.state = "working";
        pioneer.expeditionId = null;
        pioneer.row = 0;
        pioneer.col = 0;
        pioneer.x = cellX(0);
        pioneer.y = cellY(0);
        pioneer.targetRow = 1;
        pioneer.targetCol = 1;
        addColonistXp(pioneer, 28);
      }

      let recruitMsg = "";
      if (rewards.recruit) {
        const takenIds = new Set(state.colonists.map((p) => p.id));
        const nextRecruit = RECRUIT_POOL.find((r) => !takenIds.has(r.id));
        if (nextRecruit) {
          state.colonists.push({
            id: nextRecruit.id,
            name: nextRecruit.name,
            callsign: nextRecruit.callsign,
            roleColor: nextRecruit.roleColor,
            trait: nextRecruit.trait,
            bonusRoom: nextRecruit.bonusRoom,
            stats: { ...nextRecruit.stats },
            stamina: 95,
            morale: 90,
            xp: 0,
            level: 1,
            state: "walking",
            row: 0,
            col: 0,
            x: cellX(0),
            y: cellY(0),
            targetRow: 1,
            targetCol: 1,
            assignedCell: null,
            expeditionId: null
          });
          recruitMsg = ` Recruited ${nextRecruit.name} (${nextRecruit.callsign})!`;
        }
      }

      state.expeditions.splice(idx, 1);
      queueEffect("harvest", 0, 0);
      computeRates();
      pushEvent(`Claimed ${exp.title}: +${rewards.alloys} Alloys, +${rewards.science} Science.${recruitMsg}`, "good");
      return { ok: true, msg: `Claimed +${rewards.alloys} Alloys, +${rewards.science} Science.${recruitMsg}` };
    },

    resolveCrisis(row, col) {
      const cell = getCell(row, col);
      if (!cell || !cell.crisis) {
        return { ok: false, msg: "No active crisis in this room." };
      }

      // Dispatch nearest available pioneer
      let nearest = null;
      let bestDist = Infinity;
      for (const p of state.colonists) {
        if (p.state === "expedition") continue;
        const dist = Math.abs(p.row - row) + Math.abs(p.col - col);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = p;
        }
      }
      if (nearest) {
        nearest.targetRow = row;
        nearest.targetCol = col;
        if (nearest.row !== row || nearest.col !== col) {
          nearest.state = "walking";
        }
        addColonistXp(nearest, 16);
      }

      cell.crisis.progress = clamp(cell.crisis.progress + 0.55, 0, 1);
      if (cell.crisis.progress >= 1) {
        const label = cell.crisis.label;
        cell.crisis = null;
        state.resources.morale = clamp(state.resources.morale + 6, 0, state.caps.morale);
        queueEffect("crisis_fixed", col, row);
        computeRates();
        pushEvent(`Crisis resolved! ${label} cleared at L${row + 1}-C${col + 1}.`, "good");
        return { ok: true, msg: `${label} resolved!` };
      }

      pushEvent(`Dispatched ${nearest ? nearest.name : "response team"} to contain ${cell.crisis.label}.`, "info");
      return { ok: true, msg: `Containment boosted (${Math.round(cell.crisis.progress * 100)}%).` };
    },

    unlockTech(techId) {
      const tech = TECH_CATALOG.find((t) => t.id === techId);
      if (!tech) return { ok: false, msg: "Technology not found." };
      if (hasTech(techId)) return { ok: false, msg: `${tech.name} is already unlocked.` };
      if (state.resources.science < tech.cost.science) {
        return { ok: false, msg: `Need ${tech.cost.science} Science for ${tech.name}.` };
      }
      if (state.resources.alloys < tech.cost.alloys) {
        return { ok: false, msg: `Need ${tech.cost.alloys} Alloys for ${tech.name}.` };
      }

      state.resources.science -= tech.cost.science;
      state.resources.alloys -= tech.cost.alloys;
      state.unlockedTech.push(techId);

      if (tech.isVictory) {
        state.milestoneWon = true;
        state.weather = "aurora";
        state.resources.morale = 100;
        queueEffect("upgrade", 1, 0);
        queueEffect("upgrade", 2, 0);
        pushEvent("VICTORY: Mount Aegis Beacon ignited! Alpine sanctuary network linked.", "good");
      } else {
        queueEffect("upgrade", 1, 1);
        pushEvent(`Researched ${tech.name}!`, "good");
      }

      computeRates();
      return { ok: true, msg: `Unlocked ${tech.name}!` };
    },

    setSpeed(s) {
      const next = s === 0 || s === 1 || s === 2 ? s : 1;
      state.speed = next;
      return state.speed;
    },

    save() {
      try {
        if (typeof localStorage === "undefined") {
          return { ok: false, msg: "Storage unavailable in this environment." };
        }
        localStorage.setItem(SAVE_KEY, JSON.stringify(state));
        return { ok: true, msg: "Sanctuary state saved." };
      } catch (err) {
        return { ok: false, msg: `Save failed: ${err.message}` };
      }
    },

    load() {
      try {
        if (typeof localStorage === "undefined") {
          return { ok: false, msg: "Storage unavailable in this environment." };
        }
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return { ok: false, msg: "No saved sanctuary found." };
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.grid) || !Array.isArray(parsed.colonists)) {
          return { ok: false, msg: "Saved data is incompatible." };
        }
        Object.assign(state, parsed);
        recomputeCaps();
        recomputeSynergies();
        computeRates();
        pushEvent("Restored Mount Aegis Sanctuary from saved telemetry.", "info");
        return { ok: true, msg: "Sanctuary loaded." };
      } catch (err) {
        return { ok: false, msg: `Load failed: ${err.message}` };
      }
    },

    reset() {
      const fresh = createInitialState();
      Object.assign(state, fresh);
      recomputeCaps();
      recomputeSynergies();
      computeRates();
      return { ok: true, msg: "Sanctuary reset to Day 1." };
    }
  };
}
