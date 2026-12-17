$(function () {
  // ------------------------------------------------------------
  // 1. Get the canvas and its drawing context.
  // ------------------------------------------------------------
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;

  // Road and player settings.
  const road = { center: W / 2, topWidth: 150, bottomWidth: 560 };
  const player = { lane: 1, x: W / 2, y: H - 112, width: 58, height: 100, color: "#31e5ff" };
  const lanePositions = [W / 2 - 145, W / 2, W / 2 + 145];

  let running = false, paused = false, gameOver = false, muted = false;
  let speed = 0, distance = 0, score = 0, roadOffset = 0;
  let opponents = [], particles = [], lastTime = 0, spawnTimer = 0;
  let audioContext = null, engineOscillator = null, engineGain = null;
  let musicOscillator = null, musicGain = null;

  // ------------------------------------------------------------
  // 2. Sound effects are generated with Web Audio (no audio files).
  // ------------------------------------------------------------
  function startAudio() {
    if (muted) return;
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === "suspended") audioContext.resume();
      if (!engineOscillator) {
        engineOscillator = audioContext.createOscillator();
        engineGain = audioContext.createGain();
        engineOscillator.type = "sawtooth";
        engineOscillator.frequency.value = 55;
        engineGain.gain.value = 0.018;
        engineOscillator.connect(engineGain);
        engineGain.connect(audioContext.destination);
        engineOscillator.start();
      }
      // A quiet synthesized music-like background tone (no external audio file).
      if (!musicOscillator) {
        musicOscillator = audioContext.createOscillator();
        musicGain = audioContext.createGain();
        musicOscillator.type = "sine";
        musicOscillator.frequency.value = 110;
        musicGain.gain.value = 0.012;
        musicOscillator.connect(musicGain);
        musicGain.connect(audioContext.destination);
        musicOscillator.start();
      }
    } catch (e) { console.log("Audio is not available in this browser."); }
  }

  function beep(frequency, duration, volume) {
    if (muted) return;
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === "suspended") audioContext.resume();
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(volume, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
      osc.connect(gain); gain.connect(audioContext.destination);
      osc.start(); osc.stop(audioContext.currentTime + duration);
    } catch (e) { /* Sound is optional. */ }
  }

  // ------------------------------------------------------------
  // 3. Drawing helpers: scenery, perspective road, and cars.
  // ------------------------------------------------------------
  function polygon(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    points.slice(1).forEach(p => ctx.lineTo(p[0], p[1]));
    ctx.closePath(); ctx.fill();
  }

  function drawTree(x, y, scale) {
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.fillStyle = "#553b2e"; ctx.fillRect(-5, 4, 10, 30);
    polygon([[0,-55],[-27,8],[27,8]], "#0d684d");
    polygon([[0,-35],[-23,20],[23,20]], "#13835b");
    ctx.restore();
  }

  function roadEdges(y) {
    const t = y / H;
    const half = road.topWidth / 2 + (road.bottomWidth / 2 - road.topWidth / 2) * t;
    return [road.center - half, road.center + half];
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#6ac5d5"); sky.addColorStop(0.48, "#d6c58b"); sky.addColorStop(1, "#387b4b");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // Distant hills.
    polygon([[0,280],[110,190],[220,275],[350,175],[490,280],[650,190],[790,275],[900,200],[900,390],[0,390]], "#668d68");
    // Grass and roadside stripes.
    ctx.fillStyle = "#287447"; ctx.fillRect(0, 300, W, 300);
    const step = 80;
    for (let y = -step; y < H + step; y += step) {
      const yy = (y + roadOffset * 1.4) % (H + step);
      const scale = 0.25 + yy / H;
      drawTree(roadEdges(yy)[0] - 55 * scale, yy, scale);
      drawTree(roadEdges(yy)[1] + 55 * scale, yy, scale);
    }
  }

  function drawRoad() {
    const leftTop = road.center - road.topWidth / 2;
    const rightTop = road.center + road.topWidth / 2;
    const leftBottom = road.center - road.bottomWidth / 2;
    const rightBottom = road.center + road.bottomWidth / 2;
    polygon([[leftTop,0],[rightTop,0],[rightBottom,H],[leftBottom,H]], "#343b43");
    // Road shoulders.
    polygon([[leftTop-12,0],[leftTop,0],[leftBottom,H],[leftBottom-24,H]], "#e9e4d2");
    polygon([[rightTop,0],[rightTop+12,0],[rightBottom+24,H],[rightBottom,H]], "#e9e4d2");
    // Dashed lane dividers move toward the player to create motion.
    for (let lane = 1; lane <= 2; lane++) {
      for (let i = 0; i < 12; i++) {
        const y1 = ((i * 75 + roadOffset) % (H + 75)) - 30;
        const y2 = y1 + 34 + y1 / 18;
        const t1 = y1 / H, t2 = y2 / H;
        const x1 = leftTop + (rightTop-leftTop) * lane / 3 + (road.center-leftTop) * t1 * 0.0;
        const x2 = leftBottom + (rightBottom-leftBottom) * lane / 3;
        const x = x1 + (x2-x1) * t1;
        const width = 2 + 5 * t1;
        ctx.fillStyle = "#e6e8e4";
        ctx.fillRect(x - width/2, y1, width, Math.max(10, y2-y1));
      }
    }
  }

  function drawCar(x, y, width, height, color, isPlayer) {
    ctx.save(); ctx.translate(x, y);
    // Shadow.
    ctx.fillStyle = "#07101888"; ctx.beginPath();
    ctx.ellipse(0, height * 0.43, width * 0.65, height * 0.14, 0, 0, Math.PI*2); ctx.fill();
    // Wheels.
    ctx.fillStyle = "#10151a";
    ctx.fillRect(-width*.52, -height*.22, width*.18, height*.34);
    ctx.fillRect(width*.34, -height*.22, width*.18, height*.34);
    ctx.fillRect(-width*.52, height*.22, width*.18, height*.34);
    ctx.fillRect(width*.34, height*.22, width*.18, height*.34);
    // Body and cabin.
    polygon([[-width*.42,height*.42],[-width*.5,-height*.18],[-width*.3,-height*.45],[width*.3,-height*.45],[width*.5,-height*.18],[width*.42,height*.42]], color);
    polygon([[-width*.29,-height*.13],[-width*.21,-height*.36],[width*.21,-height*.36],[width*.29,-height*.13]], "#a8dce9");
    polygon([[-width*.3,height*.16],[-width*.28,-height*.05],[width*.28,-height*.05],[width*.3,height*.16]], "#172d3b");
    ctx.fillStyle = isPlayer ? "#fff6bf" : "#ffefc2";
    ctx.fillRect(-width*.34, height*.32, width*.17, height*.07);
    ctx.fillRect(width*.17, height*.32, width*.17, height*.07);
    if (isPlayer) {
      ctx.shadowColor = color; ctx.shadowBlur = 18;
      ctx.strokeStyle = "#bafaff"; ctx.lineWidth = 2;
      ctx.strokeRect(-width*.48, -height*.44, width*.96, height*.88);
    }
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground(); drawRoad();
    // Opponents are drawn from farthest to nearest.
    opponents.slice().sort((a,b) => a.y-b.y).forEach(car => {
      const scale = 0.55 + car.y / H * 0.45;
      drawCar(car.x, car.y, car.width * scale, car.height * scale, car.color, false);
    });
    drawCar(player.x, player.y, player.width, player.height, player.color, true);
    // Small speed streaks at high speed.
    if (speed > 130) {
      ctx.strokeStyle = "#d7faff66"; ctx.lineWidth = 2;
      for (let i=0;i<10;i++) {
        const x = (i*97 + 31) % W, y = (i*61 + roadOffset*3) % H;
        ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x,y+18); ctx.stroke();
      }
    }
  }

  // ------------------------------------------------------------
  // 4. Traffic spawning and collision detection.
  // ------------------------------------------------------------
  function spawnOpponent() {
    const lane = Math.floor(Math.random() * 3);
    // Avoid stacking cars in the same lane near the top.
    if (opponents.some(c => c.lane === lane && c.y < 140)) return;
    const colors = ["#ff477e", "#ffd447", "#9b79ff", "#f2f5f7", "#ff873d"];
    opponents.push({
      lane, x: lanePositions[lane], y: -120,
      width: 54, height: 92,
      color: colors[Math.floor(Math.random()*colors.length)],
      speed: 100 + Math.random()*65
    });
  }

  function checkCollision(car) {
    const dx = Math.abs(player.x - car.x);
    const dy = Math.abs(player.y - car.y);
    return dx < 48 && dy < 72;
  }

  function endGame() {
    running = false; gameOver = true;
    $("#finalScore").text(Math.floor(score).toString());
    $("#gameOverPanel").removeClass("hidden");
    beep(130, 0.5, 0.12);
  }

  // ------------------------------------------------------------
  // 5. Main game update loop. Delta time keeps motion smooth.
  // ------------------------------------------------------------
  function update(delta) {
    if (!running || paused) return;
    const dt = Math.min(delta / 1000, 0.04);
    // The player gradually accelerates; up/down keys adjust target speed.
    speed = Math.max(0, Math.min(240, speed));
    roadOffset = (roadOffset + (70 + speed*2.1) * dt) % 1000;
    distance += speed * dt / 3600;
    score += speed * dt * 0.45;

    // Difficulty rises gradually as distance increases.
    const difficulty = 1 + Math.min(distance / 4, 2.2);
    spawnTimer += delta;
    const spawnEvery = Math.max(520, 1450 - distance * 55);
    if (spawnTimer > spawnEvery) { spawnOpponent(); spawnTimer = 0; }

    opponents.forEach(car => {
      car.y += (car.speed * difficulty + speed * 0.55) * dt;
      if (checkCollision(car)) endGame();
    });
    opponents = opponents.filter(car => car.y < H + 140);

    if (engineOscillator && audioContext && !muted) {
      engineOscillator.frequency.setTargetAtTime(45 + speed * 0.65, audioContext.currentTime, 0.08);
    }
    updateHud();
  }

  function updateHud() {
    $("#score").text(Math.floor(score).toString().padStart(6,"0"));
    $("#speed").text(Math.round(speed));
    $("#distance").text(distance.toFixed(1));
  }

  function gameLoop(timestamp) {
    const delta = timestamp - (lastTime || timestamp);
    lastTime = timestamp;
    update(delta);
    draw();
    requestAnimationFrame(gameLoop);
  }

  // ------------------------------------------------------------
  // 6. Controls. jQuery handles keyboard and on-screen buttons.
  // ------------------------------------------------------------
  function move(direction) {
    if (!running || paused) return;
    if (direction === "left") player.lane = Math.max(0, player.lane - 1);
    if (direction === "right") player.lane = Math.min(2, player.lane + 1);
    if (direction === "up") speed = Math.min(240, speed + 18);
    if (direction === "down") speed = Math.max(40, speed - 22);
    player.x = lanePositions[player.lane];
  }

  $(document).on("keydown", function (event) {
    const key = event.key;
    if (["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"," "].includes(key)) event.preventDefault();
    if (key === "ArrowLeft") move("left");
    if (key === "ArrowRight") move("right");
    if (key === "ArrowUp") move("up");
    if (key === "ArrowDown") move("down");
    if (key === " " && running) togglePause();
  });

  $(".mobile-controls button").on("pointerdown", function (event) {
    event.preventDefault(); move($(this).data("control"));
  });

  function resetGame() {
    speed = 80; distance = 0; score = 0; roadOffset = 0;
    opponents = []; spawnTimer = 0; player.lane = 1; player.x = lanePositions[1];
    paused = false; gameOver = false; running = true;
    $("#startPanel,#pausePanel,#gameOverPanel").addClass("hidden");
    startAudio(); updateHud();
  }

  function togglePause() {
    if (!running) return;
    paused = !paused;
    $("#pausePanel").toggleClass("hidden", !paused);
  }

  $("#startBtn,#restartBtn").on("click", resetGame);
  $("#resumeBtn").on("click", togglePause);
  $("#soundBtn").on("click", function () {
    muted = !muted;
    $(this).text(muted ? "🔇 Sound: OFF" : "🔊 Sound: ON");
    if (muted && audioContext) {
      if (engineGain) engineGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.03);
      if (musicGain) musicGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.03);
    }
    if (!muted) {
      startAudio();
      if (audioContext) {
        if (engineGain) engineGain.gain.setTargetAtTime(0.018, audioContext.currentTime, 0.03);
        if (musicGain) musicGain.gain.setTargetAtTime(0.012, audioContext.currentTime, 0.03);
      }
    }
  });

  // Initial scene and animation.
  updateHud();
  draw();
  requestAnimationFrame(gameLoop);
});
