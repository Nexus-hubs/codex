const canvas = document.getElementById('arena');
const ctx = canvas.getContext('2d');

const hudScore = document.getElementById('score');
const hudCombo = document.getElementById('combo');
const hudAnomaly = document.getElementById('anomaly');

const DPR = Math.min(window.devicePixelRatio || 1, 2);
let width = 0;
let height = 0;

const keys = new Set();
let pointerX = null;
let touchActive = false;

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const masterGain = audioCtx.createGain();
masterGain.gain.value = 0.08;
masterGain.connect(audioCtx.destination);

const layers = {
  bass: createTone(80),
  arp: createTone(240),
  hit: createTone(420, 0.06),
};

function createTone(freq, duration = 0.15) {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.value = freq;
  gain.gain.value = 0;
  osc.connect(gain).connect(masterGain);
  osc.start();
  return { osc, gain, duration };
}

function ping(type, intensity = 1) {
  const layer = layers[type];
  if (!layer) return;
  const now = audioCtx.currentTime;
  layer.gain.gain.cancelScheduledValues(now);
  layer.gain.gain.setValueAtTime(0, now);
  layer.gain.gain.linearRampToValueAtTime(0.3 * intensity, now + 0.01);
  layer.gain.gain.exponentialRampToValueAtTime(0.0001, now + layer.duration);
}

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = width * DPR;
  canvas.height = height * DPR;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const rand = (min, max) => Math.random() * (max - min) + min;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

