// === Party Impostor — full rewrite ===
// Features:
// - Robust loader that accepts BOTH formats:
//     A) { impostor:[], civilian:[] }
//     B) [ {impostor:"…", civilian:"…"}, … ] (plus synonyms & auto-trim)
// - "Home" button to redo a round (keeps names)
// - Rotating reveal order: first→last, second→first, third→second (left-rotate by 1)
// - Paired word selection uses the same index across impostor/civilian pools

// --- elements ---
const begin = document.getElementById("begin");
const playerNameInput = document.getElementById("playerName");
const nameList = document.getElementById("playerList");
const startGame = document.getElementById("startGame");
const minus = document.getElementById("minus");

// --- screens dictionary ---
const screens = {
  title: document.getElementById("title"),
  names: document.getElementById("names"),
  pass: document.getElementById("pass_around"),
};

// --- screen switcher ---
function switchScreens(name) {
  Object.values(screens).forEach((page) => (page.hidden = true));
  if (!screens[name]) {
    console.warn("Unknown screen:", name);
    return;
  }
  screens[name].hidden = false;
}
switchScreens("title");

begin?.addEventListener("click", () => switchScreens("names"));

// --- names ---
function newName() {
  const v = playerNameInput.value.trim();
  if (!v) return; // ignore empty
  // prevent exact duplicates
  if ([...nameList.children].some((li) => li.textContent === v)) return;

  const li = document.createElement("li");
  li.textContent = v;
  nameList.appendChild(li);
  playerNameInput.value = "";
  playerNameInput.focus();
}

playerNameInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") newName();
});

function deleteName() {
  if (nameList.lastElementChild) {
    nameList.removeChild(nameList.lastElementChild);
  }
}
minus?.addEventListener("click", deleteName);

// --- utils ---
function randInt(n) { return Math.floor(Math.random() * n); }
function randomChoice(arr) { return arr[randInt(arr.length)]; }
function dedupe(arr) { return [...new Set(arr)]; }
function trimNonEmptyStrings(arr) {
  return arr.map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean);
}
function rotateLeft(arr, k) {
  const n = arr.length; if (!n) return [];
  const r = ((k % n) + n) % n; // safe modulo
  return arr.slice(r).concat(arr.slice(0, r));
}
function makeButton(text, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = text;
  btn.addEventListener("click", onClick);
  return btn;
}

// --- category loading helpers ---
// App-level cache: URL -> Promise(parsedJSON)
const cache = new Map();

/** Normalize any supported dataset shape into { impostor: string[], civilian: string[] } */
function normalizeDataset(raw) {
  const toArr = (v) => Array.isArray(v)
    ? trimNonEmptyStrings(v)
    : typeof v === "string"
      ? trimNonEmptyStrings([v])
      : [];

  // B) Array of rows → fold
  if (Array.isArray(raw)) {
    const impostor = [];
    const civilian = [];
    for (const row of raw) {
      if (!row || typeof row !== "object") continue;
      const imp = row.impostor ?? row.imposter;    // spelling
      const civ = row.civilian ?? row.crewmate;    // synonym
      if (typeof imp === "string" && imp.trim()) impostor.push(imp.trim());
      if (typeof civ === "string" && civ.trim()) civilian.push(civ.trim());
    }
    return {
      impostor: dedupe(trimNonEmptyStrings(impostor)),
      civilian: dedupe(trimNonEmptyStrings(civilian)),
    };
  }

  // A) Object-of-arrays (or strings) → coerce
  if (raw && typeof raw === "object") {
    const impostor = toArr(raw.impostor ?? raw.imposter);
    const civilian = toArr(raw.civilian ?? raw.crewmate);
    return { impostor: dedupe(impostor), civilian: dedupe(civilian) };
  }

  return { impostor: [], civilian: [] };
}

async function loadJsonOnce(url) {
  if (cache.has(url)) return cache.get(url);
  const p = (async () => {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);

    const raw = await res.json();
    const data = normalizeDataset(raw);

    const okShape = data && Array.isArray(data.impostor) && Array.isArray(data.civilian)
      && data.impostor.length > 0 && data.civilian.length > 0;

    if (!okShape) {
      console.error("Schema debug:", { url, raw, normalized: data });
      throw new Error(`Invalid schema at ${url}. Expected { impostor:[], civilian:[] }`);
    }

    return data; // normalized
  })().catch((e) => {
    cache.delete(url); // allow retry later
    throw e;
  });

  cache.set(url, p);
  return p;
}

