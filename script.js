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
const btnNextStage = el("btnNextStage");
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

const BOT_EMOJIS = ["🐻","🦊","🐼","🐯","🦁","🐸","🐷","🐮","🐔","🐶"];
const BOT_NAMES  = ["Вася","Петя","Маша","Катя","Дима","Оля","Коля","Соня","Лёша","Таня"];

// === СОСТОЯНИЕ ===
let gameInterval = null;
let countdownTimer = null;
let isGameRunning = false;
let currentStatus = "lobby";
let unsub = null;
let projectorWindow = null;

const botIds = new Set();
const botSpeeds = new Map();
let botInterval = null;
let botCounter = 0;

// === ПРИВЯЗКА КНОПОК ===
function safeOnClick(btn, handler, label) {
  if (!btn) { console.warn(`[host] Кнопка не найдена: ${label}`); return; }
  btn.onclick = async (e) => {
    try { await handler(e); }
    catch (err) {
      console.error(`[host] Ошибка в «${label}»:`, err);
      alert(`Ошибка: ${err.message || err}`);
    }
  };
}

// === ПРОЕКТОР ===
async function openProjector() {
  if (projectorWindow && !projectorWindow.closed) {
    projectorWindow.close();
    projectorWindow = null;
    updateProjectorButton();
    return;
  }

  let screenX = null, screenY = null, screenW = 1920, screenH = 1080, secondFound = false;
  try {
    if ('getScreenDetails' in window) {
      const perm = await navigator.permissions.query({ name: 'window-management' });
      if (perm.state === 'granted') {
        const sd = await window.getScreenDetails();
        const second = sd.screens.find(s => !s.isPrimary);
        if (second) {
          screenX = second.availLeft; screenY = second.availTop;
          screenW = second.availWidth; screenH = second.availHeight;
          secondFound = true;
        }
      }
    }
  } catch (e) { console.log('[host] Screen Details недоступен:', e); }

  if (!secondFound && window.screen && window.screen.isExtended) {
    screenX = window.screen.width; screenY = 0;
    screenW = window.screen.width; screenH = window.screen.height;
    secondFound = true;
  }

  const features = [`width=${screenW}`, `height=${screenH}`];
  if (secondFound) features.push(`left=${screenX}`, `top=${screenY}`);
  features.push('menubar=no', 'toolbar=no', 'location=no', 'status=no', 'scrollbars=no', 'resizable=yes');

  const win = window.open('projector.html', 'gg-projector', features.join(','));
  if (!win) { alert('Не удалось открыть окно проектора.'); return; }
  projectorWindow = win;
  updateProjectorButton();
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
    nick, emoji, pos: 0, online: true, isBot: true, eliminated: false
  });

  botIds.add(id);
  botSpeeds.set(id, speed);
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
        if (!p || p.eliminated) continue;

        const newPos = Math.min((p.pos || 0) + speed, 1);
        await set(ref(db, `rooms/${ROOM_ID}/players/${id}/pos`), newPos);
      } catch (e) { console.warn(`[host] Ошибка бота ${id}:`, e); }
    }
  }, 1000);
}

function stopBotTick() {
  if (botInterval) { clearInterval(botInterval); botInterval = null; }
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
safeOnClick(btnNextStage, async () => { await handleNextStage(); }, "Следующий этап");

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
    stage: "round1",
    countdown: 0,
    timeLeft: RACE_DURATION,
    raceStartedAt: null,
    players: {},
    results: null
  });
}

// === СТАРТ ГОНКИ ===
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
}

function startCountdown() {
  clearCountdownInterval();
  countdownTimer = setInterval(async () => {
    try {
      const snap = await get(roomRef());
      const r = snap.val();
      if (!r || r.status !== "countdown") { clearCountdownInterval(); return; }

      const next = Math.max(0, (r.countdown || 0) - 1);
      if (next === 0) {
        await update(roomRef(), {
          countdown: 0, status: "racing", raceStartedAt: Date.now()
        });
        clearCountdownInterval();
      } else {
        await update(roomRef(), { countdown: next });
      }
    } catch (e) { console.error("[host] Ошибка отсчёта:", e); }
  }, 1000);
}

// === СБРОС / НОВЫЙ РАУНД ===
async function resetRoom(clearPlayers = false) {
  clearCountdownInterval();

  if (clearPlayers) {
    clearBotIds();
    botCounter = 0;
    await set(roomRef(), {
      status: "lobby",
      stage: "round1",
      countdown: 0,
      timeLeft: RACE_DURATION,
      raceStartedAt: null,
      players: {},
      results: null
    });
  } else {
    const snap = await get(roomRef());
    const data = snap.val() || {};

    const updates = {
      status: "lobby",
      stage: "round1",
      countdown: 0,
      timeLeft: RACE_DURATION,
      raceStartedAt: null,
      results: null
    };

    Object.keys(data.players || {}).forEach(k => {
      if (data.players[k]) {
        updates[`players/${k}/pos`] = 0;
        updates[`players/${k}/online`] = true;
        updates[`players/${k}/eliminated`] = false;
        updates[`players/${k}/eliminatedPlace`] = null;
      }
    });

    await update(roomRef(), updates);
  }
}

