import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, onValue, off, runTransaction } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

// === ГЛОБАЛЬНАЯ ДИАГНОСТИКА ===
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

// === ССЫЛКИ НА ЭЛЕМЕНТЫ ===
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
const podium       = el("podium");
const projectorView = el("projectorView");
const controlSection = el("control");

// === СОСТОЯНИЕ ===
let gameInterval = null;
let isGameRunning = false;
let currentView = "lobby"; // "lobby" | "race" | "results"

// === ВИДЫ ПРОЕКТОРА ===
function applyView() {
  if (!pjLobby || !pjRace || !pjResults) return; // защита от отсутствующих элементов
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
  if (!qrContainer) return;
  if (qrContainer.querySelector("img")) return;
  qrContainer.innerHTML = "";
  const img = document.createElement("img");
  img.src = "qr.png";
  img.alt = "QR-код";
  img.style.maxWidth = "100%";
  img.style.maxHeight = "100%";
  img.style.borderRadius = "8px";
  qrContainer.appendChild(img);
}

// === ПРИВЯЗКА КНОПОК (устойчиво к id или class, и к отсутствию элементов) ===
function safeOnClick(btn, handler, label) {
  if (!btn) {
    console.warn(`[host] Кнопка не найдена: ${label}`);
    return;
  }
  btn.onclick = async (e) => {
    try {
      await handler(e);
    } catch (err) {
      console.error(`[host] Ошибка в обработчике «${label}»:`, err);
      alert(`Ошибка: ${err.message || err}`);
    }
  };
}

safeOnClick(btnProjector, () => {
  if (!projectorView) return;
  projectorView.style.display = "flex";
  applyView();
}, "Проектор");

// Обе кнопки «Назад» — ищем и по id, и по class (устойчиво к любой версии HTML)
document.querySelectorAll("#btnBackToPanel, .btnBackToPanel").forEach(btn => {
  btn.onclick = () => {
    if (projectorView) projectorView.style.display = "none";
  };
});

safeOnClick(btnReset, async () => {
  clearGameIntervals();
  await resetRoom(true);
}, "Сброс");

safeOnClick(btnNewRound, async () => {
  clearGameIntervals();
  await resetRoom(false);
}, "Новый раунд");

safeOnClick(btnStart, async () => {
  await startRace();
}, "Старт");

// === СЛУЖЕБНОЕ ===
function clearGameIntervals() {
  if (gameInterval) {
    clearInterval(gameInterval);
    gameInterval = null;
  }
  isGameRunning = false;
}

async function createRoom() {
  await set(roomRef(), {
    status: "lobby",
    timeLeft: 60,
    players: {},
    results: []
  });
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
  setView("race");
  startGameLogic();
  console.log("[host] Гонка запущена");
}

async function resetRoom(clearPlayers = false) {
  await runTransaction(roomRef(), (r) => {
    if (!r) return { status: "lobby", timeLeft: 60, players: {}, results: [] };
    r.status = "lobby";
    r.timeLeft = 60;
    r.results = [];
    if (clearPlayers) {
      r.players = {};
    } else {
      Object.keys(r.players || {}).forEach(k => {
        if (r.players[k]) {
          r.players[k].pos = 0;
          r.players[k].online = true;
        }
      });
    }
    return r;
  });
  setView("lobby");
}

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

function showResults(results) {
  setView("results");
  if (!podium) return;
  podium.innerHTML = "";
  (results || []).slice(0, 3).forEach((res, index) => {
    const div = document.createElement("div");
    div.className = `place place-${index + 1}`;
    div.innerHTML = `<span>${index + 1}. ${res.nick} ${res.emoji}</span>`;
    podium.appendChild(div);
  });
}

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

function renderRace(players) {
  if (!raceTrack) return;
  raceTrack.innerHTML = '<div id="finishLine"></div>';

  const sortedPlayers = Object.values(players || {})
    .filter(p => p && p.online && p.emoji)
    .sort((a, b) => (b.pos || 0) - (a.pos || 0));

  const laneHeight = 45;

  sortedPlayers.forEach((player, index) => {
    const lane = document.createElement("div");
    lane.className = "lane";
    lane.style.top = `${index * laneHeight}px`;

    const train = document.createElement("div");
    train.className = "player-train";

    const nameSpan = document.createElement("span");
    nameSpan.className = "player-name";
    nameSpan.textContent = player.nick;

    const emojiSpan = document.createElement("span");
    emojiSpan.className = "player-emoji";
    emojiSpan.textContent = player.emoji;

    train.appendChild(nameSpan);
    train.appendChild(emojiSpan);
    lane.appendChild(train);
    raceTrack.appendChild(lane);

    train.style.left = `${Math.min(player.pos || 0, 1) * 1500}px`;
  });
}

async function endGameByTime() {
  clearGameIntervals();
  await runTransaction(roomRef(), (r) => {
    if (!r) return r;
    r.status = "finished";
    const sorted = Object.values(r.players || {})
      .filter(p => p && p.online)
      .sort((a, b) => (b.pos || 0) - (a.pos || 0))
      .slice(0, 3);
    r.results = sorted.map(p => ({ nick: p.nick, emoji: p.emoji }));
    return r;
  });
}

// === СТАРТ ПРИЛОЖЕНИЯ ===
let unsub = null;

window.addEventListener("load", async () => {
  // ✅ Сразу показываем панель управления, независимо от состояния базы
  if (controlSection) controlSection.hidden = false;
  if (roomBadge) roomBadge.textContent = "Комната: game";
  console.log("[host] Страница загружена, панель управления показана");

  // Пытаемся создать комнату — если упадёт, всё равно продолжаем работу
  try {
    await createRoom();
    console.log("[host] Комната создана/сброшена");
  } catch (e) {
    console.error("[host] Не удалось создать комнату:", e);
  }

  // Подписка на изменения (работает даже если createRoom упал)
  try {
    unsub = onValue(roomRef(), (snap) => {
      const data = snap.val() || { status: "lobby", players: {}, timeLeft: 60 };
      renderPanel(data);

      if (data.status === "racing") {
        if (!isGameRunning) startGameLogic();
        if (currentView !== "race") setView("race");
        renderRace(data.players);
      } else if (data.status === "finished") {
        clearGameIntervals();
        showResults(data.results);
      } else if (data.status === "lobby") {
        if (currentView !== "lobby") setView("lobby");
      }
    });
    console.log("[host] Подписка на комнату активна");
  } catch (e) {
    console.error("[host] Не удалось подписаться на комнату:", e);
  }
});

window.addEventListener("beforeunload", () => {
  if (unsub) {
    try { unsub(); } catch (_) {}
  }
  clearGameIntervals();
});
