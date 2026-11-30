"use strict";

const SYMBOLS = "@/#$&";
const DIGITS = "0123456789";
const POLL_INTERVAL = 5000;
const REVEAL_DURATION = 3000;

const elements = {
  userBadge: document.querySelector("#user-badge"),
  endGame: document.querySelector("#end-game-button"),
  lobby: document.querySelector("#lobby-view"),
  waiting: document.querySelector("#waiting-view"),
  game: document.querySelector("#game-view"),
  summary: document.querySelector("#summary-view"),
  lobbyError: document.querySelector("#lobby-error"),
  roomInput: document.querySelector("#room-input"),
  waitingRoomId: document.querySelector("#waiting-room-id"),
  roundCounter: document.querySelector("#round-counter"),
  opponentId: document.querySelector("#opponent-id"),
  opponentStatus: document.querySelector("#opponent-status"),
  myScore: document.querySelector("#my-score"),
  opponentScore: document.querySelector("#opponent-score"),
  statusPrompt: document.querySelector("#status-prompt"),
  moveGrid: document.querySelector("#move-grid"),
  selectionStage: document.querySelector("#selection-stage"),
  revealStage: document.querySelector("#reveal-stage"),
  revealRound: document.querySelector("#reveal-round"),
  myRevealIcon: document.querySelector("#my-reveal-icon"),
  opponentRevealIcon: document.querySelector("#opponent-reveal-icon"),
  revealResult: document.querySelector("#reveal-result"),
  summaryBanner: document.querySelector("#summary-banner"),
  finalMyScore: document.querySelector("#final-my-score"),
  finalOpponentScore: document.querySelector("#final-opponent-score"),
  historyList: document.querySelector("#history-list")
};

let userId = sessionStorage.getItem("single_clash_uid");
let roomId = null;
let pollTimer = null;
let revealTimer = null;
let displayedRound = 1;
let revealing = false;
let lastRoomState = null;
let viewMode = "lobby";
let celebratedRoomId = null;

function generateUserId() {
  const randomChar = (characters) =>
    characters[Math.floor(Math.random() * characters.length)];
  const characterSet = "abcdefghijklmnopqrstuvwxyz" + DIGITS + SYMBOLS;
  let id;
  do {
    const chars = [
      randomChar("abcdefghijklmnopqrstuvwxyz"),
      randomChar(DIGITS),
      randomChar(DIGITS),
      randomChar(SYMBOLS)
    ];
    while (chars.length < 6) {
      chars.push(randomChar(characterSet));
    }
    id = chars
      .sort(() => Math.random() - 0.5)
      .join("");
  } while (!SYMBOLS.split("").some((symbol) => id.includes(symbol))
    || !DIGITS.split("").some((digit) => id.includes(digit)));
  return id;
}

if (!userId) {
  userId = generateUserId();
  sessionStorage.setItem("single_clash_uid", userId);
}
elements.userBadge.textContent = `You: ${userId}`;

const svgContent = {
  rock: `
    <svg viewBox="0 0 88 88" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Rock" stroke="#111827" stroke-width="2" stroke-linejoin="round">
      <path d="M20 61L17 41L29 20L46 14L66 24L73 43L63 66L43 72L20 61Z"/>
      <path d="M29 20L36 42L17 41M36 42L46 14M36 42L43 72M36 42L66 24M36 42L63 66M36 42L73 43"/>
    </svg>`,
  paper: `
    <svg viewBox="0 0 88 88" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Paper" stroke="#111827" stroke-width="2" stroke-linejoin="round">
      <path d="M22 12H58L68 22V76H22V12Z"/>
      <path d="M58 12V22H68M31 34H59M31 44H59M31 54H53M31 64H48"/>
    </svg>`,
  scissors: `
    <svg viewBox="0 0 88 88" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Scissors" stroke="#111827" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="27" cy="55" r="11"/>
      <circle cx="58" cy="55" r="11"/>
      <path d="M35 48L58 17M50 48L30 17M35 48L49 48M49 48L58 55M35 48L27 55"/>
    </svg>`
};

function renderMoveIcons() {
  document.querySelector("#rock-icon").innerHTML = svgContent.rock;
  document.querySelector("#paper-icon").innerHTML = svgContent.paper;
  document.querySelector("#scissors-icon").innerHTML = svgContent.scissors;
}

renderMoveIcons();

