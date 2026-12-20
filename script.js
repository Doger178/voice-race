import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, onValue, off, runTransaction } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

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

// ФИКСИРОВАННАЯ КОМНАТА
const ROOM_ID = "game";
const roomRef = () => ref(db, "rooms/" + ROOM_ID);

// === ССЫЛКИ НА ЭЛЕМЕНТЫ ===
const el = (id) => document.getElementById(id);
const btnProjector = el("btnProjector");
const btnStart = el("btnStart");
const btnReset = el("btnReset");
const btnNewRound = el("btnNewRound");
const roomBadge = el("roomBadge");
const roundStatus = el("roundStatus");
const timerEl = el("timer");
const playerList = el("playerList");
const countEl = el("count");
const pjLobby = el("pjLobby");
const pjRace = el("pjRace");
const pjResults = el("pjResults");
const qrContainer = el("qrContainer");
const raceTrack = el("raceTrack");
const podium = el("podium");

// === ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ ИГРЫ ===
let gameInterval = null;
let isGameRunning = false;

// === УПРАВЛЕНИЕ ВИДАМИ ПРОЕКТОРА ===
let currentView = "lobby"; // "lobby" | "race" | "results"

function applyView() {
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
  // Не пересоздаём картинку, если она уже есть
  if (qrContainer.querySelector("img")) return;
  qrContainer.innerHTML = "";
  const img = document.createElement("img");
  img.src = "qr.png"; // файл qr.png должен лежать рядом с host.html
  img.alt = "QR-код для входа";
  img.style.maxWidth = "100%";
  img.style.maxHeight = "100%";
  img.style.borderRadius = "8px";
  qrContainer.appendChild(img);
}

// === КНОПКИ УПРАВЛЕНИЯ ===
btnProjector.onclick = () => {
  document.getElementById("projectorView").style.display = "flex";
  applyView(); // показываем актуальный вид: лобби / гонка / результаты
};

// Обрабатываем ВСЕ кнопки "Назад" (их две — в лобби и в результатах)
document.querySelectorAll(".btnBackToPanel").forEach(btn => {
  btn.onclick = () => {
    document.getElementById("projectorView").style.display = "none";
  };
});

// Сброс — полностью очищает список участников
btnReset.onclick = async () => {
  clearGameIntervals();
  await resetRoom(true);
};

// Новый раунд — оставляет участников, обнуляет позиции
btnNewRound.onclick = async () => {
  clearGameIntervals();
  await resetRoom(false);
};

btnStart.onclick = async () => { await startRace(); };

// === СЛУЖЕБНОЕ ===
function clearGameIntervals() {
  if (gameInterval) {
    clearInterval(gameInterval);
    gameInterval = null;
  }
  isGameRunning = false;
}

// === СОЗДАНИЕ КОМНАТЫ ===
async function createRoom() {
  await set(roomRef(), {
    status: "lobby",
    timeLeft: 60,
    players: {},
    results: []
  });
}

// === СТАРТ ГОНКИ ===
async function startRace() {
  try {
    await runTransaction(roomRef(), (data) => {
      if (!data) {
        return { status: "racing", timeLeft: 60, players: {}, results: [] };
      }
      data.status = "racing";
      data.timeLeft = 60;
      data.results = [];
      Object.keys(data.players || {}).forEach(k => {
        if (data.players[k]) data.players[k].pos = 0;
      });
      return data;
    });

    // ✅ Переключаем проектор на вид гонки
    setView("race");
    startGameLogic();
    console.log("Гонка запущена!");
  } catch (error) {
    console.error("Ошибка запуска гонки:", error);
    alert("Не удалось запустить гонку.");
  }
}

// === СБРОС ИГРЫ ===
// clearPlayers = true  → «Сброс»: удаляем всех игроков
// clearPlayers = false → «Новый раунд»: оставляем игроков, сбрасываем позиции
async function resetRoom(clearPlayers = false) {
  await runTransaction(roomRef(), (r) => {
    if (!r) {
      return { status: "lobby", timeLeft: 60, players: {}, results: [] };
    }

    r.status = "lobby";
    r.timeLeft = 60;
    r.results = [];

    if (clearPlayers) {
      // ✅ Полностью очищаем список участников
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

// === ОТОБРАЖЕНИЕ ИГРОКОВ НА ГЛАВНОЙ ПАНЕЛИ ===
function renderPanel(room) {
  const players = room.players || {};

  countEl.textContent = Object.values(players).filter(p => p && p.online).length;

  playerList.innerHTML = "";
  Object.entries(players).forEach(([id, p]) => {
    if (!p) return;
    const li = document.createElement("li");
    li.innerHTML = `<span>${p.nick}</span><span class="${p.online ? 'online' : 'offline'}">${p.online ? "🟢" : "⚪"}</span>`;
    playerList.appendChild(li);
  });

  roundStatus.textContent = { lobby: "ЛОББИ", racing: "ГОНКА", finished: "ФИНИШ" }[room.status] || "ЛОББИ";
  timerEl.textContent = Math.max(0, Math.round(room.timeLeft || 60));

  // Разблокировка кнопки «Старт»: есть хотя бы один готовый игрок
  const hasReadyPlayers = Object.values(players).some(p => p && p.emoji && p.online !== false);
  btnStart.disabled = room.status !== "lobby" || !hasReadyPlayers;
}

// === ПОКАЗ РЕЗУЛЬТАТОВ ===
function showResults(results) {
  setView("results");

  podium.innerHTML = "";
  (results || []).slice(0, 3).forEach((res, index) => {
    const div = document.createElement("div");
    div.className = `place place-${index + 1}`;
    div.innerHTML = `<span>${index + 1}. ${res.nick} ${res.emoji}</span>`;
    podium.appendChild(div);
  });
}

// === ЛОГИКА ГОНКИ ===
function startGameLogic() {
  if (isGameRunning) return; // защита от двойного запуска
  isGameRunning = true;

  let elapsed = 0;

  gameInterval = setInterval(() => {
    elapsed++;

    runTransaction(roomRef(), (r) => {
      if (!r) return r;
      r.timeLeft = Math.max(0, 60 - elapsed);
      return r;
    });

    if (elapsed >= 60) {
      endGameByTime();
    }
  }, 1000);
}

// === ПЕРЕРИСОВКА ГОНКИ НА ПРОЕКТОРЕ ===
function renderRace(players) {
  // Очищаем трек перед перерисовкой
  raceTrack.innerHTML = '<div id="finishLine"></div>';

  // Сортируем: сначала те, кто ближе к финишу
  const sortedPlayers = Object.values(players || {})
    .filter(p => p && p.online && p.emoji)
    .sort((a, b) => (b.pos || 0) - (a.pos || 0));

  const laneHeight = 45; // Высота одной полосы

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

    // ДВИЖЕНИЕ ТОЛЬКО СЛЕВА НАПРАВО
    const progressX = Math.min(player.pos || 0, 1) * 1500;
    train.style.left = `${progressX}px`;
  });
}

// === ЗАВЕРШЕНИЕ ИГРЫ ===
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

// === ПОДПИСКА НА БАЗУ ДАННЫХ ===
let unsub = null;

window.addEventListener("load", async () => {
  await createRoom();
  roomBadge.textContent = "Комната: game";
  document.getElementById("control").hidden = false;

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
});

// === ЧИСТКА ПРИ ЗАКРЫТИИ ===
window.addEventListener("beforeunload", () => {
  if (unsub) off(unsub);
  clearGameIntervals();
});