// === ТУРНИРНАЯ ЛОГИКА ===
function computeQualifiers(players) {
  const eligible = Object.entries(players || {})
    .filter(([id, p]) => p && p.online && p.emoji && !p.eliminated)
    .sort((a, b) => (b[1].pos || 0) - (a[1].pos || 0));

  const total = eligible.length;
  if (total === 0) return { qualifiers: [], eliminated: [], total: 0 };

  const count = Math.min(total, Math.max(3, Math.ceil(total * 0.5)));

  const qualifiers = eligible.slice(0, count).map(([id, p], i) => ({ id, ...p, place: i + 1 }));
  const eliminated = eligible.slice(count).map(([id, p], i) => ({ id, ...p, place: count + i + 1 }));

  return { qualifiers, eliminated, total };
}

async function announceStage(kind) {
  const snap = await get(roomRef());
  const data = snap.val();
  if (!data || data.status !== "finished") return;

  const players = data.players || {};
  const { qualifiers, eliminated } = computeQualifiers(players);

  const qualifiedIds = new Set(qualifiers.map(q => q.id));
  const updates = {
    status: kind === "semifinal" ? "semifinal_announce" : "final_announce",
    stage: kind
  };

  Object.entries(players).forEach(([id, p]) => {
    if (!p) return;
    if (qualifiedIds.has(id)) {
      updates[`players/${id}/eliminated`] = false;
      updates[`players/${id}/eliminatedPlace`] = null;
    } else if (!p.eliminated) {
      // Только что выбывшие (не из прошлых раундов)
      const elim = eliminated.find(e => e.id === id);
      updates[`players/${id}/eliminated`] = kind;
      updates[`players/${id}/eliminatedPlace`] = elim ? elim.place : null;
    }
  });

  await update(roomRef(), updates);
  console.log(`[host] Объявлен ${kind}: ${qualifiers.length} прошли, ${eliminated.length} выбыли`);
}

async function prepareStage(stage) {
  const snap = await get(roomRef());
  const data = snap.val();
  if (!data) return;

  const expectedStatus = stage === "semifinal" ? "semifinal_announce" : "final_announce";
  if (data.status !== expectedStatus || data.stage !== stage) return;

  const updates = {
    status: "lobby",
    timeLeft: RACE_DURATION,
    raceStartedAt: null,
    results: null
  };

  Object.keys(data.players || {}).forEach(k => {
    if (data.players[k]) updates[`players/${k}/pos`] = 0;
  });

  await update(roomRef(), updates);
}

async function handleNextStage() {
  const snap = await get(roomRef());
  const data = snap.val();
  if (!data) return;

  const { status, stage } = data;

  if (status === "finished" && stage === "round1") {
    await announceStage("semifinal");
  } else if (status === "semifinal_announce") {
    await prepareStage("semifinal");
  } else if (status === "finished" && stage === "semifinal") {
    await announceStage("final");
  } else if (status === "final_announce") {
    await prepareStage("final");
  } else {
    console.warn("[host] handleNextStage: неожиданное состояние", { status, stage });
  }
}

