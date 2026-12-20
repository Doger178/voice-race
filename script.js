import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, onValue, off, runTransaction } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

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

// === КОНСТАНТЫ ===
const LANE_HEIGHT = 40;
const RACE_LINE_OFFSET = 100; // px справа от финиша
const RESULTS_PAGE_SIZE = 15;
const RESULTS_PAGE_INTERVAL = 5000; // ms
const FALLBACK_TRACK_W = 1500;
const FALLBACK_TRACK_H = 900;

// === СОСТОЯНИЕ ===
let gameInterval = null;
let isGameRunning = false;
let currentView = "lobby";
let currentStatus = "lobby";
let unsub = null;

// Результаты
let allResults = [];
let currentResultsPage = 0;
let resultsTimer = null;

// Анимация гонки
const playerElements = new Map(); // playerId -> { lane, train, name, emoji }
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

// === ВИДЫ ПРОЕКТОРА ===
function applyView() {
  if (!pjLobby || !pjRace || !pjResults) return;
  pjLobby.hidden   = currentView !== "lobby";
  pjRace.hidden    = currentView !== "race";
  pjResults.hidden = currentView !== "results";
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
  // После показа пересчитываем раскладку гонки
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
function clearGameIntervals() {
  if (gameInterval) { clearInterval(gameInterval); gameInterval = null; }
  isGameRunning = false;
}

function clearPlayerElements() {
  playerElements.forEach(els => els.lane.remove());
  playerElements.clear();
  latestRacePlayers = null;
}

function clearResultsTimer() {
  if (resultsTimer) { clearInterval(resultsTimer); resultsTimer = null; }
}

// === КОМНАТА ===
async function createRoom() {
  await set(roomRef(), { status: "lobby", timeLeft: 60, players: {}, results: [] });
}

async function startRace() {
  await runTransaction(roomRef(), (data) => {
    if (!data) return { status: "racing", timeLeft: 60, players: {}, results: [] };
    data.status = "racing";
    data.timeLeft = 60;
    data.results = [];
    Object.keys(data.players || {}).forEach(k => {
      if (data.players[k]) data.players[k].pos = 0;
    });
    return data;
  });
  clearResultsTimer();
  clearPlayerElements();
  setView("race");
  startGameLogic();
  console.log("[host] Гонка запущена");
}

async function resetRoom(clearPlayers = false) {
  clearResultsTimer();
  clearPlayerElements();

  await runTransaction(roomRef(), (r) => {
    if (!r) return { status: "lobby", timeLeft: 60, players: {}, results: [] };
    r.status = "lobby";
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
    roundStatus.textContent = { lobby: "ЛОББИ", racing: "ГОНКА", finished: "ФИНИШ" }[room.status] || "ЛОББИ";
  }
  if (timerEl) timerEl.textContent = Math.max(0, Math.round(room.timeLeft || 60));

  if (btnStart) {
    const hasReadyPlayers = Object.values(players).some(p => p && p.emoji && p.online !== false);
    btnStart.disabled = room.status !== "lobby" || !hasReadyPlayers;
  }
}

// === ЛОББИ НА ПРОЕКТОРЕ ===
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

  // Пьедестал — топ-3
  podium.innerHTML = "";
  allResults.slice(0, 3).forEach((res, index) => {
    const div = document.createElement("div");
    div.className = `place place-${index + 1}`;
    div.innerHTML = `<span>${index + 1}. ${res.nick} ${res.emoji}</span>`;
    podium.appendChild(div);
  });

  // Пагинация для всех остальных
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

// === ГОНКА НА ПРОЕКТОРЕ (плавная анимация) ===
function scheduleRenderRace(players) {
  latestRacePlayers = players;
  if (raceRenderScheduled) return;
  raceRenderScheduled = true;

  requestAnimationFrame(() => {
    if (latestRacePlayers) renderRace(latestRacePlayers);
    raceRenderScheduled = false;
  });
}

function createLaneElements() {
  const lane = document.createElement("div");
  lane.className = "lane";

  const train = document.createElement("div");
  train.className = "player-train";

  const name = document.createElement("span");
  name.className = "player-name";

  const emoji = document.createElement("span");
  emoji.className = "player-emoji";

  train.appendChild(name);
  train.appendChild(emoji);
  lane.appendChild(train);

  return { lane, train, name, emoji };
}

function renderRace(players) {
  if (!raceTrack) return;

  const sorted = Object.entries(players || {})
    .filter(([, p]) => p && p.online && p.emoji)
    .sort(([, a], [, b]) => (b.pos || 0) - (a.pos || 0))
    .map(([id, p]) => ({ id, ...p }));

  const trackH = raceTrack.clientHeight || FALLBACK_TRACK_H;
  const trackW = raceTrack.clientWidth  || FALLBACK_TRACK_W;

  const maxLanes = Math.max(1, Math.floor(trackH / LANE_HEIGHT));
  const visible = sorted.slice(0, maxLanes);
  const hiddenCount = sorted.length - visible.length;

  const visibleIds = new Set(visible.map(p => p.id));

  // Удаляем дорожки для тех, кто больше не в топе
  playerElements.forEach((els, id) => {
    if (!visibleIds.has(id)) {
      els.lane.remove();
      playerElements.delete(id);
    }
  });

  const maxLeft = Math.max(100, trackW - RACE_LINE_OFFSET);

  // Обновляем/создаём дорожки
  visible.forEach((player, index) => {
    let els = playerElements.get(player.id);
    if (!els) {
      els = createLaneElements();
      // Начальная позиция без анимации
      els.lane.style.transition = "none";
      els.train.style.transition = "none";
      els.lane.style.top = `${index * LANE_HEIGHT}px`;
      els.train.style.left = `${Math.min(player.pos || 0, 1) * maxLeft}px`;
      raceTrack.appendChild(els.lane);
      // Возвращаем transition на следующем кадре
      requestAnimationFrame(() => {
        els.lane.style.transition = "";
        els.train.style.transition = "";
      });
      playerElements.set(player.id, els);
    }

    els.name.textContent = player.nick;
    els.emoji.textContent = player.emoji;
    els.lane.style.top = `${index * LANE_HEIGHT}px`;
    els.train.style.left = `${Math.min(player.pos || 0, 1) * maxLeft}px`;
  });

  // Подсказка о скрытых участниках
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

// === ФИНИШ ===
async function endGameByTime() {
  clearGameIntervals();

  await runTransaction(roomRef(), (r) => {
    if (!r) return r;
    r.status = "finished";

    const sorted = Object.values(r.players || {})
      .filter(p => p && p.online)
      .sort((a, b) => (b.pos || 0) - (a.pos || 0));

    // Сохраняем ВСЕХ (не slice(0,3)) — пагинация покажет остальных
    r.results = sorted.map(p => ({ nick: p.nick, emoji: p.emoji }));
    return r;
  });
}

// === ПОДПИСКА ===
window.addEventListener("load", async () => {
  if (controlSection) controlSection.hidden = false;
  if (roomBadge) roomBadge.textContent = "Комната: game";

  try {
    await createRoom();
    console.log("[host] Комната создана");
  } catch (e) {
    console.error("[host] Не удалось создать комнату:", e);
  }

  try {
    unsub = onValue(roomRef(), (snap) => {
      const data = snap.val() || { status: "lobby", players: {}, timeLeft: 60 };
      currentStatus = data.status;

      renderPanel(data);

      if (currentView === "lobby") renderLobbyList(data.players);

      if (data.status === "racing") {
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
