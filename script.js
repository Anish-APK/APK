const SIZE = 8;
const CANDY_TYPES = 6;
const STARTING_MOVES = 25;
const MATCH_DELAY_MS = 220;

const ICONS = ["🍬", "🍭", "🟣", "🍏", "💎", "🍒"];

const boardEl = document.getElementById("board");
const scoreEl = document.getElementById("score");
const movesEl = document.getElementById("moves");
const levelEl = document.getElementById("level");
const targetEl = document.getElementById("target");
const resetBtn = document.getElementById("resetBtn");
const hintBtn = document.getElementById("hintBtn");
const soundBtn = document.getElementById("soundBtn");
const introScreenEl = document.getElementById("introScreen");
const introTextEl = document.getElementById("introText");
const comboTextEl = document.getElementById("comboText");
const gameOverEl = document.getElementById("gameOver");
const finalScoreEl = document.getElementById("finalScore");
const restartBtn = document.getElementById("restartBtn");

let board = [];
let selectedIndex = null;
let score = 0;
let moves = STARTING_MOVES;
let level = 1;
let targetScore = 300;
let isResolving = false;
let dropHighlights = new Set();
let hintHighlights = new Set();
let dragStartIndex = null;
let comboTextTimer = null;
let soundEnabled = true;
let audioCtx = null;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getLevelTarget(levelNumber) {
  return 300 + (levelNumber - 1) * 180;
}

function getLevelMoves(levelNumber) {
  return Math.max(14, STARTING_MOVES - Math.floor((levelNumber - 1) / 2));
}

function getAudioContext() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return null;
    audioCtx = new AudioContextCtor();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return audioCtx;
}

function playTone(freq, durationMs, gain = 0.05, type = "triangle") {
  const ctx = getAudioContext();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  amp.gain.value = 0.0001;
  osc.connect(amp);
  amp.connect(ctx.destination);

  const t = ctx.currentTime;
  amp.gain.linearRampToValueAtTime(gain, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + durationMs / 1000);
  osc.start(t);
  osc.stop(t + durationMs / 1000 + 0.02);
}

function playMatchSound(combo = 1) {
  const base = 400 + Math.min(combo, 6) * 35;
  playTone(base, 90, 0.04, "triangle");
  setTimeout(() => playTone(base + 130, 100, 0.03, "sine"), 40);
}

function playExplosionSound() {
  playTone(140, 180, 0.06, "sawtooth");
  setTimeout(() => playTone(90, 200, 0.05, "square"), 35);
}

async function playIntroSequence() {
  if (!introScreenEl || !introTextEl) return;

  introTextEl.textContent = "MEGHA'S GAME";
  introTextEl.className = "intro-text phase-in";
  await wait(1050);

  introTextEl.className = "intro-text phase-morph";
  await wait(480);

  introTextEl.textContent = "MEGHA GAME";
  introTextEl.className = "intro-text phase-in";
  await wait(960);

  introTextEl.className = "intro-text phase-morph";
  await wait(480);

  introTextEl.textContent = "MEGAME";
  introTextEl.className = "intro-text phase-merge";
  await wait(1200);

  introScreenEl.classList.add("hidden");
}

function rowOf(index) {
  return Math.floor(index / SIZE);
}

function colOf(index) {
  return index % SIZE;
}

function areAdjacent(a, b) {
  const rowDiff = Math.abs(rowOf(a) - rowOf(b));
  const colDiff = Math.abs(colOf(a) - colOf(b));
  return (rowDiff === 1 && colDiff === 0) || (rowDiff === 0 && colDiff === 1);
}

function randomCandy() {
  return { type: Math.floor(Math.random() * CANDY_TYPES), special: null };
}

function makeEmptyBoard() {
  board = Array.from({ length: SIZE * SIZE }, () => randomCandy());
}

function cellAriaLabel(cell, index) {
  if (!cell) return `Empty ${index + 1}`;
  let iconName = `Candy ${cell.type + 1}`;
  if (cell.special === "bomb") iconName = "Bomb";
  if (cell.special === "lineH") iconName = "Horizontal line bomb";
  if (cell.special === "lineV") iconName = "Vertical line bomb";
  if (cell.special === "rainbow") iconName = "Rainbow candy";
  return `${iconName}, tile ${index + 1}`;
}

