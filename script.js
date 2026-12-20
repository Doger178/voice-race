<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Голосовая гонка · Игрок</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:Arial,sans-serif;background:#1a1a2e;color:#eee;text-align:center;padding:20px}
    input{width:80%; padding:15px; margin-bottom:15px; border:none; border-radius:10px; font-size:1.2rem;}
    button{padding:.7rem 1.5rem; border:none; border-radius:8px; cursor:pointer; font-weight:bold; font-size:1.1rem;}
    .primary{background:#e94560; color:white;}
    .grid{display:grid; grid-template-columns:repeat(8, 1fr); gap:10px; max-width:600px; margin:20px auto;}
    .emoji-btn{font-size:3rem; padding:20px; border:none; border-radius:15px; cursor:pointer; transition:transform .2s; background:rgba(255,255,255,0.1);}
    .emoji-btn.selected{border:4px solid #e94560; transform:scale(1.1);}
    #micLevel{height:10px; background:rgba(0,255,0,0.3); margin-top:20px; border-radius:5px; width:0%;}
    #status{margin-top:20px; font-size:1.2rem; min-height:30px;}

    /* Сообщение о старте гонки */
    #raceMsg{
      font-size:2.5rem; color:#e94560; font-weight:bold;
      margin:30px 0 10px; animation:pulse 1s infinite;
    }
    #raceSubMsg{
      font-size:1.8rem; color:#ffd60a; font-weight:bold;
      margin-bottom:20px;
    }
    @keyframes pulse {
      0%, 100% { transform: scale(1); }
      50%      { transform: scale(1.08); }
    }

    /* Экран финиша */
    #finishMsg h2{font-size:2.2rem; margin-bottom:10px;}
    #finishPlace{font-size:3.5rem; color:#ffd60a; font-weight:bold; margin-top:20px;}
    #finishEmoji{font-size:4rem; margin-top:15px;}
  </style>
</head>
<body>

<h1>Голосовая гонка</h1>

<!-- ЭКРАН ВХОДА -->
<div id="joinScreen">
  <input type="text" id="nickInput" placeholder="Ваш ник">
  <button class="primary" id="btnJoin">Войти</button>
  <p id="errorMsg" style="color:red"></p>
</div>

<!-- ЭКРАН ВЫБОРА ЭМОДЗИ -->
<div id="emojiScreen" hidden>
  <h2>Выбери свой смайлик:</h2>
  <div id="emojiGrid" class="grid"></div>
  <button class="primary" id="btnReady">Готово!</button>
</div>

<!-- ЭКРАН ИГРЫ -->
<div id="gameScreen" hidden>
  <h2 id="gameTitle">Ожидание старта...</h2>

  <!-- Сообщение о начале гонки -->
  <div id="raceMsg" hidden>🚀 ГОНКА НАЧАЛАСЬ!</div>
  <div id="raceSubMsg" hidden>ОРИТЕ НА ТЕЛЕФОН!</div>

  <div id="micLevel"></div>

  <!-- Экран финиша -->
  <div id="finishMsg" hidden>
    <h2>🏁 ИГРА ОКОНЧЕНА</h2>
    <p id="finishPlace"></p>
    <p id="finishEmoji"></p>
  </div>

  <p id="status"></p>
</div>

<script type="module">
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, onValue } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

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

const EMOJIS = ["😀","😎","🤖","🦁","🐸","🐻","🐼","🦄","🐯","🐷","🐮","🐔","🐶","🐱","🐰","🦊","🐵","🐺","🐗","🐴","🦓","🦒","🐘","🦍","🐭","🐹","🦔","🦇","🐻‍❄️","🐨","🦥","🦦","🦨","🦘","🦡","🐁","🐀","🐿️","🐾","🦃","🕊️","🐦","🐧","🦅","🦆","🦉","🦢","🦜","🐊","🐢","🦎","🐍","🐲","🐉","🦕","🦖","🐋","🐬","🦈","🐟","🐠","🐡","🐙","🦑","🦐","🦞","🦀","🐚","🐌","🦋","🐛","🐜","🐝","🪲","🐞","🕷️","🕸️","🦂"];

let playerId = null;
let myEmoji = "";
let myNick = "";
let updateInterval = null;
let micStream = null;
let audioCtx = null;
let currentStatus = "lobby";
let statusUnsub = null;

const roomRef = ref(db, "rooms/game");

// === ЭТАП 1: ВХОД ===
document.getElementById("btnJoin").onclick = async () => {
  const nick = document.getElementById("nickInput").value.trim();
  if (!nick) {
    document.getElementById("errorMsg").textContent = "Введите ник";
    return;
  }
  document.getElementById("errorMsg").textContent = "";

  playerId = Math.random().toString(36).substr(2, 8);
  myNick = nick;

  await set(ref(db, "rooms/game/players/" + playerId), {
    nick: nick,
    emoji: "",
    pos: 0,
    online: true
  });

  document.getElementById("joinScreen").hidden = true;
  document.getElementById("emojiScreen").hidden = false;
  generateEmojiGrid();
};

