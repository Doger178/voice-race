import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, onValue, runTransaction } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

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
const db = getDatabase(app);

const ROOM_ID = "game";
const roomRef = ref(db, "rooms/" + ROOM_ID);

// === ЭЛЕМЕНТЫ ===
const el = (id) => document.getElementById(id);
const pjLobby = el("pjLobby");
const pjCountdown = el("pjCountdown");
const pjRace = el("pjRace");
const pjResults = el("pjResults");
const qrContainer = el("qrContainer");
const pjLobbyList = el("pjLobbyList");
const countdownNumber = el("countdownNumber");
const pjRaceTimer = el("pjRaceTimer");
const raceLeaderboard = el("raceLeaderboard");
const raceTrack = el("raceTrack");
const raceHint = el("raceHint");
const podium = el("podium");
const resultsList = el("resultsList");
const resultsPaginator = el("resultsPaginator");
const fullscreenHint = el("fullscreenHint");

// === КОНСТАНТЫ ===
const LANE_HEIGHT = 48;
const START_X = 240;
const FINISH_X_OFFSET = 60;
const RACE_DURATION = 60;
const RESULTS_PAGE_SIZE = 15;
const RESULTS_PAGE_INTERVAL = 5000;
const FALLBACK_TRACK_W = 1800;
const FALLBACK_TRACK_H = 900;

// === СОСТОЯНИЕ ===
let currentView = "lobby";
let currentStatus = "lobby";
let allResults = [];
let currentResultsPage = 0;
let resultsTimer = null;

const playerElements = new Map();
let latestRacePlayers = null;
let raceRenderScheduled = false;

// ✅ Для локального таймера
let raceStartedAtLocal = null;
let lastAutoEndAttempt = 0;

// ✅ Стабильное назначение дорожек
const laneAssignments = new Map();   // playerId → laneIndex
let nextLaneIndex = 0;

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

// === ВИДЫ ===
function setView(view) {
  currentView = view;
  pjLobby.hidden     = view !== "lobby";
  pjCountdown.hidden = view !== "countdown";
  pjRace.hidden      = view !== "race";
  pjResults.hidden   = view !== "results";
}

function renderQR() {
  if (qrContainer.querySelector("img")) return;
  qrContainer.innerHTML = "";
  const img = document.createElement("img");
  img.src = "qr.png";
  img.alt = "QR-код";
  qrContainer.appendChild(img);
}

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

function renderLobbyList(players) {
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
    resultsList.innerHTML = "";
    resultsPaginator.textContent = "";
  }
}

function renderResultsPage(rest, page) {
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
  resultsPaginator.textContent = totalPages > 1 ? `Страница ${page + 1} из ${totalPages}` : "";
}

function clearResultsTimer() {
  if (resultsTimer) { clearInterval(resultsTimer); resultsTimer = null; }
}

function clearPlayerElements() {
  playerElements.forEach(els => els.lane.remove());
  playerElements.clear();
  latestRacePlayers = null;
  raceLeaderboard.hidden = true;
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
  name.style.borderColor = getPlayerColor(playerId, 60);

  const emoji = document.createElement("span");
  emoji.className = "player-emoji";
  const delay = getHash(playerId) % 1200;
  emoji.style.animationDelay = `-${delay}ms`;

  train.appendChild(name);
  train.appendChild(emoji);
  lane.appendChild(train);

  return { lane, train, trail, name, emoji };
}