function showView(mode) {
  viewMode = mode;
  elements.lobby.hidden = mode !== "lobby";
  elements.waiting.hidden = mode !== "waiting";
  elements.game.hidden = mode !== "game";
  elements.summary.hidden = mode !== "summary";
  elements.endGame.hidden = mode === "lobby";
}

function updateRoomUrl(id) {
  const url = new URL(window.location.href);
  if (id) {
    url.searchParams.set("room", id);
  } else {
    url.searchParams.delete("room");
  }
  window.history.replaceState(window.history.state, "", url);
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(pollRoom, POLL_INTERVAL);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) {
    throw new Error(data.detail || "Something went wrong");
  }
  return data;
}

function setLobbyError(message = "") {
  elements.lobbyError.textContent = message;
}

async function createGame() {
  setLobbyError();
  try {
    const data = await api("/api/lobby/create", {
      method: "POST",
      body: JSON.stringify({ user_id: userId })
    });
    enterWaitingRoom(data.room_id);
  } catch (error) {
    setLobbyError(error.message);
  }
}

async function joinGame() {
  setLobbyError();
  const enteredRoom = elements.roomInput.value.trim().toUpperCase();
  if (!enteredRoom) {
    setLobbyError("Enter a room ID");
    return;
  }
  try {
    const state = await api("/api/lobby/join", {
      method: "POST",
      body: JSON.stringify({ user_id: userId, room_id: enteredRoom })
    });
    roomId = enteredRoom;
    applyRoomState(state);
    startPolling();
  } catch (error) {
    setLobbyError(error.message);
  }
}

async function randomGame() {
  setLobbyError();
  try {
    const data = await api("/api/lobby/random", {
      method: "POST",
      body: JSON.stringify({ user_id: userId })
    });
    roomId = data.room_id;
    updateRoomUrl(roomId);
    if (data.status === "waiting") {
      enterWaitingRoom(data.room_id);
    } else {
      displayedRound = 1;
      revealing = false;
      showView("game");
      await pollRoom();
      startPolling();
    }
  } catch (error) {
    setLobbyError(error.message);
  }
}

function enterWaitingRoom(id) {
  roomId = id;
  updateRoomUrl(id);
  elements.waitingRoomId.textContent = id;
  displayedRound = 1;
  showView("waiting");
  startPolling();
}

async function pollRoom() {
  if (!roomId) return;
  try {
    const state = await api(`/api/room/${encodeURIComponent(roomId)}?user_id=${encodeURIComponent(userId)}`);
    applyRoomState(state);
  } catch (error) {
    if (error.message === "Room not found") {
      stopPolling();
      resetToLobby();
    }
  }
}

function applyRoomState(state) {
  lastRoomState = state;
  roomId = state.room_id;
  updateRoomUrl(roomId);

  if (viewMode === "waiting" && state.status === "playing") {
    displayedRound = 1;
    showView("game");
  }

  if (state.status === "waiting") {
    showView("waiting");
    elements.waitingRoomId.textContent = state.room_id;
    return;
  }

  if (viewMode !== "summary") {
    showView("game");
  }

  updateRoomHeader(state);

  if (revealing) return;

  const historyEntry = state.rounds_history[String(displayedRound)];
  if (historyEntry) {
    showReveal(displayedRound, historyEntry, state);
    return;
  }

  if (state.status === "finished") {
    showSummary(state);
    return;
  }

  updateSelectionState(state);
}

function updateRoomHeader(state) {
  elements.roundCounter.textContent = `Round ${Math.min(state.current_round, 5)} / 5`;

  // Score with bump animation when it increases
  const newMyScore = state.scores[userId] ?? 0;
  const newOppScore = state.p1 === userId
    ? state.scores[state.p2] ?? 0
    : state.scores[state.p1] ?? 0;

  if (elements.myScore.textContent !== String(newMyScore)) {
    elements.myScore.textContent = newMyScore;
    elements.myScore.classList.remove("score-bump");
    // force reflow to restart animation
    void elements.myScore.offsetWidth;
    elements.myScore.classList.add("score-bump");
  }
  if (elements.opponentScore.textContent !== String(newOppScore)) {
    elements.opponentScore.textContent = newOppScore;
    elements.opponentScore.classList.remove("score-bump");
    void elements.opponentScore.offsetWidth;
    elements.opponentScore.classList.add("score-bump");
  }

  elements.opponentId.textContent = `Opponent: ${state.opponent_id || "Waiting"}`;
  elements.opponentStatus.className = `status-badge ${state.opponent_online ? "online" : "offline"}`;
  elements.opponentStatus.innerHTML = `<span></span>${state.opponent_online ? "Online" : "Offline"}`;
}

