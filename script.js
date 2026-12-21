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
const RACE_DURATION = 60;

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
  if (projectorWindow && !projectorWindow.closed) {
    projectorWindow.close();
    projectorWindow = null;
    updateProjectorButton();
    console.log('[host] Проектор закрыт');
    return;
  }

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
  }

  const features = [`width=${screenW}`, `height=${screenH}`];
  if (secondFound) features.push(`left=${screenX}`, `top=${screenY}`);
  features.push('menubar=no', 'toolbar=no', 'location=no', 'status=no', 'scrollbars=no', 'resizable=yes');

  const win = window.open('projector.html', 'gg-projector', features.join(','));
  if (!win) {
    alert('Не удалось открыть окно проектора. Разрешите всплывающие окна.');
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

setInterval(updateProjectorButton, 2000);

safeOnClick(btnProjector, openProjector, "Проектор");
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
    timeLeft: RACE_DURATION,
    raceStartedAt: null,
    players: {},
    results: []
  });
}

// === СТАРТ ГОНКИ ===
async function startRace() {
  clearGameIntervals();

  await runTransaction(roomRef(), (data) => {
    if (!data) {
      return {
        status: "countdown",
        countdown: COUNTDOWN_FROM,
        timeLeft: RACE_DURATION,
        raceStartedAt: null,
        players: {},
        results: []
      };
    }
    data.status = "countdown";
    data.countdown = COUNTDOWN_FROM;
    data.timeLeft = RACE_DURATION;
    data.raceStartedAt = null;  // установится, когда countdown дойдёт до 0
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
      if (r.countdown === 0) {
        r.status = "racing";
        // ✅ Фиксируем момент старта гонки
        r.raceStartedAt = Date.now();
      }
      return r;
    });
    if (canceled) clearCountdownInterval();
  }, 1000);
}

async function resetRoom(clearPlayers = false) {
  clearCountdownInterval();

  await runTransaction(roomRef(), (r) => {
    if (!r) {
      return { status: "lobby", countdown: 0, timeLeft: RACE_DURATION, raceStartedAt: null, players: {}, results: [] };
    }
    r.status = "lobby";
    r.countdown = 0;
    r.timeLeft = RACE_DURATION;
    r.raceStartedAt = null;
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

  // Таймер на панели — тоже по wall-clock
  if (timerEl) {
    if (room.status === "racing" && room.raceStartedAt) {
      const tl = Math.max(0, RACE_DURATION - Math.floor((Date.now() - room.raceStartedAt) / 1000));
      timerEl.textContent = tl;
    } else {
      timerEl.textContent = Math.max(0, Math.round(room.timeLeft || RACE_DURATION));
    }
  }

  if (btnStart) {
    const hasReadyPlayers = Object.values(players).some(p => p && p.emoji && p.online !== false);
    btnStart.disabled = room.status !== "lobby" || !hasReadyPlayers;
  }
}

// === ЛОГИКА ГОНКИ (wall-clock, не боится троттлинга) ===
function startGameLogic() {
  if (isGameRunning) return;
  isGameRunning = true;

  let raceStartedAt = null;

  const tick = async () => {
    if (!isGameRunning) return;

    // Первый тик — читаем raceStartedAt из Firebase
    if (raceStartedAt === null) {
      try {
        const snap = await new Promise((resolve) => {
          onValue(roomRef(), resolve, { onlyOnce: true });
        });
        const d = snap.val();
        if (d && d.raceStartedAt) {
          raceStartedAt = d.raceStartedAt;
        } else if (d && typeof d.timeLeft === "number") {
          // Fallback: вывести из timeLeft
          raceStartedAt = Date.now() - (RACE_DURATION - d.timeLeft) * 1000;
        } else {
          raceStartedAt = Date.now();
        }
        console.log('[host] raceStartedAt =', raceStartedAt);
      } catch (e) {
        console.warn('[host] Не удалось прочитать raceStartedAt:', e);
        raceStartedAt = Date.now();
      }
    }

    const elapsedMs = Date.now() - raceStartedAt;
    const secondsPassed = Math.floor(elapsedMs / 1000);
    const newTimeLeft = Math.min(RACE_DURATION, Math.max(0, RACE_DURATION - secondsPassed));

    // Обновляем timeLeft в Firebase (для совместимости и для старых клиентов)
    runTransaction(roomRef(), (r) => {
      if (!r) return r;
      r.timeLeft = newTimeLeft;
      return r;
    });

    if (secondsPassed >= RACE_DURATION) {
      await endGameByTime();
    }
  };

  tick();
  gameInterval = setInterval(tick, 1000);
}

async function endGameByTime() {
  clearGameIntervals();

  await runTransaction(roomRef(), (r) => {
    if (!r) return r;
    if (r.status !== "racing") return r;  // защита от повторного вызова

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
      const data = snap.val() || { status: "lobby", countdown: 0, players: {}, timeLeft: RACE_DURATION };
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