// Лидерборд — сортирует по позиции (это остаётся)
function updateLeaderboard(topPlayers) {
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
    place.className = "lb-place";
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
  // Все активные игроки, стабильно отсортированные по id (не по позиции!)
  const all = Object.entries(players || {})
    .filter(([, p]) => p && p.online && p.emoji)
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => a.id.localeCompare(b.id));

  // Лидерборд — по-прежнему топ-5 по позиции
  const sortedByPos = [...all].sort((a, b) => (b.pos || 0) - (a.pos || 0));
  updateLeaderboard(sortedByPos.slice(0, 5));

  const trackH = raceTrack.clientHeight || FALLBACK_TRACK_H;
  const trackW = raceTrack.clientWidth || FALLBACK_TRACK_W;
  const maxLanes = Math.max(1, Math.floor(trackH / LANE_HEIGHT));

  // ✅ Назначаем дорожки НОВЫМ игрокам (в стабильном порядке id).
  //    Уже назначенным — не меняем.
  for (const p of all) {
    if (!laneAssignments.has(p.id) && nextLaneIndex < maxLanes) {
      laneAssignments.set(p.id, nextLaneIndex++);
    }
  }

  // Игроки с назначенной дорожкой — в порядке дорожек
  const withLane = all
    .filter(p => laneAssignments.has(p.id))
    .sort((a, b) => laneAssignments.get(a.id) - laneAssignments.get(b.id));

  const hiddenCount = all.length - withLane.length;

  // Удаляем дорожки, которых больше нет в списке видимых
  const visibleIds = new Set(withLane.map(p => p.id));
  playerElements.forEach((els, id) => {
    if (!visibleIds.has(id)) {
      els.lane.remove();
      playerElements.delete(id);
    }
  });

  const maxLeft = Math.max(100, trackW - START_X - FINISH_X_OFFSET);

  withLane.forEach((player) => {
    const laneIndex = laneAssignments.get(player.id);
    let els = playerElements.get(player.id);

    if (!els) {
      els = createLaneElements(player.id);
      els.lane.style.transition = "none";
      els.train.style.transition = "none";
      els.trail.style.transition = "none";

      const pos = Math.min(player.pos || 0, 1);
      els.lane.style.top = `${laneIndex * LANE_HEIGHT}px`;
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
    // ✅ Дорожка (`top`) НЕ обновляется — закреплена при первом назначении
    els.train.style.left = `${START_X + pos * maxLeft}px`;
    els.trail.style.width = `${pos * maxLeft}px`;
    // ❌ Корона лидеру больше не выставляется
  });

  if (hiddenCount > 0) {
    const word = declOfNum(hiddenCount, ["участник", "участника", "участников"]);
    raceHint.textContent = `… и ещё ${hiddenCount} ${word}`;
    raceHint.hidden = false;
  } else {
    raceHint.hidden = true;
  }
}

// === КОНСТАНТЫ В CSS ===
raceTrack.style.setProperty("--start-x", START_X + "px");
raceTrack.style.setProperty("--finish-offset", FINISH_X_OFFSET + "px");

// === ПОДПИСКА НА FIREBASE ===
onValue(roomRef, (snap) => {
  const data = snap.val();
  if (!data) {
    currentStatus = "lobby";
    raceStartedAtLocal = null;
    setView("lobby");
    renderQR();
    renderLobbyList({});
    return;
  }

  currentStatus = data.status;

  if (data.status === "racing") {
    if (data.raceStartedAt) {
      raceStartedAtLocal = data.raceStartedAt;
    }
    setView("race");
    scheduleRenderRace(data.players);
  } else if (data.status === "lobby") {
    raceStartedAtLocal = null;
    setView("lobby");
    renderQR();
    renderLobbyList(data.players);
  } else if (data.status === "countdown") {
    raceStartedAtLocal = null;
    // ✅ Очищаем прежние назначения дорожек — новый забег начнётся с чистого листа
    laneAssignments.clear();
    nextLaneIndex = 0;
    setView("countdown");
    updateCountdownDisplay(data.countdown || 0);
  } else if (data.status === "finished") {
    raceStartedAtLocal = null;
    pjRaceTimer.classList.remove("final-spurt");
    showResults(data.results);
  }
});

// === ЛОКАЛЬНЫЙ ТАЙМЕР ===
setInterval(() => {
  if (currentStatus !== "racing") return;
  if (!raceStartedAtLocal) return;

  const elapsedMs = Date.now() - raceStartedAtLocal;
  const tl = Math.min(RACE_DURATION, Math.max(0, RACE_DURATION - Math.floor(elapsedMs / 1000)));

  pjRaceTimer.textContent = tl;
  pjRaceTimer.classList.toggle("final-spurt", tl <= 10 && tl > 0);

  // Если host заморожен — завершаем гонку сами
  if (tl <= 0 && Date.now() - lastAutoEndAttempt > 5000) {
    lastAutoEndAttempt = Date.now();
    console.log('[projector] Auto-ending race (host may be throttled)');
    runTransaction(roomRef, (r) => {
      if (!r) return r;
      if (r.status !== "racing") return r;
      r.status = "finished";
      const sorted = Object.values(r.players || {})
        .filter(p => p && p.online)
        .sort((a, b) => (b.pos || 0) - (a.pos || 0));
      r.results = sorted.map(p => ({ nick: p.nick, emoji: p.emoji }));
      return r;
    });
  }
}, 250);

// === FULLSCREEN ===
function tryFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
}

setTimeout(() => { tryFullscreen(); }, 300);

document.addEventListener("click", () => {
  if (!document.fullscreenElement) tryFullscreen();
  if (fullscreenHint) fullscreenHint.classList.add("hidden-hint");
});

document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement) {
    fullscreenHint.classList.add("hidden-hint");
  } else {
    fullscreenHint.classList.remove("hidden-hint");
  }
});