function updateSelectionState(state) {
  elements.selectionStage.hidden = false;
  elements.revealStage.hidden = true;

  if (state.my_locked && state.opponent_locked) {
    elements.statusPrompt.textContent = "Revealing round...";
  } else if (state.my_locked) {
    elements.statusPrompt.textContent = "Locked in! Waiting for opponent...";
  } else if (state.opponent_locked) {
    elements.statusPrompt.textContent = "Opponent locked in!";
  } else {
    elements.statusPrompt.textContent = "Choose your move";
  }

  document.querySelectorAll(".move-card").forEach((button) => {
    button.disabled = state.my_locked;
    button.classList.toggle("selected", false);
  });
}

function showReveal(roundNumber, historyEntry, state) {
  revealing = true;
  stopRevealTimer();
  elements.selectionStage.hidden = true;
  elements.revealStage.hidden = false;
  elements.revealRound.textContent = `Round ${roundNumber}`;

  const isP1 = state.p1 === userId;
  const myMove = isP1 ? historyEntry.p1_move : historyEntry.p2_move;
  const opponentMove = isP1 ? historyEntry.p2_move : historyEntry.p1_move;
  elements.myRevealIcon.innerHTML = svgContent[myMove];
  elements.opponentRevealIcon.innerHTML = svgContent[opponentMove];

  // Clear prior outcome classes
  elements.myRevealIcon.classList.remove("winner", "loser", "tied");
  elements.opponentRevealIcon.classList.remove("winner", "loser", "tied");

  if (historyEntry.winner === "tie") {
    elements.revealResult.textContent = `Round ${roundNumber} Tied`;
    elements.myRevealIcon.classList.add("tied");
    elements.opponentRevealIcon.classList.add("tied");
  } else if (historyEntry.winner === userId) {
    elements.revealResult.textContent = `You Won Round ${roundNumber} 🎉`;
    elements.myRevealIcon.classList.add("winner");
    elements.opponentRevealIcon.classList.add("loser");
  } else {
    elements.revealResult.textContent = `Opponent Won Round ${roundNumber}`;
    elements.myRevealIcon.classList.add("loser");
    elements.opponentRevealIcon.classList.add("winner");
  }

  revealTimer = setTimeout(() => {
    revealing = false;
    revealTimer = null;
    displayedRound += 1;

    if (roundNumber === 5 || state.status === "finished") {
      showSummary(state);
    } else {
      applyRoomState(lastRoomState);
    }
  }, REVEAL_DURATION);
}

