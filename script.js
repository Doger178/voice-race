import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, onValue, runTransaction } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

window.addEventListener("error", (e) => {
  console.error("[host] JS error:", e.message, "→", e.filename, ":", e.lineno);
});
window.addEventListener("unhandledrejection", (e) => {
  console.error("[host] Unhandled rejection:", e.reason);
});

const firebaseConfig = {
  apiKey: "AIzaSyCfASPPuHdS0giEpo4gtdJ5ROAuJNnBrgs",
  authDomain: "doger-voice.firebaseapp.com",
  databaseURL: "https://doger-voice-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "doger-voice",
  storageBucket: "doger-voice.firebasestorage.app",
  messagingSenderId: "683084513075",
  appId: "1:683084513075:web:039823bace890cd6350846"
};
const app = initializeApp(firebaseConfig);
const db  = getDatabase(app);

const ROOM_ID = "game";
const roomRef = () => ref(db, "rooms/" + ROOM_ID);

// === ЭЛЕМЕНТЫ ===
const el = (id) => document.getElementById(id);
const btnProjector = el("btnProjector");
const btnStart     = el("btnStart");
const btnReset     = el("btnReset");
const btnNewRound  = el("btnNewRound");
const roomBadge    = el("roomBadge");
const roundStatus  = el("roundStatus");
const timerEl      = el("timer");
const playerList   = el("playerList");
const countEl      = el("count");
const pjLobby      = el("pjLobby");
const pjCountdown  = el("pjCountdown");
const pjRace       = el("pjRace");
const pjResults    = el("pjResults");
const qrContainer  = el("qrContainer");
const raceTrack    = el("raceTrack");
const raceHint     = el("raceHint");
const podium       = el("podium");
const resultsList  = el("resultsList");
const resultsPaginator = el("resultsPaginator");
const pjLobbyList  = el("pjLobbyList");
const projectorView = el("projectorView");
const controlSection = el("control");
const countdownNumber = el("countdownNumber");
const pjRaceTimer = el("pjRaceTimer");
const raceLeaderboard = el("raceLeaderboard");

// === КОНСТАНТЫ ===
const LANE_HEIGHT = 40;
const START_X = 200;
const FINISH_X_OFFSET = 40;
const RESULTS_PAGE_SIZE = 15;
const RESULTS_PAGE_INTERVAL = 5000;
const FALLBACK_TRACK_W = 1500;
const FALLBACK_TRACK_H = 900;
const COUNTDOWN_FROM = 5;

// === СОСТОЯНИЕ ===
let gameInterval = null;
let countdownTimer = null;
let isGameRunning = false;
let currentView = "lobby";
let currentStatus = "lobby";
let unsub = null;

let allResults = [];
let currentResultsPage = 0;
let resultsTimer = null;

const playerElements = new Map();
let latestRacePlayers = null;
let raceRenderScheduled = false;

// === УТИЛИТЫ ===
function declOfNum(n, forms) {
  n = Math.abs(n) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return forms[2];
  if (n1 > 1 && n1 < 5) return forms[1];
  if (n1 === 1) return forms[0];
  return forms[2];
}