// === ПАНЕЛЬ ВЕДУЩЕГО ===
function renderPanel(room) {
  const players = room.players || {};
  const status = room.status;
  const stage = room.stage || "round1";

  if (countEl) {
    countEl.textContent = Object.values(players)
      .filter(p => p && p.online && !p.eliminated).length;
  }

  if (playerList) {
    playerList.innerHTML = "";
    Object.entries(players).forEach(([id, p]) => {
      if (!p) return;
      const botBadge = p.isBot ? ' <span style="opacity:.5; font-size:.8em;">🤖</span>' : '';
      const elimBadge = p.eliminated ? ` <span style="color:#e94560;">❌</span>` : '';
      const li = document.createElement("li");
      li.innerHTML = `<span>${p.nick}${botBadge}${elimBadge}</span><span class="${p.online ? 'online' : 'offline'}">${p.online ? "🟢" : "⚪"}</span>`;
      playerList.appendChild(li);
    });
  }

  if (roundStatus) {
    let txt;
    if (status === "lobby") {
      if (stage === "semifinal") txt = "ПОЛУФИНАЛ";
      else if (stage === "final") txt = "ФИНАЛ";
      else txt = "ЛОББИ";
    } else if (status === "semifinal_announce") {
      txt = "ОБЪЯВЛЕНИЕ ПОЛУФИНАЛА";
    } else if (status === "final_announce") {
      txt = "ОБЪЯВЛЕНИЕ ФИНАЛА";
    } else {
      txt = { countdown: "ОТСЧЁТ", racing: "ГОНКА", finished: "ФИНИШ" }[status] || "ЛОББИ";
    }
    roundStatus.textContent = txt;
  }

  if (timerEl) {
    if (status === "racing" && room.raceStartedAt) {
      const tl = Math.max(0, RACE_DURATION - Math.floor((Date.now() - room.raceStartedAt) / 1000));
      timerEl.textContent = tl;
    } else {
      timerEl.textContent = Math.max(0, Math.round(room.timeLeft || RACE_DURATION));
    }
  }

  // === КНОПКИ ===
  if (btnStart) {
    btnStart.hidden = status !== "lobby";
    const hasReady = Object.values(players).some(p => p && p.emoji && p.online && !p.eliminated);
    btnStart.disabled = status !== "lobby" || !hasReady;
    if (stage === "semifinal") btnStart.textContent = "Запуск полуфинала";
    else if (stage === "final") btnStart.textContent = "Запуск финала";
    else btnStart.textContent = "Старт";
  }

  if (btnNextStage) {
    if (status === "finished" && stage === "round1") {
      btnNextStage.hidden = false;
      btnNextStage.textContent = "Полуфинал";
    } else if (status === "semifinal_announce") {
      btnNextStage.hidden = false;
      btnNextStage.textContent = "Готовность полуфинала";
    } else if (status === "finished" && stage === "semifinal") {
      btnNextStage.hidden = false;
      btnNextStage.textContent = "Финал";
    } else if (status === "final_announce") {
      btnNextStage.hidden = false;
      btnNextStage.textContent = "Готовность финала";
    } else {
      btnNextStage.hidden = true;
    }
  }

  if (btnNewRound) {
    btnNewRound.hidden = !(
      status === "lobby" || status === "finished" ||
      status === "semifinal_announce" || status === "final_announce"
    );
  }

  if (btnAddBot) {
    btnAddBot.hidden = !(status === "lobby" && stage === "round1");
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
        if (d && d.raceStartedAt) raceStartedAt = d.raceStartedAt;
        else if (d && typeof d.timeLeft === "number") raceStartedAt = Date.now() - (RACE_DURATION - d.timeLeft) * 1000;
        else raceStartedAt = Date.now();
      } catch (e) { raceStartedAt = Date.now(); }
    }

    const elapsedMs = Date.now() - raceStartedAt;
    const secondsPassed = Math.floor(elapsedMs / 1000);
    const newTimeLeft = Math.min(RACE_DURATION, Math.max(0, RACE_DURATION - secondsPassed));

    try { await update(roomRef(), { timeLeft: newTimeLeft }); }
    catch (e) { console.warn("[host] Ошибка timeLeft:", e); }

    if (secondsPassed >= RACE_DURATION) await endGameByTime();
  };

  tick();
  gameInterval = setInterval(tick, 1000);
}

async function endGameByTime() {
  try {
    const snap = await get(roomRef());
    const data = snap.val();
    if (!data || data.status !== "racing") return;

    const sorted = Object.entries(data.players || {})
      .filter(([k, p]) => p && p.online && !p.eliminated)
      .sort((a, b) => ((b[1].pos || 0) - (a[1].pos || 0)));

    const results = sorted.map(([id, p]) => ({ id, nick: p.nick, emoji: p.emoji }));

    await update(roomRef(), { status: "finished", results });
    console.log("[host] Гонка завершена");
  } catch (e) { console.error("[host] Ошибка завершения:", e); }
}

// === ПОДПИСКА ===
window.addEventListener("load", async () => {
  if (controlSection) controlSection.hidden = false;
  if (roomBadge) roomBadge.textContent = "Комната: game";

  try { await createRoom(); console.log("[host] Комната создана"); }
  catch (e) { console.error("[host] Не удалось создать комнату:", e); }

  startBotTick();

  try {
    unsub = onValue(roomRef(), (snap) => {
      const data = snap.val() || { status: "lobby", stage: "round1", countdown: 0, players: {}, timeLeft: RACE_DURATION };
      currentStatus = data.status;

      const players = data.players || {};
      Object.entries(players).forEach(([id, p]) => {
        if (p && p.isBot && !botIds.has(id)) {
          botIds.add(id);
          if (!botSpeeds.has(id)) botSpeeds.set(id, 0.005 + Math.random() * 0.015);
          const m = /#(\d+)$/.exec(p.nick || "");
          if (m) { const n = parseInt(m[1], 10); if (n > botCounter) botCounter = n; }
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
  } catch (e) { console.error("[host] Не удалось подписаться:", e); }
});

window.addEventListener("beforeunload", () => {
  if (unsub) { try { unsub(); } catch (_) {} }
  clearGameIntervals();
  stopBotTick();
});
