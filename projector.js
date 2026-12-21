<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <title>Голосовая гонка · Проектор</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600&family=Russo+One&display=swap" rel="stylesheet">
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    [hidden]{display:none !important}

    html, body {
      height: 100%;
      background: #0d1b2a;
      font-family: 'Montserrat', Arial, sans-serif;
      color: #eee;
      overflow: hidden;
    }

    /* Russo One — заголовки, отсчёт, таймер, подиум, заголовок лидерборда */
    #pjLobby h1,
    #pjResults h1,
    #countdownLabel,
    #countdownNumber,
    #pjRaceTimer,
    .place,
    #raceLeaderboard::before {
      font-family: 'Russo One', Arial, sans-serif;
    }

    #projectorRoot {
      width: 100vw;
      height: 100vh;
      background: linear-gradient(135deg, #0d1b2a 0%, #1b263b 100%);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 60px 60px 30px 60px;
      position: relative;
    }

    /* === ЛОББИ === */
    #pjLobby { width: 100%; max-width: 1600px; text-align: center; }
    #pjLobby h1 { font-size: 4rem; margin-bottom: 40px; letter-spacing: 4px; }
    #qrContainer {
      width: 340px; height: 340px;
      margin: 0 auto 30px;
      display: flex; align-items: center; justify-content: center;
      background: #fff; border-radius: 16px; overflow: hidden;
    }
    #qrContainer img { max-width: 100%; max-height: 100%; border-radius: 10px; }
    #pjLobby .hint { font-size: 1.6rem; color: #aaa; margin-bottom: 30px; }
    #pjLobbyList {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 12px; max-width: 1200px; margin: 0 auto;
      max-height: 40vh; overflow-y: auto;
      list-style: none; padding: 16px;
      background: rgba(0,0,0,.35); border-radius: 14px;
    }
    #pjLobbyList li {
      padding: 10px 16px; background: rgba(255,255,255,.08);
      border-radius: 8px; display: flex; align-items: center;
      gap: 10px; font-size: 1.3rem;
    }
    .lobby-emoji { font-size: 1.8rem; }
    .lobby-nick { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .lobby-empty {
      grid-column: 1/-1; text-align: center; opacity: .5;
      padding: 30px; font-size: 1.3rem;
    }

    /* === ОТСЧЁТ === */
    #pjCountdown {
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      height: 85vh;
    }
    #countdownLabel {
      font-size: 3.5rem; color: #ffd60a; font-weight: bold;
      letter-spacing: 6px; margin-bottom: 40px;
    }
    #countdownNumber {
      font-size: clamp(16rem, 42vw, 40rem);
      font-weight: bold; color: #e94560; line-height: 1;
      text-shadow: 0 0 60px rgba(233,69,96,.6);
      animation: countdownPop 1s infinite;
    }
    @keyframes countdownPop {
      0%   { transform: scale(0.75); opacity: .6; }
      30%  { transform: scale(1.15); opacity: 1; }
      100% { transform: scale(1);    opacity: .9; }
    }

    /* === ГОНКА === */
    #pjRace {
      width: 100%; height: 100%;
      display: flex; flex-direction: column;
      position: relative;
      --lb-width: 340px;
      --lb-gap: 20px;
    }
    #pjRaceTimer {
      position: absolute;
      top: 0;
      left: calc(50% + (var(--lb-width) + var(--lb-gap)) / 2);
      transform: translateX(-50%);
      font-size: 1.5rem; font-weight: bold;
      color: #ffd60a;
      background: rgba(0,0,0,.7);
      padding: 5px 18px; border-radius: 24px;
      letter-spacing: 3px;
      z-index: 5; pointer-events: none;
      transition: all .2s;
    }
    #pjRaceTimer.final-spurt {
      color: #e94560;
      background: rgba(233,69,96,.2);
      border: 3px solid #e94560;
      font-size: 1.9rem;
      padding: 6px 22px;
      box-shadow: 0 0 30px rgba(233,69,96,.7);
      animation: pulseTimer 0.5s infinite;
    }
    @keyframes pulseTimer {
      0%, 100% { transform: translateX(-50%) scale(1); }
      50%      { transform: translateX(-50%) scale(1.15); }
    }

    #raceLayout {
      display: flex;
      gap: var(--lb-gap, 20px);
      flex: 1;
      min-height: 0;
      margin-top: 75px;
    }

    /* === ЛИДЕРБОРД === */
    #raceLeaderboard {
      flex-shrink: 0;
      width: var(--lb-width, 340px);
      background: linear-gradient(180deg, #16213e 0%, #0f1729 100%);
      border-radius: 16px;
      padding: 16px;
      border: 2px solid rgba(255,255,255,.12);
      box-shadow: 0 6px 20px rgba(0,0,0,.5);
      text-align: left;
      display: flex; flex-direction: column;
      gap: 8px; overflow-y: auto;
    }
    #raceLeaderboard::before {
      content: "🏆 ЛИДЕРБОРД";
      display: block;
      font-size: 1.2rem; font-weight: bold;
      letter-spacing: 2px; color: #ffd60a;
      text-align: center;
      padding-bottom: 10px;
      border-bottom: 2px solid rgba(255,255,255,.1);
      margin-bottom: 4px;
    }
    #raceLeaderboard .lb-row {
      display: flex; align-items: center;
      gap: 8px; padding: 8px 12px;
      background: rgba(255,255,255,.05);
      border-radius: 8px;
      font-family: 'Montserrat', Arial, sans-serif;
      font-size: 1.15rem; line-height: 1.2;
    }
    #raceLeaderboard .lb-row:first-child {
      background: linear-gradient(90deg, rgba(255,214,10,.25), rgba(255,214,10,.05));
      box-shadow: inset 0 0 0 2px rgba(255,214,10,.5);
    }
    #raceLeaderboard .lb-place {
      font-family: 'Montserrat', Arial, sans-serif;
      font-weight: 600;
      font-size: 1.15rem; min-width: 26px;
      color: #888; text-align: center;
    }
    #raceLeaderboard .lb-row:first-child .lb-place { color: #ffd60a; }
    #raceLeaderboard .lb-row:nth-child(2) .lb-place { color: #c0c0c0; }
    #raceLeaderboard .lb-row:nth-child(3) .lb-place { color: #cd7f32; }
    #raceLeaderboard .lb-emoji { font-size: 1.4rem; line-height: 1; }
    #raceLeaderboard .lb-nick {
      flex: 1; color: #eee;
      font-family: 'Montserrat', Arial, sans-serif;
      font-size: 1.15rem;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #raceLeaderboard .lb-pct {
      color: #4cc9f0;
      font-family: 'Montserrat', Arial, sans-serif;
      font-weight: 600; font-size: 1.15rem;
      min-width: 54px; text-align: right;
    }

    /* === ТРЕК (АСФАЛЬТ) === */
    #raceTrack {
      position: relative;
      flex: 1;
      border: 3px solid #4a4a4a;
      border-radius: 14px;
      background-color: #1a1a1a;
      background-image:
        radial-gradient(circle, rgba(255,255,255,.05) 1px, transparent 1px),
        radial-gradient(circle, rgba(255,255,255,.03) 1px, transparent 1px),
        radial-gradient(circle, rgba(0,0,0,.35) 1px, transparent 1px),
        repeating-linear-gradient(0deg,
          rgba(255,255,255,.012) 0px, rgba(255,255,255,.012) 1px,
          transparent 1px, transparent 2px),
        linear-gradient(180deg, #242424 0%, #1a1a1a 50%, #242424 100%);
      background-size: 37px 37px, 53px 53px, 41px 41px, auto, auto;
      background-position: 0 0, 15px 20px, 25px 10px, 0 0, 0 0;
      box-shadow: inset 0 0 160px rgba(0,0,0,.8), inset 0 0 40px rgba(0,0,0,.5);
    }

    /* === СТАРТ / ФИНИШ ЛИНИИ === */
    #startLine {
      position: absolute;
      left: var(--start-x, 240px);
      top: 0; bottom: 0;
      width: 4px;
      background: #fff;
      box-shadow: 0 0 16px rgba(255,255,255,.8);
      z-index: 2; pointer-events: none;
    }
    #finishLine {
      position: absolute;
      right: 0; top: 0; bottom: 0;
      width: 14px;
      background: repeating-linear-gradient(90deg,
        #ffd60a 0px, #ffd60a 7px, #111 7px, #111 14px);
      box-shadow: 0 0 22px rgba(255,214,10,.8);
      z-index: 2; pointer-events: none;
    }

    /* === ПОДПИСИ СТАРТ / ФИНИШ === */
    #startLine::before,
    #finishLine::before {
      content: "";
      position: absolute;
      top: -30px;
      font-family: 'Montserrat', Arial, sans-serif;
      font-size: 1rem; font-weight: 600;
      letter-spacing: 2px;
      padding: 4px 12px; border-radius: 8px;
      background: rgba(0,0,0,.8);
      border: 2px solid rgba(255,255,255,.25);
      white-space: nowrap;
      pointer-events: none; z-index: 6;
    }
    #startLine::before {
      content: "СТАРТ";
      left: 50%; transform: translateX(-50%);
      color: #ffffff;
      border-color: rgba(255,255,255,.5);
    }
    #finishLine::before {
      content: "ФИНИШ";
      right: 100%; margin-right: 10px;
      color: #ffd60a; border-color: rgba(255,214,10,.5);
    }

    /* === МЕТКИ ПРОГРЕССА === */
    .track-marker {
      position: absolute; top: 0; bottom: 0; width: 1px;
      background: rgba(255,255,255,.18);
      z-index: 1; pointer-events: none;
    }
    .track-marker::before {
      content: attr(data-label);
      position: absolute; top: 6px; left: 6px;
      font-size: 0.9rem; color: rgba(255,255,255,.45);
      font-weight: 600; white-space: nowrap;
    }
    .track-marker[data-pct="0.25"] {
      left: calc(var(--start-x, 240px) + (100% - var(--start-x, 240px) - var(--finish-offset, 60px)) * 0.25);
    }
    .track-marker[data-pct="0.5"] {
      left: calc(var(--start-x, 240px) + (100% - var(--start-x, 240px) - var(--finish-offset, 60px)) * 0.5);
    }
    .track-marker[data-pct="0.75"] {
      left: calc(var(--start-x, 240px) + (100% - var(--start-x, 240px) - var(--finish-offset, 60px)) * 0.75);
    }

    /* === ЛЕЙН === */
    .lane {
      position: absolute;
      left: 0; right: 0;
      height: 48px;
      display: flex; align-items: center;
      border-bottom: 2px dashed rgba(255,255,255,.14);
      transition: top .5s ease-out;
    }

    /* === ЦВЕТНОЙ СЛЕД === */
    .player-trail {
      position: absolute;
      top: 50%; transform: translateY(-50%);
      left: var(--start-x, 240px);
      width: 0; height: 30px; border-radius: 15px;
      opacity: .5; z-index: 1; pointer-events: none;
      transition: width .5s ease-out; will-change: width;
    }

    /* === ГОНЩИК === */
    .player-train {
      position: absolute;
      left: 0; top: 50%;
      width: 0; height: 0;
      z-index: 3;
      transition: left .5s ease-out; will-change: left;
    }
    .player-emoji {
      position: absolute;
      left: 0; top: 0;
      transform: translateY(-50%);
      font-size: 2.2rem;
      width: 44px; height: 44px;
      display: flex; align-items: center; justify-content: center;
      animation: bobbing 1.2s ease-in-out infinite;
    }
    @keyframes bobbing {
      0%, 100% { transform: translateY(-50%); }
      50%      { transform: translateY(calc(-50% - 4px)); }
    }

    /* === КОРОНА ЛИДЕРУ === */
    .lane.is-leader .player-emoji::before {
      content: "👑";
      position: absolute;
      top: -28px; left: 50%;
      transform: translateX(-50%);
      font-size: 1.5rem;
      pointer-events: none; z-index: 5;
    }

    /* === ПЛАШКА НИКА === */
    .player-name {
      position: absolute;
      right: 0; top: 0;
      transform: translateY(-50%);
      margin-right: 10px;
      background: #1a1a2e;
      color: white;
      padding: 5px 12px;
      border-radius: 16px;
      font-weight: 600;
      font-size: 1.2rem;
      min-width: 100px;
      text-align: center;
      white-space: nowrap;
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      border: 3px solid rgba(255,255,255,.25);
      box-shadow: 0 3px 10px rgba(0,0,0,.6);
      font-family: 'Montserrat', Arial, sans-serif;
    }

    #raceHint {
      position: absolute;
      bottom: 14px; right: 20px;
      background: rgba(0,0,0,.7);
      color: #ffd60a;
      padding: 6px 16px; border-radius: 10px;
      font-size: 1rem; font-weight: 600;
      z-index: 4;
    }

    /* === РЕЗУЛЬТАТЫ === */
    #pjResults { width: 100%; max-width: 1800px; text-align: center; }
    #pjResults h1 { font-size: 4.5rem; margin-bottom: 30px; }
    #podium {
      display: flex; justify-content: center;
      gap: 60px; margin-top: 30px;
    }
    .place { text-align: center; }
    .place-1 { font-size: 4rem; color: #ffd60a; }
    .place-2 { font-size: 3rem; color: #c0c0c0; }
    .place-3 { font-size: 2.5rem; color: #cd7f32; }
    .place span { display: block; font-size: .8em; opacity: .8; }

    #resultsList {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px 24px;
      margin: 30px auto 14px;
      max-width: 1500px;
      padding: 0; list-style: none; text-align: left;
    }
    #resultsList li {
      padding: 10px 16px;
      background: rgba(255,255,255,.05);
      border-radius: 8px;
      font-size: 1.35rem;
      display: flex; align-items: center; gap: 10px;
    }
    .results-place { color: #ffd60a; font-weight: 600; min-width: 44px; }
    .results-nick { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .results-emoji { font-size: 1.8rem; }
    #resultsPaginator {
      text-align: center; color: #aaa;
      margin-top: 10px; font-size: 1.2rem;
    }

    /* === ПОДСКАЗКА FULLSCREEN === */
    #fullscreenHint {
      position: fixed;
      bottom: 12px; left: 50%;
      transform: translateX(-50%);
      background: rgba(0,0,0,.8);
      color: #ffd60a;
      padding: 8px 20px; border-radius: 20px;
      font-size: 1rem;
      z-index: 100; cursor: pointer;
      border: 1px solid rgba(255,214,10,.4);
      transition: opacity .3s;
      font-family: 'Montserrat', Arial, sans-serif;
    }
    #fullscreenHint.hidden-hint { opacity: 0; pointer-events: none; }
  </style>
</head>
<body>
  <div id="projectorRoot">
    <div id="pjLobby">
      <h1>ГОЛОСОВАЯ ГОНКА</h1>
      <div id="qrContainer"></div>
      <p class="hint">Отсканируйте камерой телефона</p>
      <ul id="pjLobbyList"><li class="lobby-empty">Подключение…</li></ul>
    </div>

    <div id="pjCountdown" hidden>
      <div id="countdownLabel">ПРИГОТОВЬТЕСЬ</div>
      <div id="countdownNumber">5</div>
    </div>

    <div id="pjRace" hidden>
      <div id="pjRaceTimer">60</div>
      <div id="raceLayout">
        <aside id="raceLeaderboard" hidden></aside>
        <div id="raceTrack">
          <div id="startLine"></div>
          <div id="finishLine"></div>
          <div class="track-marker" data-pct="0.25" data-label="25%"></div>
          <div class="track-marker" data-pct="0.5" data-label="50%"></div>
          <div class="track-marker" data-pct="0.75" data-label="75%"></div>
          <div id="raceHint" hidden></div>
        </div>
      </div>
    </div>

    <div id="pjResults" hidden>
      <h1>🏁 РЕЗУЛЬТАТЫ 🏁</h1>
      <div id="podium">
        <div class="place place-1"><span>1 место</span></div>
        <div class="place place-2"><span>2 место</span></div>
        <div class="place place-3"><span>3 место</span></div>
      </div>
      <ul id="resultsList"></ul>
      <div id="resultsPaginator"></div>
    </div>
  </div>

  <div id="fullscreenHint">🖥 Нажмите в любом месте для полноэкранного режима</div>

  <script type="module" src="projector.js"></script>
</body>
</html>