function celebrateWin() {
  if (
    celebratedRoomId === roomId
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  celebratedRoomId = roomId;
  const burst = document.createElement("div");
  burst.className = "confetti-burst";
  burst.setAttribute("aria-hidden", "true");

  // Central burst — radiates outward from the middle of screen
  for (let index = 0; index < 52; index += 1) {
    const piece = document.createElement("span");
    piece.className = "confetti";
    const angle = (index / 52) * Math.PI * 2;
    const radius = 180 + Math.random() * 240;
    piece.style.setProperty("--dx", `${Math.round(Math.cos(angle) * radius)}px`);
    piece.style.setProperty("--dy", `${Math.round(Math.sin(angle) * radius - 80)}px`);
    piece.style.setProperty("--spin", `${Math.round(Math.random() * 720 - 360)}deg`);
    piece.style.animationDelay = `${Math.round(Math.random() * 180)}ms`;
    burst.appendChild(piece);
  }

  // Falling streaks from the top
  for (let index = 0; index < 30; index += 1) {
    const piece = document.createElement("span");
    piece.className = "confetti fall";
    piece.style.setProperty("--left", `${Math.round(Math.random() * 100)}%`);
    piece.style.setProperty("--spin", `${Math.round(Math.random() * 540 - 270)}deg`);
    piece.style.setProperty("--dur", `${(1.4 + Math.random() * 1.2).toFixed(2)}s`);
    piece.style.setProperty("--delay", `${(Math.random() * 0.6).toFixed(2)}s`);
    burst.appendChild(piece);
  }

  document.body.appendChild(burst);
  setTimeout(() => burst.remove(), 3200);
}

function stopRevealTimer() {
  if (revealTimer) {
    clearTimeout(revealTimer);
    revealTimer = null;
  }
}

function showSummary(state) {
  stopPolling();
  stopRevealTimer();
  revealing = false;
  showView("summary");

  const myScore = state.scores[userId] ?? 0;
  const opponentId = state.opponent_id;
  const opponentScore = state.scores[opponentId] ?? 0;
  elements.finalMyScore.textContent = myScore;
  elements.finalOpponentScore.textContent = opponentScore;

  elements.summaryBanner.className = ""; // reset classes
  if (myScore > opponentScore) {
    elements.summaryBanner.textContent = "Victory! 🏆";
    elements.summaryBanner.classList.add("victory");
    celebrateWin();
  } else if (myScore < opponentScore) {
    elements.summaryBanner.textContent = "Defeat";
    elements.summaryBanner.classList.add("defeat");
  } else {
    elements.summaryBanner.textContent = "Match Draw";
    elements.summaryBanner.classList.add("draw");
  }

  elements.historyList.innerHTML = "";
  for (let roundNumber = 1; roundNumber <= 5; roundNumber += 1) {
    const result = state.rounds_history[String(roundNumber)];
    if (!result) continue;

    const isP1 = state.p1 === userId;
    const myMove = isP1 ? result.p1_move : result.p2_move;
    const opponentMove = isP1 ? result.p2_move : result.p1_move;
    let resultText = "Tied";
    let rowClass = "tied";
    if (result.winner === userId) { resultText = "You won"; rowClass = "won"; }
    if (result.winner && result.winner !== "tie" && result.winner !== userId) {
      resultText = "Opponent won"; rowClass = "lost";
    }

    const row = document.createElement("div");
    row.className = `history-row ${rowClass}`;
    row.innerHTML = `
      <strong>Round ${roundNumber}</strong>
      <span>${myMove} <span class="history-result">vs</span> ${opponentMove}</span>
      <span class="history-result">${resultText}</span>
    `;
    elements.historyList.appendChild(row);
  }
}

async function submitMove(move) {
  if (!roomId) return;
  try {
    const state = await api(`/api/room/${encodeURIComponent(roomId)}/move`, {
      method: "POST",
      body: JSON.stringify({ user_id: userId, move })
    });
    applyRoomState(state);
  } catch (error) {
    elements.statusPrompt.textContent = error.message;
  }
}

async function endGame() {
  stopPolling();
  stopRevealTimer();
  revealing = false;

  if (roomId) {
    try {
      await api(`/api/room/${encodeURIComponent(roomId)}/leave`, {
        method: "POST",
        body: JSON.stringify({ user_id: userId })
      });
    } catch {
      // Return to lobby even if the server or network is unavailable.
    }
  }
  resetToLobby();
}

function resetToLobby() {
  roomId = null;
  updateRoomUrl(null);
  displayedRound = 1;
  lastRoomState = null;
  celebratedRoomId = null;
  setLobbyError();
  elements.roomInput.value = "";
  showView("lobby");
}

document.querySelector("#create-button").addEventListener("click", createGame);
document.querySelector("#join-button").addEventListener("click", joinGame);
document.querySelector("#random-button").addEventListener("click", randomGame);
document.querySelector("#copy-room-button").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(elements.waitingRoomId.textContent);
  } catch {
    const input = document.createElement("textarea");
    input.value = elements.waitingRoomId.textContent;
    document.body.appendChild(input);
    input.select();
    document.execCommand("copy");
    input.remove();
  }
});
elements.endGame.addEventListener("click", endGame);
elements.roomInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") joinGame();
});
elements.moveGrid.addEventListener("click", (event) => {
  const button = event.target.closest(".move-card");
  if (!button || button.disabled) return;
  submitMove(button.dataset.move);
});

async function restoreRoomFromUrl() {
  const savedRoomId = new URLSearchParams(window.location.search).get("room");
  if (!savedRoomId) return;

  roomId = savedRoomId.trim().toUpperCase();
  try {
    const state = await api(
      `/api/room/${encodeURIComponent(roomId)}?user_id=${encodeURIComponent(userId)}`
    );
    displayedRound = state.current_round;
    revealing = false;
    applyRoomState(state);
    if (state.status !== "finished") {
      startPolling();
    }
  } catch (error) {
    resetToLobby();
    setLobbyError(
      error.message === "Room not found"
        ? "This game is no longer available."
        : "This browser tab is not a player in that game."
    );
  }
}

restoreRoomFromUrl();
