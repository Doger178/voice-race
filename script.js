import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, onValue, off, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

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
const qrContainer = el("qrContainer"); // Контейнер для QR-кода
const pjLobbyList = el("pjLobbyList");
const raceTrack = el("raceTrack");
const podium = el("podium");

// === ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ ИГРЫ ===
let gameInterval = null;
let updateInterval = null;
let finishTimeout = null;
let isGameRunning = false;

// === КНОПКИ УПРАВЛЕНИЯ ===
btnProjector.onclick = () => {
  document.getElementById("projectorView").style.display = "flex";
  showLobby();
};
document.getElementById("btnBackToPanel").onclick = () => {
  document.getElementById("projectorView").style.display = "none";
};
btnStart.onclick = async () => { await startRace(); };
btnReset.onclick = async () => { 
  clearInterval(gameInterval); 
  clearInterval(updateInterval); 
  if (finishTimeout) clearTimeout(finishTimeout); 
  await resetRoom(); 
};
btnNewRound.onclick = async () => { 
  clearInterval(gameInterval); 
  clearInterval(updateInterval); 
  if (finishTimeout) clearTimeout(finishTimeout); 
  await resetRoom(); 
};

// === СОЗДАНИЕ КОМНАТЫ ===
async function createRoom() {
  await set(roomRef(), { status: "lobby", timeLeft: 60, players: {}, results: [] });
}

// === СТАРТ ГОНКИ (ИСПРАВЛЕНО) ===
async function startRace() {
  try {
    await runTransaction(roomRef(), (data) => {
      // Если комнаты еще нет в базе, создаем её структуру
      if (!data) {
        return { status: "racing", timeLeft: 60, players: {}, results: [] };
      }
      
      // Меняем статус на racing и обнуляем позиции всех игроков
      data.status = "racing"; 
      data.timeLeft = 60; 
      data.results = [];
      Object.keys(data.players || {}).forEach(k => {
        if(data.players[k]) data.players[k].pos = 0;
      });
      return data;
    });
    
    // Сразу запускаем логику гонки после успешной транзакции
    startGameLogic();
    console.log("Гонка запущена!");
  } catch (error) {
    console.error("Ошибка запуска гонки:", error);
    alert("Не удалось запустить гонку. Проверьте подключение.");
  }
}

// === СБРОС ИГРЫ ===
async function resetRoom() {
  await runTransaction(roomRef(), (r) => {
    if (!r) return r;
    r.status = "lobby"; 
    r.timeLeft = 60; 
    r.results = [];
    Object.keys(r.players || {}).forEach(k => {
      if(r.players[k]) { r.players[k].pos = 0; r.players[k].online = true; }
    });
    return r;
  });
}