function renderBoard({
  removing = new Set(),
  exploding = new Set(),
  selected = selectedIndex,
  dropped = dropHighlights,
  hinted = hintHighlights,
} = {}) {
  boardEl.innerHTML = "";

  for (let i = 0; i < board.length; i += 1) {
    const cell = board[i];
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "tile";
    tile.dataset.index = String(i);
    tile.disabled = !cell || isResolving || moves <= 0;
    tile.setAttribute("aria-label", cellAriaLabel(cell, i));

    if (cell) {
      tile.classList.add(`candy-${cell.type}`);
      if (cell.special === "bomb") tile.classList.add("bomb");
      if (cell.special === "lineH") tile.classList.add("line-h");
      if (cell.special === "lineV") tile.classList.add("line-v");
      if (cell.special === "rainbow") tile.classList.add("rainbow");
      const span = document.createElement("span");
      span.className = "tile-content";
      if (cell.special === "bomb") span.textContent = "💣";
      else if (cell.special === "lineH") span.textContent = "↔";
      else if (cell.special === "lineV") span.textContent = "↕";
      else if (cell.special === "rainbow") span.textContent = "🌈";
      else span.textContent = ICONS[cell.type];
      tile.appendChild(span);
    }

    if (selected === i) tile.classList.add("selected");
    if (removing.has(i)) tile.classList.add("removing");
    if (exploding.has(i)) tile.classList.add("exploding");
    if (dropped.has(i)) tile.classList.add("new-drop");
    if (hinted.has(i)) tile.classList.add("hint-highlight");

    tile.addEventListener("click", () => onTileClick(i));
    tile.addEventListener("pointerdown", () => onDragStart(i));
    tile.addEventListener("pointerenter", (event) => onDragEnter(i, event));
    tile.addEventListener("pointerup", onDragEnd);
    tile.addEventListener("pointercancel", onDragEnd);
    boardEl.appendChild(tile);
  }
}

function showComboText(text) {
  if (!comboTextEl) return;
  comboTextEl.textContent = text;
  comboTextEl.classList.remove("show");
  void comboTextEl.offsetWidth;
  comboTextEl.classList.add("show");

  if (comboTextTimer) clearTimeout(comboTextTimer);
  comboTextTimer = setTimeout(() => {
    comboTextEl.classList.remove("show");
  }, 560);
}

function setGameOver(open) {
  if (!gameOverEl) return;
  gameOverEl.classList.toggle("hidden", !open);
  if (open && finalScoreEl) {
    finalScoreEl.textContent = String(score);
  }
}

function swapInBoard(a, b) {
  const temp = board[a];
  board[a] = board[b];
  board[b] = temp;
}

function clearHints() {
  hintHighlights = new Set();
}

function findMatches() {
  const matched = new Set();
  const groups = [];

  // Horizontal runs
  for (let r = 0; r < SIZE; r += 1) {
    let c = 0;
    while (c < SIZE) {
      const idx = r * SIZE + c;
      const cell = board[idx];
      if (!cell) {
        c += 1;
        continue;
      }
      let run = 1;
      while (c + run < SIZE) {
        const next = board[r * SIZE + c + run];
        if (!next || next.special === "rainbow" || cell.special === "rainbow" || next.type !== cell.type) break;
        run += 1;
      }
      if (run >= 3) {
        const indices = [];
        for (let i = 0; i < run; i += 1) {
          const matchIdx = r * SIZE + c + i;
          matched.add(matchIdx);
          indices.push(matchIdx);
        }
        groups.push({
          indices,
          anchor: indices[Math.floor(run / 2)],
          run,
          direction: "H",
        });
      }
      c += run;
    }
  }

  // Vertical runs
  for (let c = 0; c < SIZE; c += 1) {
    let r = 0;
    while (r < SIZE) {
      const idx = r * SIZE + c;
      const cell = board[idx];
      if (!cell) {
        r += 1;
        continue;
      }
      let run = 1;
      while (r + run < SIZE) {
        const next = board[(r + run) * SIZE + c];
        if (!next || next.special === "rainbow" || cell.special === "rainbow" || next.type !== cell.type) break;
        run += 1;
      }
      if (run >= 3) {
        const indices = [];
        for (let i = 0; i < run; i += 1) {
          const matchIdx = (r + i) * SIZE + c;
          matched.add(matchIdx);
          indices.push(matchIdx);
        }
        groups.push({
          indices,
          anchor: indices[Math.floor(run / 2)],
          run,
          direction: "V",
        });
      }
      r += run;
    }
  }

  return { matched, groups };
}

function getAdjacentPairs() {
  const pairs = [];
  for (let i = 0; i < board.length; i += 1) {
    const row = rowOf(i);
    const col = colOf(i);
    if (col + 1 < SIZE) pairs.push([i, i + 1]);
    if (row + 1 < SIZE) pairs.push([i, i + SIZE]);
  }
  return pairs;
}