function getPlayerColor(id, lightness = 55) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash + id.charCodeAt(i)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 70%, ${lightness}%)`;
}

function getHash(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

// === ВИДЫ ПРОЕКТОРА ===
function applyView() {
  if (!pjLobby || !pjCountdown || !pjRace || !pjResults) return;
  pjLobby.hidden     = currentView !== "lobby";
  pjCountdown.hidden = currentView !== "countdown";
  pjRace.hidden      = currentView !== "race";
  pjResults.hidden   = currentView !== "results";
  if (currentView === "lobby") renderQR();
}

function setView(view) {
  currentView = view;
  applyView();
}

function renderQR() {
  if (!qrContainer || qrContainer.querySelector("img")) return;
  qrContainer.innerHTML = "";
  const img = document.createElement("img");
  img.src = "qr.png";
  img.alt = "QR-код";
  img.style.maxWidth = "100%";
  img.style.maxHeight = "100%";
  img.style.borderRadius = "8px";
  qrContainer.appendChild(img);
}

// === ОТОБРАЖЕНИЕ ЧИСЛА ОТСЧЁТА ===
function updateCountdownDisplay(n) {
  if (!countdownNumber) return;
  const val = n > 0 ? n : "GO!";
  if (countdownNumber.textContent !== String(val)) {
    countdownNumber.textContent = val;
    countdownNumber.style.animation = "none";
    void countdownNumber.offsetHeight;
    countdownNumber.style.animation = "";
  }
}

// === ПРИВЯЗКА КНОПОК ===
function safeOnClick(btn, handler, label) {
  if (!btn) {
    console.warn(`[host] Кнопка не найдена: ${label}`);
    return;
  }
  btn.onclick = async (e) => {
    try { await handler(e); }
    catch (err) {
      console.error(`[host] Ошибка в «${label}»:`, err);
      alert(`Ошибка: ${err.message || err}`);
    }
  };
}

safeOnClick(btnProjector, () => {
  if (!projectorView) return;
  projectorView.style.display = "flex";
  applyView();
  if (currentView === "race" && latestRacePlayers) {
    requestAnimationFrame(() => renderRace(latestRacePlayers));
  }
}, "Проектор");

document.querySelectorAll("#btnBackToPanel, .btnBackToPanel").forEach(btn => {
  btn.onclick = () => { if (projectorView) projectorView.style.display = "none"; };
});

safeOnClick(btnReset, async () => { clearGameIntervals(); await resetRoom(true); }, "Сброс");
safeOnClick(btnNewRound, async () => { clearGameIntervals(); await resetRoom(false); }, "Новый раунд");
safeOnClick(btnStart, async () => { await startRace(); }, "Старт");

// === СЛУЖЕБНОЕ ===
function clearCountdownInterval() {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
}

function clearGameIntervals() {
  if (gameInterval) { clearInterval(gameInterval); gameInterval = null; }
  clearCountdownInterval();
  isGameRunning = false;
}

function clearPlayerElements() {
  playerElements.forEach(els => els.lane.remove());
  playerElements.clear();
  latestRacePlayers = null;
  if (raceLeaderboard) raceLeaderboard.hidden = true;
}

function clearResultsTimer() {
  if (resultsTimer) { clearInterval(resultsTimer); resultsTimer = null; }
}

// === КОМНАТА ===
async function createRoom() {
  await set(roomRef(), {
    status: "lobby",
    countdown: 0,
    timeLeft: 60,
    players: {},
    results: []
  });
}

// === СТАРТ ГОНКИ → ОБРАТНЫЙ ОТСЧЁТ ===
async function startRace() {
  clearGameIntervals();
  clearResultsTimer();
  clearPlayerElements();

  await runTransaction(roomRef(), (data) => {
    if (!data) {
      return { status: "countdown", countdown: COUNTDOWN_FROM, timeLeft: 60, players: {}, results: [] };
    }
    data.status = "countdown";
    data.countdown = COUNTDOWN_FROM;
    data.timeLeft = 60;
    data.results = [];
    Object.keys(data.players || {}).forEach(k => {
      if (data.players[k]) data.players[k].pos = 0;
    });
    return data;
  });

  setView("countdown");
  updateCountdownDisplay(COUNTDOWN_FROM);
  startCountdown();
  console.log("[host] Отсчёт запущен");
}

function startCountdown() {
  clearCountdownInterval();
  countdownTimer = setInterval(async () => {
    let canceled = false;
    await runTransaction(roomRef(), (r) => {
      if (!r || r.status !== "countdown") { canceled = true; return r; }
      r.countdown = Math.max(0, (r.countdown || 0) - 1);
      if (r.countdown === 0) r.status = "racing";
      return r;
    });
    if (canceled) clearCountdownInterval();
  }, 1000);
}

async function resetRoom(clearPlayers = false) {
  clearResultsTimer();
  clearPlayerElements();
  clearCountdownInterval();

  await runTransaction(roomRef(), (r) => {
    if (!r) return { status: "lobby", countdown: 0, timeLeft: 60, players: {}, results: [] };
    r.status = "lobby";
    r.countdown = 0;
    r.timeLeft = 60;
    r.results = [];
    if (clearPlayers) {
      r.players = {};
    } else {
      Object.keys(r.players || {}).forEach(k => {
        if (r.players[k]) { r.players[k].pos = 0; r.players[k].online = true; }
      });
    }
    return r;
  });

  setView("lobby");
}

// === ПАНЕЛЬ ВЕДУЩЕГО ===
function renderPanel(room) {
  const players = room.players || {};

  if (countEl) countEl.textContent = Object.values(players).filter(p => p && p.online).length;

  if (playerList) {
    playerList.innerHTML = "";
    Object.entries(players).forEach(([id, p]) => {
      if (!p) return;
      const li = document.createElement("li");
      li.innerHTML = `<span>${p.nick}</span><span class="${p.online ? 'online' : 'offline'}">${p.online ? "🟢" : "⚪"}</span>`;
      playerList.appendChild(li);
    });
  }

  if (roundStatus) {
    roundStatus.textContent =
      { lobby: "ЛОББИ", countdown: "ОТСЧЁТ", racing: "ГОНКА", finished: "ФИНИШ" }[room.status]
      || "ЛОББИ";
  }
  if (timerEl) timerEl.textContent = Math.max(0, Math.round(room.timeLeft || 60));

  if (btnStart) {
    const hasReadyPlayers = Object.values(players).some(p => p && p.emoji && p.online !== false);
    btnStart.disabled = room.status !== "lobby" || !hasReadyPlayers;
  }
}

// === ЛОББИ ===
function renderLobbyList(players) {
  if (!pjLobbyList) return;
  const ready = Object.values(players || {}).filter(p => p && p.emoji && p.online);

  if (ready.length === 0) {
    pjLobbyList.innerHTML = '<li class="lobby-empty">Ожидаем игроков…</li>';
    return;
  }

  pjLobbyList.innerHTML = "";
  ready.forEach(p => {
    const li = document.createElement("li");
    const emojiSpan = document.createElement("span");
    emojiSpan.className = "lobby-emoji";
    emojiSpan.textContent = p.emoji;
    const nickSpan = document.createElement("span");
    nickSpan.className = "lobby-nick";
    nickSpan.textContent = p.nick;
    li.appendChild(emojiSpan);
    li.appendChild(nickSpan);
    pjLobbyList.appendChild(li);
  });
}

// === РЕЗУЛЬТАТЫ ===
function showResults(results) {
  setView("results");
  clearPlayerElements();

  allResults = results || [];
  currentResultsPage = 0;
  clearResultsTimer();

  podium.innerHTML = "";
  allResults.slice(0, 3).forEach((res, index) => {
    const div = document.createElement("div");
    div.className = `place place-${index + 1}`;
    div.innerHTML = `<span>${index + 1}. ${res.nick} ${res.emoji}</span>`;
    podium.appendChild(div);
  });

  const rest = allResults.slice(3);
  if (rest.length > 0) {
    renderResultsPage(rest, 0);
    const totalPages = Math.ceil(rest.length / RESULTS_PAGE_SIZE);
    if (totalPages > 1) {
      resultsTimer = setInterval(() => {
        currentResultsPage = (currentResultsPage + 1) % totalPages;
        renderResultsPage(rest, currentResultsPage);
      }, RESULTS_PAGE_INTERVAL);
    }
  } else {
    if (resultsList) resultsList.innerHTML = "";
    if (resultsPaginator) resultsPaginator.textContent = "";
  }
}

function renderResultsPage(rest, page) {
  if (!resultsList) return;
  const start = page * RESULTS_PAGE_SIZE;
  const pageItems = rest.slice(start, start + RESULTS_PAGE_SIZE);
  const totalPages = Math.ceil(rest.length / RESULTS_PAGE_SIZE);

  resultsList.innerHTML = "";
  pageItems.forEach((res, i) => {
    const globalPlace = start + i + 4;
    const li = document.createElement("li");
    const placeSpan = document.createElement("span");
    placeSpan.className = "results-place";
    placeSpan.textContent = `${globalPlace}.`;
    const nickSpan = document.createElement("span");
    nickSpan.className = "results-nick";
    nickSpan.textContent = res.nick;
    const emojiSpan = document.createElement("span");
    emojiSpan.className = "results-emoji";
    emojiSpan.textContent = res.emoji;
    li.appendChild(placeSpan);
    li.appendChild(nickSpan);
    li.appendChild(emojiSpan);
    resultsList.appendChild(li);
  });

  if (resultsPaginator) {
    resultsPaginator.textContent =
      totalPages > 1 ? `Страница ${page + 1} из ${totalPages}` : "";
  }
}

// === ЛОГИКА ГОНКИ ===
function startGameLogic() {
  if (isGameRunning) return;
  isGameRunning = true;
  let elapsed = 0;

  gameInterval = setInterval(() => {
    elapsed++;
    runTransaction(roomRef(), (r) => {
      if (!r) return r;
      r.timeLeft = Math.max(0, 60 - elapsed);
      return r;
    });
    if (elapsed >= 60) endGameByTime();
  }, 1000);
}

function scheduleRenderRace(players) {
  latestRacePlayers = players;
  if (raceRenderScheduled) return;
  raceRenderScheduled = true;

  requestAnimationFrame(() => {
    if (latestRacePlayers) renderRace(latestRacePlayers);
    raceRenderScheduled = false;
  });
}

function createLaneElements(playerId) {
  const lane = document.createElement("div");
  lane.className = "lane";

  const trail = document.createElement("div");
  trail.className = "player-trail";
  trail.style.backgroundColor = getPlayerColor(playerId);
  lane.appendChild(trail);

  const train = document.createElement("div");
  train.className = "player-train";

  const name = document.createElement("span");
  name.className = "player-name";
  name.style.backgroundColor = getPlayerColor(playerId, 30);
  name.style.borderColor      = getPlayerColor(playerId, 60);

  const emoji = document.createElement("span");
  emoji.className = "player-emoji";

  // Разные фазы боббинга
  const delay = getHash(playerId) % 1200;
  emoji.style.animationDelay = `-${delay}ms`;

  train.appendChild(name);
  train.appendChild(emoji);
  lane.appendChild(train);

  return { lane, train, trail, name, emoji };
}

function updateLeaderboard(topPlayers) {
  if (!raceLeaderboard) return;
  if (!topPlayers || topPlayers.length === 0) {
    raceLeaderboard.hidden = true;
    return;
  }
  raceLeaderboard.hidden = false;
  raceLeaderboard.innerHTML = "";

  topPlayers.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "lb-row";

    const place = document.createElement("span");
    place.className = `lb-place place-${i + 1}`;
    place.textContent = `${i + 1}.`;

    const emoji = document.createElement("span");
    emoji.className = "lb-emoji";
    emoji.textContent = p.emoji;

    const nick = document.createElement("span");
    nick.className = "lb-nick";
    nick.textContent = p.nick;

    const pct = document.createElement("span");
    pct.className = "lb-pct";
    pct.textContent = `${Math.round((p.pos || 0) * 100)}%`;

    row.appendChild(place);
    row.appendChild(emoji);
    row.appendChild(nick);
    row.appendChild(pct);
    raceLeaderboard.appendChild(row);
  });
}

function renderRace(players) {
  if (!raceTrack) return;

  const sorted = Object.entries(players || {})
    .filter(([, p]) => p && p.online && p.emoji)
    .sort(([, a], [, b]) => (b.pos || 0) - (a.pos || 0))
    .map(([id, p]) => ({ id, ...p }));

  // Мини-лидерборд: топ-5
  updateLeaderboard(sorted.slice(0, 5));

  const trackH = raceTrack.clientHeight || FALLBACK_TRACK_H;
  const trackW = raceTrack.clientWidth  || FALLBACK_TRACK_W;

  const maxLanes = Math.max(1, Math.floor(trackH / LANE_HEIGHT));
  const visible = sorted.slice(0, maxLanes);
  const hiddenCount = sorted.length - visible.length;

  const visibleIds = new Set(visible.map(p => p.id));

  playerElements.forEach((els, id) => {
    if (!visibleIds.has(id)) {
      els.lane.remove();
      playerElements.delete(id);
    }
  });

  const maxLeft = Math.max(100, trackW - START_X - FINISH_X_OFFSET);

  visible.forEach((player, index) => {
    let els = playerElements.get(player.id);
    if (!els) {
      els = createLaneElements(player.id);
      els.lane.style.transition = "none";
      els.train.style.transition = "none";
      els.trail.style.transition = "none";

      const pos = Math.min(player.pos || 0, 1);
      els.lane.style.top = `${index * LANE_HEIGHT}px`;
      els.train.style.left = `${START_X + pos * maxLeft}px`;
      els.trail.style.width = `${pos * maxLeft}px`;

      raceTrack.appendChild(els.lane);
      requestAnimationFrame(() => {
        els.lane.style.transition = "";
        els.train.style.transition = "";
        els.trail.style.transition = "";
      });
      playerElements.set(player.id, els);
    }

    const pos = Math.min(player.pos || 0, 1);
    els.name.textContent = player.nick;
    els.emoji.textContent = player.emoji;
    els.lane.style.top = `${index * LANE_HEIGHT}px`;
    els.train.style.left = `${START_X + pos * maxLeft}px`;
    els.trail.style.width = `${pos * maxLeft}px`;

    // Корона лидеру — первый (index === 0)
    els.lane.classList.toggle("is-leader", index === 0);
  });

  if (raceHint) {
    if (hiddenCount > 0) {
      const word = declOfNum(hiddenCount, ["участник", "участника", "участников"]);
      raceHint.textContent = `… и ещё ${hiddenCount} ${word}`;
      raceHint.hidden = false;
    } else {
      raceHint.hidden = true;
    }
  }
}

async function endGameByTime() {
  clearGameIntervals();

  await runTransaction(roomRef(), (r) => {
    if (!r) return r;
    r.status = "finished";

    const sorted = Object.values(r.players || {})
      .filter(p => p && p.online)
      .sort((a, b) => (b.pos || 0) - (a.pos || 0));

    r.results = sorted.map(p => ({ nick: p.nick, emoji: p.emoji }));
    return r;
  });
}

// === ПОДПИСКА ===
window.addEventListener("load", async () => {
  if (controlSection) controlSection.hidden = false;
  if (roomBadge) roomBadge.textContent = "Комната: game";

  // Синхронизируем CSS-переменные с JS-константами
  if (raceTrack) {
    raceTrack.style.setProperty("--start-x", START_X + "px");
    raceTrack.style.setProperty("--finish-offset", FINISH_X_OFFSET + "px");
  }

  try {
    await createRoom();
    console.log("[host] Комната создана");
  } catch (e) {
    console.error("[host] Не удалось создать комнату:", e);
  }

  try {
    unsub = onValue(roomRef(), (snap) => {
      const data = snap.val() || { status: "lobby", countdown: 0, players: {}, timeLeft: 60 };
      currentStatus = data.status;

      renderPanel(data);

      // Таймер гонки + финальные 5 секунд
      if (pjRaceTimer && data.status === "racing") {
        const tl = Math.max(0, Math.round(data.timeLeft || 60));
        pjRaceTimer.textContent = tl;
        pjRaceTimer.classList.toggle("final-spurt", tl <= 5 && tl > 0);
      } else if (pjRaceTimer) {
        pjRaceTimer.classList.remove("final-spurt");
      }

      if (currentView === "lobby") renderLobbyList(data.players);

      if (data.status === "countdown") {
        if (currentView !== "countdown") setView("countdown");
        updateCountdownDisplay(data.countdown || 0);
        if (!countdownTimer && (data.countdown || 0) > 0) {
          startCountdown();
          console.log("[host] Отсчёт восстановлен после обновления");
        }
      } else if (data.status === "racing") {
        clearCountdownInterval();
        if (!isGameRunning) startGameLogic();
        if (currentView !== "race") setView("race");
        scheduleRenderRace(data.players);
      } else if (data.status === "finished") {
        clearGameIntervals();
        showResults(data.results);
      } else if (data.status === "lobby") {
        if (currentView !== "lobby") setView("lobby");
      }
    });
    console.log("[host] Подписка активна");
  } catch (e) {
    console.error("[host] Не удалось подписаться:", e);
  }
});

window.addEventListener("beforeunload", () => {
  if (unsub) { try { unsub(); } catch (_) {} }
  clearGameIntervals();
  clearResultsTimer();
});
