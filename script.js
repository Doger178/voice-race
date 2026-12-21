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
const controlSection = el("control");

// === КОНСТАНТЫ ===
const COUNTDOWN_FROM = 5;

// === СОСТОЯНИЕ ===
let gameInterval = null;
let countdownTimer = null;
let isGameRunning = false;
let currentStatus = "lobby";
let unsub = null;
let projectorWindow = null;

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

// === ОТКРЫТИЕ / ЗАКРЫТИЕ ПРОЕКТОРА (toggle) ===
async function openProjector() {
  // Уже открыт — закрываем
  if (projectorWindow && !projectorWindow.closed) {
    projectorWindow.close();
    projectorWindow = null;
    updateProjectorButton();
    console.log('[host] Проектор закрыт');
    return;
  }

  // Ищем второй экран
  let screenX = null, screenY = null;
  let screenW = 1920, screenH = 1080;
  let secondFound = false;

  try {
    if ('getScreenDetails' in window) {
      const perm = await navigator.permissions.query({ name: 'window-management' });
      if (perm.state === 'granted') {
        const sd = await window.getScreenDetails();
        const second = sd.screens.find(s => !s.isPrimary);
        if (second) {
          screenX = second.availLeft;
          screenY = second.availTop;
          screenW = second.availWidth;
          screenH = second.availHeight;
          secondFound = true;
          console.log('[host] Второй экран найден:', second);
        }
      }
    }
  } catch (e) {
    console.log('[host] Screen Details недоступен:', e);
  }

  if (!secondFound && window.screen && window.screen.isExtended) {
    screenX = window.screen.width;
    screenY = 0;
    screenW = window.screen.width;
    screenH = window.screen.height;
    secondFound = true;
    console.log('[host] Multi-screen (fallback):', screenX, screenY);
  }

  const features = [`width=${screenW}`, `height=${screenH}`];
  if (secondFound) {
    features.push(`left=${screenX}`, `top=${screenY}`);
  }
  features.push('menubar=no', 'toolbar=no', 'location=no', 'status=no', 'scrollbars=no', 'resizable=yes');

  const win = window.open('projector.html', 'gg-projector', features.join(','));

  if (!win) {
    alert('Не удалось открыть окно проектора. Разрешите всплывающие окна для этого сайта и попробуйте снова.');
    return;
  }

  projectorWindow = win;
  updateProjectorButton();
  console.log('[host] Проектор открыт');
}

function updateProjectorButton() {
  if (!btnProjector) return;
  const isOpen = projectorWindow && !projectorWindow.closed;
  btnProjector.textContent = isOpen ? "Проектор ✓" : "Проектор";
  btnProjector.classList.toggle("projector-open", isOpen);
}

// Обновляем состояние кнопки раз в 2 сек (на случай, если окно закрыли крестиком)
setInterval(updateProjectorButton, 2000);

safeOnClick(btnProjector, openProjector, "Проектор");

// === КНОПКИ ИГРЫ ===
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

// === СТАРТ ГОНКИ ===
async function startRace() {
  clearGameIntervals();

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

      if (data.status === "countdown") {
        if (!countdownTimer && (data.countdown || 0) > 0) {
          startCountdown();
          console.log("[host] Отсчёт восстановлен после обновления");
        }
      } else if (data.status === "racing") {
        clearCountdownInterval();
        if (!isGameRunning) startGameLogic();
      } else if (data.status === "finished") {
        clearGameIntervals();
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
});