async function loadSelectedCategories() {
  // Only load what's checked *right now*
  const checked = [...document.querySelectorAll('.cat:checked')];
  if (checked.length === 0) {
    alert("Pick at least one category.");
    return null;
  }

  const urls = checked.map((i) => i.dataset.src);
  const keys = checked.map((i) => i.value);

  const results = await Promise.allSettled(urls.map(loadJsonOnce));

  const datasets = {};
  results.forEach((r, idx) => {
    const key = keys[idx];
    if (r.status === "fulfilled") {
      datasets[key] = r.value; // { impostor:[], civilian:[] }
    } else {
      console.error(`Failed to load ${key}:`, r.reason);
    }
  });

  if (Object.keys(datasets).length === 0) {
    alert("All selected categories failed to load. Check your JSON paths and server.");
    return null;
  }

  return datasets;
}

// --- start game ---
startGame?.addEventListener("click", async () => {
  // need at least 3 players
  if (nameList.children.length < 3) {
    alert("You need at least 3 players to start!");
    return;
  }

  // build names + rotate order so first→last, second→first, etc.
  let roundOffset = 0;

  const names = [...nameList.children].map((li) => li.textContent.trim());
  const revealOrder = rotateLeft(names, roundOffset);
  console.log("Starting with:", names, "Reveal order:", revealOrder);
  roundOffset = (roundOffset + 1) % names.length;


  // load only the categories checked at this moment
  const datasets = await loadSelectedCategories();
  if (!datasets) return;

  // Merge all selected categories into two separate pools, keeping index alignment
  const impostorsPool = [];
  const civiliansPool = [];
  for (const data of Object.values(datasets)) {
    impostorsPool.push(...data.impostor);
    civiliansPool.push(...data.civilian);
  }

  if (impostorsPool.length === 0 || civiliansPool.length === 0) {
    alert("Selected categories must have both impostor and civilian words.");
    return;
  }

  // Pick a single index and use it for both pools (keeps pair alignment)
  const pairCount = Math.min(impostorsPool.length, civiliansPool.length);
  const idx = randInt(pairCount);
  const impWord = impostorsPool[idx];
  const civWord = civiliansPool[idx];

  // 1) switch screens
  switchScreens("pass");

  // 2) pass-around reveal UI
  const passSection = screens.pass;
  passSection.innerHTML = ""; // clear previous run

  const header = document.createElement("h2");
  header.textContent = "Pass the device around";
  passSection.appendChild(header);

  // toolbar with Home button
  const toolbar = document.createElement("div");
  toolbar.style.margin = "8px 0";
  toolbar.style.display = "flex";
  toolbar.style.gap = "8px";
  const homeBtn = makeButton("Home", () => {
    // Go back to the Names screen; names remain, round resets
    switchScreens("names");
  });
  toolbar.appendChild(homeBtn);
  passSection.appendChild(toolbar);

  const info = document.createElement("p");
  info.textContent = "Each player taps to reveal their role privately.";
  passSection.appendChild(info);

  const roleLine = document.createElement("p");
  roleLine.hidden = true;
  passSection.appendChild(roleLine);

  const revealBtn = document.createElement("button");
  revealBtn.id = "reveal";
  revealBtn.textContent = `${revealOrder[0]}, tap to reveal`;
  passSection.appendChild(revealBtn);

  // choose impostor and handle flow
  let currentIndex = 0; // index in revealOrder
  const impostorIndex = randInt(revealOrder.length);
  let showing = false;

  revealBtn.addEventListener("click", () => {
    if (!showing) {
      // show role for current player
      const isImpostor = currentIndex === impostorIndex;
      roleLine.textContent = isImpostor
        ? `You are IMPOSTOR — word: ${impWord}`
        : `You are CIVILIAN — word: ${civWord}`;
      roleLine.hidden = false;
      revealBtn.textContent = "Hide & pass to next";
      showing = true;
    } else {
      // hide role and advance
      roleLine.hidden = true;
      showing = false;
      currentIndex += 1;

      if (currentIndex < revealOrder.length) {
        revealBtn.textContent = `${revealOrder[currentIndex]}, tap to reveal`;
      } else {
        revealBtn.remove();
        const done = document.createElement("p");
        done.textContent = "All roles assigned. Start the discussion!";
        passSection.appendChild(done);
      }
    }
  });
});