// === ОТОБРРАЖЕНИЕ ИГРОКОВ НА ГЛАВНОЙ ПАНЕЛИ ===
function renderPanel(room) {
  const players = room.players || {};
  countEl.textContent = Object.values(players).filter(p => p.online).length;
  playerList.innerHTML = "";
  Object.entries(players).forEach(([id, p]) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${p.nick}</span><span class="${p.online ? 'online' : 'offline'}">${p.online ? "🟢" : "⚪"}</span>`;
    playerList.appendChild(li);
  });
  roundStatus.textContent = { lobby: "ЛОББИ", racing: "ГОНКА", finished: "ФИНИШ" }[room.status] || "ЛОББИ";
  timerEl.textContent = Math.max(0, Math.round(room.timeLeft || 60));
  
  // Проверка готовности игроков для разблокировки кнопки Старт
  const hasReadyPlayers = Object.values(players || {}).some(p => p.emoji && p.online !== false);
  btnStart.disabled = room.status !== "lobby" || !hasReadyPlayers;
}

// === ПОКАЗ ЛОББИ НА ПРОЕКТОРЕ (С QR-КОДОМ) ===
function showLobby() {
  pjLobby.hidden = false;
  pjRace.hidden = true;
  pjResults.hidden = true;

  // Очищаем контейнер
  qrContainer.innerHTML = "";
  
  // Создаем картинку QR-кода
  const img = document.createElement("img");
  img.src = "qr.png"; // ВАЖНО: файл qr.png должен лежать в той же папке!
  img.alt = "QR-код для входа";
  img.style.maxWidth = "100%";
  img.style.maxHeight = "100%";
  img.style.borderRadius = "8px";
  
  qrContainer.appendChild(img);
}

// === ПОКАЗ РЕЗУЛЬТАТОВ ===
function showResults(results) {
  pjLobby.hidden = true;
  pjRace.hidden = true;
  pjResults.hidden = false;
  
  podium.innerHTML = "";
  results.slice(0, 3).forEach((res, index) => {
    const div = document.createElement("div");
    div.className = `place place-${index+1}`;
    div.innerHTML = `<span>${index+1}. ${res.nick} ${res.emoji}</span>`;
    podium.appendChild(div);
  });
}

// === ЛОГИКА ГОНКИ ===
function startGameLogic() {
  isGameRunning = true;
  let elapsed = 0;
  
  // Таймер гонки (60 секунд)
  gameInterval = setInterval(() => {
    elapsed++;
    runTransaction(roomRef(), (r) => {
      if (!r) return r;
      r.timeLeft = Math.max(0, 60 - elapsed);
      return r;
    });
    
    // Проверка окончания времени
    if (elapsed >= 60) {
      endGameByTime();
    }
  }, 1000);
  
  // === ГЛАВНОЕ ИСПРАВЛЕНИЕ ===
  // Обновление позиций игроков раз в секунду И ПЕРЕРИСОВКА ТРЕКОВ
  updateInterval = setInterval(() => {
    onValue(roomRef(), (snap) => {
      const data = snap.val();
      if (data && data.status === "racing") {
        renderRace(data.players); // <-- ЭТОЙ СТРОКИ НЕ БЫЛО!
      }
    });
  }, 1000);
}

// === ПЕРЕРИСОВКА ГОНКИ НА ПРОЕКТОРЕ ===
function renderRace(players) {
  // Очищаем трек перед перерисовкой
  raceTrack.innerHTML = '<div id="finishLine"></div>';
  
  // Сортируем игроков: сначала те, кто ближе к финишу
  const sortedPlayers = Object.values(players || {})
    .filter(p => p.online && p.emoji)
    .sort((a, b) => (b.pos || 0) - (a.pos || 0)); 

  const trackHeight = raceTrack.clientHeight;
  const laneHeight = 45; // Высота одной полосы
  
  sortedPlayers.forEach((player, index) => {
    const lane = document.createElement("div");
    lane.className = "lane";
    
    // ФИКСИРОВАННАЯ позиция сверху вниз (индекс * высота полосы)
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
    const progressX = Math.min(player.pos || 0, 1) * 1500; // Максимальная ширина трека ~1500px
    train.style.left = `${progressX}px`;
  });
}

// === ЗАВЕРШЕНИЕ ИГРЫ ===
async function endGameByTime() {
  clearInterval(gameInterval);
  clearInterval(updateInterval);
  
  await runTransaction(roomRef(), (r) => {
    if (!r) return r;
    r.status = "finished";
    // Сортируем результаты для пьедестала
    const sorted = Object.values(r.players || {}).filter(p => p.online).sort((a,b)=>(b.pos||0)-(a.pos||0)).slice(0,3);
    r.results = sorted.map(p => ({ nick: p.nick, emoji: p.emoji }));
    return r;
  });
  
  // Показываем результаты на проекторе
  onValue(roomRef(), (snap) => {
    const data = snap.val();
    if (data && data.status === "finished") {
      showResults(data.results);
    }
  }, { once: true });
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
      if (!isGameRunning) {
        startGameLogic();
      }
      renderRace(data.players);
    } else if (data.status === "finished") {
      clearInterval(gameInterval);
      clearInterval(updateInterval);
      showResults(data.results);
    }
  });
});

// === ЧИСТКА ПРИ ЗАКРЫТИИ ===
window.addEventListener("beforeunload", () => {
  if (unsub) off(unsub);
  clearInterval(gameInterval);
  clearInterval(updateInterval);
});
