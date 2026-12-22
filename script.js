import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, get, update, onValue } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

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
const btnAddBot    = el("btnAddBot");
const roomBadge    = el("roomBadge");
const roundStatus  = el("roundStatus");
const timerEl      = el("timer");
const playerList   = el("playerList");
const countEl      = el("count");
const controlSection = el("control");

// === КОНСТАНТЫ ===
const COUNTDOWN_FROM = 5;
const RACE_DURATION = 60;

// Боты
const BOT_EMOJIS = ["🐻","🦊","🐼","🐯","🦁","🐸","🐷","🐮","🐔","🐶"];
const BOT_NAMES  = ["Вася","Петя","Маша","Катя","Дима","Оля","Коля","Соня","Лёша","Таня"];

// === СОСТОЯНИЕ ===
let gameInterval = null;
let countdownTimer = null;
let isGameRunning = false;
let currentStatus = "lobby";
let unsub = null;
let projectorWindow = null;

// Боты
const botIds = new Set();
const botSpeeds = new Map();
let botInterval = null;
let botCounter = 0;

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

// === БОТЫ ===
function generateBotId() {
  return "bot_" + Date.now().toString(36) + "_" + Math.random().toString(36).substr(2, 4);
}

async function addBot() {
  if (currentStatus !== "lobby") {
    alert("Ботов можно добавлять только в лобби");
    return;
  }

  const id = generateBotId();
  botCounter++;
  const nick = `Бот ${BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]} #${botCounter}`;
  const emoji = BOT_EMOJIS[Math.floor(Math.random() * BOT_EMOJIS.length)];
  const speed = 0.005 + Math.random() * 0.015;

  await set(ref(db, `rooms/${ROOM_ID}/players/${id}`), {
    nick: nick,
    emoji: emoji,
    pos: 0,
    online: true,
    isBot: true
  });

  botIds.add(id);
  botSpeeds.set(id, speed);
  console.log(`[host] Бот добавлен: ${nick} ${emoji} (speed ${speed.toFixed(3)})`);
}

function startBotTick() {
  if (botInterval) return;

  botInterval = setInterval(async () => {
    if (currentStatus !== "racing") return;

    for (const id of botIds) {
      const speed = botSpeeds.get(id) || 0.01;

      if (Math.random() < 0.15) continue;

      try {
        const snap = await get(ref(db, `rooms/${ROOM_ID}/players/${id}`));
        const p = snap.val();

        if (!p) {
          botIds.delete(id);
          botSpeeds.delete(id);
          continue;
        }

        const newPos = Math.min((p.pos || 0) + speed, 1);
        await set(ref(db, `rooms/${ROOM_ID}/players/${id}/pos`), newPos);
      } catch (e) {
        console.warn(`[host] Ошибка обновления бота ${id}:`, e);
      }
    }
  }, 1000);
}

function stopBotTick() {
  if (botInterval) {
    clearInterval(botInterval);
    botInterval = null;
  }
}

function clearBotIds() {
  botIds.clear();
  botSpeeds.clear();
}

// === КНОПКИ ===
safeOnClick(btnProjector, openProjector, "Проектор");
safeOnClick(btnAddBot, addBot, "Тест-бот");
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
    results: null
  });
}

// === СТАРТ ГОНКИ ===
// Используем update (а не transaction), чтобы не конфликтовать с параллельными записями
async function startRace() {
  clearGameIntervals();

  const snap = await get(roomRef());
  const data = snap.val() || {};

  const updates = {
    status: "countdown",
    countdown: COUNTDOWN_FROM,
    timeLeft: RACE_DURATION,
    raceStartedAt: null,
    results: null
  };

  Object.keys(data.players || {}).forEach(k => {
    if (data.players[k]) updates[`players/${k}/pos`] = 0;
  });

  await update(roomRef(), updates);
  startCountdown();
  console.log("[host] Отсчёт запущен");
}

function startCountdown() {
  clearCountdownInterval();
  countdownTimer = setInterval(async () => {
    try {
      const snap = await get(roomRef());
      const r = snap.val();
      if (!r || r.status !== "countdown") {
        clearCountdownInterval();
        return;
      }

      const next = Math.max(0, (r.countdown || 0) - 1);
      if (next === 0) {
        await update(roomRef(), {
          countdown: 0,
          status: "racing",
          raceStartedAt: Date.now()
        });
        clearCountdownInterval();
      } else {
        await update(roomRef(), { countdown: next });
      }
    } catch (e) {
      console.error("[host] Ошибка отсчёта:", e);
    }
  }, 1000);
}