function estimateSwapValue(a, b) {
  const first = board[a];
  const second = board[b];
  if (!first || !second) return -1;

  swapInBoard(a, b);
  const { matched, groups } = findMatches();

  let value = 0;
  value += matched.size * 10;

  for (let i = 0; i < groups.length; i += 1) {
    const run = groups[i].run;
    if (run >= 5) value += 150;
    else if (run === 4) value += 70;
  }

  if (first.special === "rainbow" || second.special === "rainbow") value += 220;
  if (first.special && first.special !== "rainbow") value += 55;
  if (second.special && second.special !== "rainbow") value += 55;

  // Slight preference for centered moves so hints feel practical.
  const centerBonus =
    8 -
    (Math.abs(rowOf(a) - 3.5) +
      Math.abs(colOf(a) - 3.5) +
      Math.abs(rowOf(b) - 3.5) +
      Math.abs(colOf(b) - 3.5));
  value += centerBonus;

  const isPlayable = matched.size > 0 || first.special || second.special;
  swapInBoard(a, b);
  return isPlayable ? value : -1;
}

function getBestMove() {
  const pairs = getAdjacentPairs();
  let best = null;
  let bestValue = -1;

  for (let i = 0; i < pairs.length; i += 1) {
    const [a, b] = pairs[i];
    const value = estimateSwapValue(a, b);
    if (value > bestValue) {
      bestValue = value;
      best = { a, b, value };
    }
  }
  return best;
}

function indexesAround(center) {
  const r = rowOf(center);
  const c = colOf(center);
  const result = new Set();
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= SIZE || cc >= SIZE) continue;
      result.add(rr * SIZE + cc);
    }
  }
  return result;
}

function indexesInRow(center) {
  const row = rowOf(center);
  const out = new Set();
  for (let c = 0; c < SIZE; c += 1) out.add(row * SIZE + c);
  return out;
}

function indexesInColumn(center) {
  const col = colOf(center);
  const out = new Set();
  for (let r = 0; r < SIZE; r += 1) out.add(r * SIZE + col);
  return out;
}

function resolveSpecialChain(initialTargets) {
  const toClear = new Set(initialTargets);
  const queue = [...initialTargets];

  while (queue.length > 0) {
    const idx = queue.shift();
    const cell = board[idx];
    if (!cell) continue;

    let blast = new Set();
    if (cell.special === "bomb") blast = indexesAround(idx);
    else if (cell.special === "lineH") blast = indexesInRow(idx);
    else if (cell.special === "lineV") blast = indexesInColumn(idx);

    blast.forEach((blastIdx) => {
      if (toClear.has(blastIdx)) return;
      toClear.add(blastIdx);
      queue.push(blastIdx);
    });
  }
  return toClear;
}

function clearByType(typeToClear) {
  const out = new Set();
  for (let i = 0; i < board.length; i += 1) {
    const cell = board[i];
    if (!cell) continue;
    if (cell.type === typeToClear || cell.special === "rainbow") out.add(i);
  }
  return out;
}

function collapseAndRefill() {
  const dropped = new Set();
  for (let c = 0; c < SIZE; c += 1) {
    const existing = [];
    for (let r = SIZE - 1; r >= 0; r -= 1) {
      const idx = r * SIZE + c;
      if (board[idx]) existing.push(board[idx]);
    }

    for (let r = SIZE - 1; r >= 0; r -= 1) {
      const idx = r * SIZE + c;
      if (existing.length > 0) {
        board[idx] = existing.shift();
      } else {
        board[idx] = randomCandy();
        dropped.add(idx);
      }
    }
  }
  return dropped;
}

async function resolveBoard(initialBombTargets = new Set()) {
  isResolving = true;
  clearHints();
  let combo = 1;
  let pendingSpecialTargets = new Set(initialBombTargets);

  while (true) {
    const { matched, groups } = findMatches();
    const rawTargets = new Set([...matched, ...pendingSpecialTargets]);
    if (rawTargets.size === 0) break;

    const clearTargets = resolveSpecialChain(rawTargets);
    const exploding = new Set(
      [...clearTargets].filter(
        (idx) => board[idx] && board[idx].special && board[idx].special !== "rainbow"
      )
    );

    // Create specials from long runs before final clear.
    groups.forEach((group) => {
      if (group.run < 4) return;
      const anchor = group.anchor;
      if (!clearTargets.has(anchor)) return;
      const firstType = board[group.indices[0]]?.type ?? 0;
      if (group.run >= 5) {
        board[anchor] = { type: firstType, special: "rainbow" };
      } else if (group.direction === "H") {
        board[anchor] = { type: firstType, special: "lineH" };
      } else {
        board[anchor] = { type: firstType, special: "lineV" };
      }
      clearTargets.delete(anchor);
    });

    renderBoard({ removing: clearTargets, exploding });
    await wait(MATCH_DELAY_MS);

    clearTargets.forEach((idx) => {
      board[idx] = null;
    });

    score += clearTargets.size * 10 * combo;
    playMatchSound(combo);
    if (exploding.size > 0) playExplosionSound();
    if (combo >= 2) {
      showComboText(`Combo x${combo}`);
    } else if (clearTargets.size >= 8) {
      showComboText("Sweet!");
    }
    combo += 1;

    dropHighlights = collapseAndRefill();
    pendingSpecialTargets = new Set();

    updateInfo();
    renderBoard();
    await wait(MATCH_DELAY_MS);
    dropHighlights = new Set();
  }

  isResolving = false;
  renderBoard();
  if (moves <= 0) {
    if (score >= targetScore) {
      await advanceToNextLevel();
      return;
    }
    setGameOver(true);
  }
}