function generateEmojiGrid() {
  const grid = document.getElementById("emojiGrid");
  grid.innerHTML = "";
  EMOJIS.forEach(emoji => {
    const btn = document.createElement("button");
    btn.className = "emoji-btn";
    btn.textContent = emoji;
    btn.onclick = (e) => selectEmoji(emoji, e.currentTarget);
    grid.appendChild(btn);
  });
}

function selectEmoji(emoji, btnEl) {
  document.querySelectorAll(".emoji-btn").forEach(b => b.classList.remove("selected"));
  btnEl.classList.add("selected");
  myEmoji = emoji;
  set(ref(db, "rooms/game/players/" + playerId + "/emoji"), emoji);
}

document.getElementById("btnReady").onclick = () => {
  if (!myEmoji) { alert("Выбери смайлик!"); return; }
  document.getElementById("emojiScreen").hidden = true;
  document.getElementById("gameScreen").hidden = false;
  startMic();
  listenRoomStatus();
};

// === ПОДПИСКА НА СТАТУС КОМНАТЫ ===
function listenRoomStatus() {
  if (statusUnsub) statusUnsub();

  statusUnsub = onValue(roomRef, (snap) => {
    const data = snap.val();
    if (!data) return;

    const newStatus = data.status;
    if (newStatus === currentStatus) return;

    if (newStatus === "racing") {
      // 🚀 Гонка началась
      document.getElementById("raceMsg").hidden = false;
      document.getElementById("raceSubMsg").hidden = false;
      document.getElementById("finishMsg").hidden = true;
      document.getElementById("gameTitle").textContent = "ГОНКА!";
    } else if (newStatus === "finished") {
      // 🏁 Игра окончена — считаем место игрока
      const players = data.players || {};
      const sorted = Object.entries(players)
        .filter(([k, p]) => p && p.emoji && p.online)
        .sort((a, b) => ((b[1].pos || 0) - (a[1].pos || 0)));

      const myIndex = sorted.findIndex(([k]) => k === playerId);
      const place = myIndex >= 0 ? myIndex + 1 : "-";

      document.getElementById("finishMsg").hidden = false;
      document.getElementById("finishPlace").textContent = `Ваше место: ${place}`;
      document.getElementById("finishEmoji").textContent = myEmoji;
      document.getElementById("raceMsg").hidden = true;
      document.getElementById("raceSubMsg").hidden = true;
      document.getElementById("gameTitle").textContent = "ФИНИШ";
    } else if (newStatus === "lobby") {
      // Сброс / новый раунд
      document.getElementById("raceMsg").hidden = true;
      document.getElementById("raceSubMsg").hidden = true;
      document.getElementById("finishMsg").hidden = true;
      document.getElementById("gameTitle").textContent = "Ожидание старта...";
    }

    currentStatus = newStatus;
  });
}

// === ЭТАП 2: МИКРОФОН ===
async function startMic() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioCtx = new AudioContext();
    const analyser = audioCtx.createAnalyser();
    const source = audioCtx.createMediaStreamSource(micStream);
    source.connect(analyser);

    analyser.fftSize = 256;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    let tick = 0;
    updateInterval = setInterval(() => {
      analyser.getByteTimeDomainData(dataArray);

      let sum = 0;
      for (let i = 0; i < bufferLength; i++) sum += Math.abs(dataArray[i] - 128);
      const level = (sum / bufferLength) / 128;

      document.getElementById("micLevel").style.width = (level * 100) + "%";

      tick++;
      if (tick >= 10) {
        tick = 0;

        // ✅ Обновляем позицию ТОЛЬКО во время гонки
        if (currentStatus !== "racing") return;

        onValue(ref(db, "rooms/game/players/" + playerId), (snap) => {
          const p = snap.val();

          // Нас удалили (ведущий нажал «Сброс»)
          if (!p) {
            stopMic();
            document.getElementById("gameScreen").hidden = true;
            document.getElementById("joinScreen").hidden = false;
            document.getElementById("errorMsg").textContent = "Игра сброшена ведущим. Войдите заново.";
            playerId = null;
            myEmoji = "";
            myNick = "";
            currentStatus = "lobby";
            return;
          }

          const currentPos = p.pos || 0;
          const newPos = Math.min(currentPos + level * 0.02, 1);

          set(ref(db, "rooms/game/players/" + playerId), {
            nick: p.nick,
            emoji: myEmoji,
            pos: newPos,
            online: true
          });
        }, { onlyOnce: true });
      }
    }, 100);

  } catch (e) {
    console.error(e);
    document.getElementById("status").textContent = "Ошибка доступа к микрофону";
  }
}

function stopMic() {
  if (updateInterval) { clearInterval(updateInterval); updateInterval = null; }
  if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
  if (audioCtx) { audioCtx.close(); audioCtx = null; }
  const lvl = document.getElementById("micLevel");
  if (lvl) lvl.style.width = "0%";
}
</script>
</body>
</html>