async function resetRoom(clearPlayers = false) {
  clearCountdownInterval();

  if (clearPlayers) {
    clearBotIds();
    botCounter = 0;
    // Полная перезапись узла — атомарно, без чтения
    await set(roomRef(), {
      status: "lobby",
      countdown: 0,
      timeLeft: RACE_DURATION,
      raceStartedAt: null,
      players: {},
      results: null
    });
  } else {
    // Новый раунд: сбрасываем только нужные поля, остальных не трогаем
    const snap = await get(roomRef());
    const data = snap.val() || {};

    const updates = {
      status: "lobby",
      countdown: 0,
      timeLeft: RACE_DURATION,
      raceStartedAt: null,
      results: null
    };

    Object.keys(data.players || {}).forEach(k => {
      if (data.players[k]) {
        updates[`players/${k}/pos`] = 0;
        updates[`players/${k}/online`] = true;
      }
    });

    await update(roomRef(), updates);
  }
}

// === ПАНЕЛЬ ВЕДУЩЕГО ===
function renderPanel(room) {
  const players = room.players || {};

  if (countEl) countEl.textContent = Object.values(players).filter(p => p && p.online).length;

  if (playerList) {
    playerList.innerHTML = "";
    Object.entries(players).forEach(([id, p]) => {
      if (!p) return;
      const botBadge = p.isBot ? ' <span style="opacity:.5; font-size:.8em;">🤖</span>' : '';
      const li = document.createElement("li");
      li.innerHTML = `<span>${p.nick}${botBadge}</span><span class="${p.online ? 'online' : 'offline'}">${p.online ? "🟢" : "⚪"}</span>`;
      playerList.appendChild(li);
    });
  }

  if (roundStatus) {
    roundStatus.textContent =
      { lobby: "ЛОББИ", countdown: "ОТСЧЁТ", racing: "ГОНКА", finished: "ФИНИШ" }[room.status]
      || "ЛОББИ";
  }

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

// === ЛОГИКА ГОНКИ (wall-clock) ===
function startGameLogic() {
  if (isGameRunning) return;
  isGameRunning = true;

  let raceStartedAt = null;

  const tick = async () => {
    if (!isGameRunning) return;

    if (raceStartedAt === null) {
      try {
        const snap = await get(roomRef());
        const d = snap.val();
        if (d && d.raceStartedAt) {
          raceStartedAt = d.raceStartedAt;
        } else if (d && typeof d.timeLeft === "number") {
          raceStartedAt = Date.now() - (RACE_DURATION - d.timeLeft) * 1000;
        } else {
          raceStartedAt = Date.now();
        }
      } catch (e) {
        raceStartedAt = Date.now();
      }
    }

    const elapsedMs = Date.now() - raceStartedAt;
    const secondsPassed = Math.floor(elapsedMs / 1000);
    const newTimeLeft = Math.min(RACE_DURATION, Math.max(0, RACE_DURATION - secondsPassed));

    try {
      await update(roomRef(), { timeLeft: newTimeLeft });
    } catch (e) {
      console.warn("[host] Ошибка обновления timeLeft:", e);
    }

    if (secondsPassed >= RACE_DURATION) {
      await endGameByTime();
    }
  };

  tick();
  gameInterval = setInterval(tick, 1000);
}

async function endGameByTime() {
  try {
    const snap = await get(roomRef());
    const data = snap.val();
    if (!data || data.status !== "racing") return;

    const sorted = Object.values(data.players || {})
      .filter(p => p && p.online)
      .sort((a, b) => (b.pos || 0) - (a.pos || 0));

    const results = sorted.map(p => ({ nick: p.nick, emoji: p.emoji }));

    await update(roomRef(), { status: "finished", results: results });
    console.log("[host] Гонка завершена");
  } catch (e) {
    console.error("[host] Ошибка завершения гонки:", e);
  }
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

  startBotTick();

  try {
    unsub = onValue(roomRef(), (snap) => {
      const data = snap.val() || { status: "lobby", countdown: 0, players: {}, timeLeft: RACE_DURATION };
      currentStatus = data.status;

      // Восстановление списка ботов
      const players = data.players || {};
      Object.entries(players).forEach(([id, p]) => {
        if (p && p.isBot && !botIds.has(id)) {
          botIds.add(id);
          if (!botSpeeds.has(id)) {
            botSpeeds.set(id, 0.005 + Math.random() * 0.015);
          }
          const m = /#(\d+)$/.exec(p.nick || "");
          if (m) {
            const n = parseInt(m[1], 10);
            if (n > botCounter) botCounter = n;
          }
        }
      });

      renderPanel(data);

      if (data.status === "countdown") {
        if (!countdownTimer && (data.countdown || 0) > 0) {
          startCountdown();
          console.log("[host] Отсчёт восстановлен");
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
  stopBotTick();
});