class Trail {
  constructor() { this.points = []; }
  push(x, y) {
    this.points.push({ x, y, life: 1 });
    if (this.points.length > 30) this.points.shift();
  }
  update(dt) {
    this.points.forEach(p => (p.life -= dt * 1.2));
    this.points = this.points.filter(p => p.life > 0);
  }
  render() {
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      ctx.beginPath();
      ctx.fillStyle = `rgba(99, 242, 255, ${p.life * 0.5})`;
      ctx.arc(p.x, p.y, 4 * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

class ParticleSystem {
  constructor() { this.items = []; }
  spawn(x, y, color, count = 6, spread = Math.PI) {
    for (let i = 0; i < count; i++) {
      this.items.push({
        x,
        y,
        vx: Math.cos(rand(-spread, spread)) * rand(60, 140),
        vy: Math.sin(rand(-spread, spread)) * rand(60, 140),
        life: 1,
        color,
      });
    }
  }
  update(dt) {
    this.items.forEach(p => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      p.vy *= 0.98;
      p.life -= dt * 1.4;
    });
    this.items = this.items.filter(p => p.life > 0);
  }
  render() {
    this.items.forEach(p => {
      ctx.fillStyle = `rgba(${p.color}, ${p.life})`;
      ctx.fillRect(p.x, p.y, 3, 3);
    });
  }
}

class Paddle {
  constructor() {
    this.width = 140;
    this.height = 16;
    this.x = width / 2;
    this.y = height - 80;
    this.speed = 820;
    this.pressure = 0;
    this.phaseTimer = 0;
  }
  update(dt) {
    const pressureBoost = 1 + this.pressure * 0.25;
    let target = this.x;
    if (keys.has('ArrowLeft') || keys.has('a')) target -= this.speed * pressureBoost * dt;
    if (keys.has('ArrowRight') || keys.has('d')) target += this.speed * pressureBoost * dt;
    if (pointerX !== null && touchActive) target = pointerX;
    if (pointerX !== null && !touchActive) target += (pointerX - target) * dt * 6;
    this.x = clamp(target, this.width / 2, width - this.width / 2);
    if (this.phaseTimer > 0) this.phaseTimer -= dt;
  }
  draw() {
    const gradient = ctx.createLinearGradient(this.x - this.width / 2, this.y, this.x + this.width / 2, this.y);
    gradient.addColorStop(0, 'rgba(255, 107, 214, 0.4)');
    gradient.addColorStop(0.5, this.phaseTimer > 0 ? 'rgba(255,255,255,0.9)' : 'rgba(99,242,255,0.9)');
    gradient.addColorStop(1, 'rgba(255, 107, 214, 0.4)');
    ctx.fillStyle = gradient;
    ctx.shadowBlur = 24;
    ctx.shadowColor = '#63f2ff88';
    ctx.fillRect(this.x - this.width / 2, this.y, this.width, this.height);
    ctx.shadowBlur = 0;
  }
  triggerPhase() {
    this.phaseTimer = 2;
    hudAnomaly.textContent = 'Phase cloak';
  }
}

class Ball {
  constructor(x, y, speed = 480, split = false) {
    this.x = x;
    this.y = y;
    this.vx = rand(-1, 1) * speed;
    this.vy = -speed;
    this.radius = 9;
    this.color = '#63f2ff';
    this.tail = new Trail();
    this.spin = 0;
    this.charge = split ? 0.6 : 1;
    this.alive = true;
  }
  update(dt) {
    this.tail.push(this.x, this.y);
    this.tail.update(dt);

    this.x += (this.vx + this.spin * 80) * dt;
    this.y += this.vy * dt;

    if (this.x < 0) { this.x = width + this.x; this.colorShift(); }
    if (this.x > width) { this.x = this.x - width; this.colorShift(); }

    if (this.y < 30) { this.vy *= -1; this.y = 30; ping('hit', 0.5); }
    if (this.y > height + 80) this.alive = false;
  }
  colorShift() {
    this.color = `hsl(${rand(160, 220)}, 90%, 70%)`;
    ping('arp', 0.6);
  }
  draw() {
    this.tail.render();
    const gradient = ctx.createRadialGradient(this.x, this.y, 2, this.x, this.y, 16);
    gradient.addColorStop(0, '#fff');
    gradient.addColorStop(0.4, this.color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

const brickColors = {
  neon: '99, 242, 255',
  prism: '255, 107, 214',
  quantum: '166, 124, 255',
  resonance: '255, 214, 102',
  boss: '255, 255, 255',
};

class Brick {
  constructor(x, y, w, h, type) {
    this.x = x;
    this.y = y;
    this.w = w;
    this.h = h;
    this.type = type;
    this.life = type === 'boss' ? 5 : 1;
    this.energy = 0;
    this.rotation = 0;
  }
  hit(ball) {
    ping('hit');
    switch (this.type) {
      case 'neon':
        particles.spawn(this.x + this.w / 2, this.y + this.h / 2, brickColors.neon, 10);
        anomalies.spawnShards(this);
        break;
      case 'prism':
        anomalies.splitBall(ball);
        break;
      case 'quantum':
        this.x += (Math.random() < 0.5 ? -1 : 1) * this.w;
        break;
      case 'resonance':
        this.energy += 1;
        if (this.energy >= 2) anomalies.resonanceChain(this);
        break;
      case 'boss':
        this.rotation += Math.PI / 6;
        this.life -= 1;
        break;
    }
    return this.type !== 'boss' || this.life <= 0;
  }
  draw() {
    const cx = this.x + this.w / 2;
    const cy = this.y + this.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    if (this.type === 'boss') ctx.rotate(this.rotation);
    ctx.strokeStyle = `rgba(${brickColors[this.type]},0.7)`;
    ctx.lineWidth = this.type === 'boss' ? 4 : 2;
    ctx.fillStyle = `rgba(${brickColors[this.type]},0.2)`;
    const w = this.type === 'boss' ? this.w * 1.1 : this.w;
    const h = this.type === 'boss' ? this.h * 1.1 : this.h;
    ctx.beginPath();
    ctx.rect(-w / 2, -h / 2, w, h);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

class AnomalyManager {
  constructor() { this.current = null; this.timer = 0; this.shards = []; }
  trigger(name, duration = 4) {
    this.current = name;
    this.timer = duration;
    hudAnomaly.textContent = name;
  }
  update(dt) {
    if (this.timer > 0) {
      this.timer -= dt;
      if (this.timer <= 0) { this.current = null; hudAnomaly.textContent = '—'; }
    }
    this.shards.forEach(s => {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (s.x < 0) s.x = width; if (s.x > width) s.x = 0;
    });
    this.shards = this.shards.filter(s => s.life > 0);
  }
  draw() {
    this.shards.forEach(s => {
      ctx.fillStyle = `rgba(255,255,255,${s.life})`;
      ctx.fillRect(s.x, s.y, 6, 2);
    });
  }
  spawnShards(brick) {
    for (let i = 0; i < 8; i++) {
      this.shards.push({
        x: brick.x + brick.w / 2,
        y: brick.y + brick.h / 2,
        vx: rand(-180, 180),
        vy: rand(40, 140),
        life: 2,
      });
    }
  }
  splitBall(ball) {
    for (let i = 0; i < 2; i++) {
      const clone = new Ball(ball.x, ball.y, 360, true);
      clone.vx = ball.vx * (i === 0 ? 1 : -1) * 0.9;
      clone.vy = ball.vy * 0.9;
      balls.push(clone);
    }
    this.trigger('Photon prism', 3);
  }
  resonanceChain(hitBrick) {
    bricks.forEach(b => {
      if (b.type === 'resonance' && Math.abs(b.y - hitBrick.y) <= hitBrick.h) {
        particles.spawn(b.x + b.w / 2, b.y + b.h / 2, brickColors.resonance, 12, Math.PI * 2);
        b.energy = 0;
        b.life = 0;
      }
    });
    this.trigger('Resonance chain', 2.5);
  }
  gravityWell(ball) {
    const cx = width / 2;
    const cy = height / 2;
    const dx = cx - ball.x;
    const dy = cy - ball.y;
    const force = 30 / Math.max(40, Math.hypot(dx, dy));
    ball.vx += dx * force * 0.001;
    ball.vy += dy * force * 0.001;
  }
}

const particles = new ParticleSystem();
const anomalies = new AnomalyManager();
const paddle = new Paddle();
const balls = [new Ball(width / 2, height - 120)];
let bricks = [];
let score = 0;
let combo = 1;
let lastTime = 0;
let serving = true;

function buildStage() {
  bricks = [];
  const cols = 12;
  const rows = 8;
  const margin = 40;
  const brickW = (width - margin * 2) / cols;
  const brickH = 26;
  const types = ['neon', 'prism', 'quantum', 'resonance'];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const type = y === rows - 1 ? 'boss' : types[(x + y) % types.length];
      bricks.push(new Brick(margin + x * brickW, margin + y * (brickH + 8), brickW - 6, brickH, type));
    }
  }
}
buildStage();

function collide(ball, brick) {
  const bx = brick.x;
  const by = brick.y;
  const bw = brick.w;
  const bh = brick.h;
  if (ball.x + ball.radius > bx && ball.x - ball.radius < bx + bw && ball.y + ball.radius > by && ball.y - ball.radius < by + bh) {
    const overlapLeft = ball.x + ball.radius - bx;
    const overlapRight = bx + bw - (ball.x - ball.radius);
    const overlapTop = ball.y + ball.radius - by;
    const overlapBottom = by + bh - (ball.y - ball.radius);
    const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
    if (minOverlap === overlapLeft) { ball.vx = -Math.abs(ball.vx); }
    else if (minOverlap === overlapRight) { ball.vx = Math.abs(ball.vx); }
    else if (minOverlap === overlapTop) { ball.vy = -Math.abs(ball.vy); }
    else { ball.vy = Math.abs(ball.vy); }
    ball.spin = clamp(ball.spin + rand(-0.4, 0.4), -1, 1);
    const destroyed = brick.hit(ball);
    if (destroyed) {
      brick.life = 0;
      score += 100 * combo;
      combo += 0.05;
      particles.spawn(ball.x, ball.y, brickColors[brick.type], 12);
    }
    return true;
  }
  return false;
}

function update(dt) {
  paddle.update(dt);
  anomalies.update(dt);

  balls.forEach(ball => {
    if (anomalies.current === 'Gravity well') anomalies.gravityWell(ball);
    ball.update(dt);

    // Paddle collision
    if (ball.y + ball.radius > paddle.y && ball.y - ball.radius < paddle.y + paddle.height && Math.abs(ball.x - paddle.x) < paddle.width / 2) {
      if (paddle.phaseTimer <= 0) {
        const offset = (ball.x - paddle.x) / (paddle.width / 2);
        ball.vx = offset * 520;
        ball.vy = -Math.abs(ball.vy);
        ball.spin = offset * 0.8;
        const clean = Math.abs(offset) < 0.2;
        paddle.pressure = clamp(paddle.pressure + (clean ? 0.1 : -0.05), 0, 1);
        combo += clean ? 0.1 : 0;
        ping('bass', 0.8);
      }
    }

    // Brick collision
    for (const brick of bricks) {
      if (brick.life > 0 && collide(ball, brick)) break;
    }
  });

  for (let i = balls.length - 1; i >= 0; i--) {
    if (!balls[i].alive) balls.splice(i, 1);
  }

  if (balls.length === 0) {
    combo = 1;
    paddle.pressure = 0;
    balls.push(new Ball(paddle.x, paddle.y - 40));
    serving = true;
  }

  bricks = bricks.filter(b => b.life > 0);
  if (bricks.length === 0) {
    buildStage();
    anomalies.trigger('Stage warp', 2.2);
  }

  particles.update(dt);
  hudScore.textContent = Math.floor(score);
  hudCombo.textContent = `x${combo.toFixed(2)}`;
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  ctx.lineWidth = 1;
  const spacing = 36;
  for (let x = 0; x < width; x += spacing) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += spacing) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function render() {
  ctx.clearRect(0, 0, width, height);
  drawGrid();
  particles.render();
  bricks.forEach(b => b.draw());
  anomalies.draw();
  balls.forEach(b => b.draw());
  paddle.draw();

  if (serving) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '12px Inter';
    ctx.fillText('Press Space to serve', paddle.x - 60, paddle.y - 24);
  }
}

function loop(timestamp) {
  const dt = Math.min((timestamp - lastTime) / 1000, 0.033);
  lastTime = timestamp;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.addEventListener('keydown', e => {
  keys.add(e.key);
  if (e.key === ' ' && serving) { serving = false; balls[0].vy = -480; }
  if (e.key === 'Shift') paddle.triggerPhase();
});
window.addEventListener('keyup', e => keys.delete(e.key));

canvas.addEventListener('mousemove', e => { pointerX = e.clientX; });
canvas.addEventListener('touchstart', e => { touchActive = true; pointerX = e.touches[0].clientX; }, { passive: true });
canvas.addEventListener('touchmove', e => { pointerX = e.touches[0].clientX; }, { passive: true });
canvas.addEventListener('touchend', () => { touchActive = false; pointerX = null; });

// Anomaly rotation
setInterval(() => {
  const anomaliesList = ['Time shear', 'Gravity well', 'Wildcard'];
  const pick = anomaliesList[Math.floor(Math.random() * anomaliesList.length)];
  anomalies.trigger(pick, 3.5);
  if (pick === 'Time shear') {
    balls.forEach(b => { b.vx *= 0.6; b.vy *= 0.6; });
  }
  if (pick === 'Wildcard') {
    bricks.forEach(b => { b.y += Math.sin(Date.now() * 0.001 + b.x) * 6; });
  }
}, 9000);

// start audio context on first interaction
window.addEventListener('pointerdown', () => {
  if (audioCtx.state === 'suspended') audioCtx.resume();
});