function updateInfo() {
  scoreEl.textContent = String(score);
  movesEl.textContent = String(moves);
  if (levelEl) levelEl.textContent = String(level);
  if (targetEl) targetEl.textContent = String(targetScore);
}

async function advanceToNextLevel() {
  level += 1;
  targetScore = getLevelTarget(level);
  showComboText(`Level ${level}`);
  await wait(620);
  await buildBoard(false);
}

async function handleSwap(a, b) {
  if (isResolving || moves <= 0) return;
  clearHints();
  swapInBoard(a, b);
  renderBoard();

  const first = board[a];
  const second = board[b];
  let specialTargets = new Set();
  if (first?.special && first.special !== "rainbow") specialTargets.add(a);
  if (second?.special && second.special !== "rainbow") specialTargets.add(b);

  if (first?.special === "rainbow" || second?.special === "rainbow") {
    if (first?.special === "rainbow" && second?.special === "rainbow") {
      specialTargets = new Set(board.map((_, idx) => idx));
    } else {
      const rainbowIndex = first?.special === "rainbow" ? a : b;
      const other = first?.special === "rainbow" ? second : first;
      specialTargets = clearByType(other?.type ?? 0);
      specialTargets.add(rainbowIndex);
    }
  }

  const hasMatch = findMatches().matched.size > 0 || specialTargets.size > 0;
  if (!hasMatch) {
    await wait(140);
    swapInBoard(a, b);
    renderBoard();
    return;
  }

  moves = Math.max(0, moves - 1);
  updateInfo();
  await resolveBoard(specialTargets);
}

function onTileClick(index) {
  if (isResolving || moves <= 0 || !board[index]) return;

  if (selectedIndex === null) {
    selectedIndex = index;
    renderBoard();
    return;
  }

  if (selectedIndex === index) {
    selectedIndex = null;
    renderBoard();
    return;
  }

  if (!areAdjacent(selectedIndex, index)) {
    selectedIndex = index;
    renderBoard();
    return;
  }

  const firstPick = selectedIndex;
  selectedIndex = null;
  void handleSwap(firstPick, index);
}

function onDragStart(index) {
  if (isResolving || moves <= 0 || !board[index]) return;
  dragStartIndex = index;
}

function onDragEnter(index, event) {
  if (dragStartIndex === null) return;
  if (isResolving || moves <= 0) {
    dragStartIndex = null;
    return;
  }
  if (!event.buttons) {
    dragStartIndex = null;
    return;
  }
  if (dragStartIndex === index) return;
  if (!areAdjacent(dragStartIndex, index)) return;

  const from = dragStartIndex;
  dragStartIndex = null;
  selectedIndex = null;
  void handleSwap(from, index);
}

function onDragEnd() {
  dragStartIndex = null;
}

async function buildBoard(resetProgress = true) {
  if (resetProgress) {
    level = 1;
  }
  targetScore = getLevelTarget(level);
  score = 0;
  moves = getLevelMoves(level);
  selectedIndex = null;
  dragStartIndex = null;
  dropHighlights = new Set();
  clearHints();
  setGameOver(false);
  makeEmptyBoard();
  updateInfo();
  renderBoard();

  // Ensure starting board has no immediate auto-matches.
  await resolveBoard();
  targetScore = getLevelTarget(level);
  score = 0;
  moves = getLevelMoves(level);
  updateInfo();
}

resetBtn?.addEventListener("click", () => {
  void buildBoard();
});

restartBtn?.addEventListener("click", () => {
  void buildBoard();
});

hintBtn?.addEventListener("click", () => {
  if (isResolving || moves <= 0) return;
  const best = getBestMove();
  clearHints();

  if (!best) {
    showComboText("No move");
    renderBoard();
    return;
  }

  hintHighlights = new Set([best.a, best.b]);
  showComboText("Best move");
  renderBoard();
});

soundBtn?.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  if (soundBtn) soundBtn.textContent = soundEnabled ? "Sound: On" : "Sound: Off";
  if (soundEnabled) {
    playTone(620, 80, 0.03, "sine");
  }
});

async function startGame() {
  await playIntroSequence();
  await buildBoard();
}

void startGame();
