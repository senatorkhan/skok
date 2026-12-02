"use strict";

const audio = window.SkokAudio;
const world = { width: 1200, height: 510 };
const steps = 8;
const stepSeconds = 30 / audio.bpm;
const scoreLength = audio.sections.reduce((sum, section) => sum + section.bars, 0);
const gravity = 1380;
const speed = 390;
const moveKeys = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
const platforms = [
  { x: -16, y: 420, width: 233 },
  { x: 230, y: 438, width: 290 },
  { x: 530, y: 392, width: 292 },
  { x: 839, y: 347, width: 377 },
];
const creatures = {
  drums: { x: 378, y: 438, width: 174, height: 136, pitches: [36, 38, 42] },
  bass: { x: 677, y: 392, width: 183, height: 143, pitches: [38, 41, 45] },
  melody: { x: 1014, y: 347, width: 164, height: 128, pitches: [65, 69, 72, 74, 67] },
};
const lanes = { bass: "Бас", melody: "Мелодия", drums: "Удары" };
const laneOptions = { bass: "баса", melody: "мелодии", drums: "ударных" };
const digitLanes = { "1": "bass", "2": "melody", "3": "drums" };
const noteNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const live = Object.fromEntries(Object.keys(lanes).map((lane) => [lane, Array(steps).fill(null)]));

const hero = { x: 112, y: platforms[0].y, vy: 0, grounded: true, lastCreature: null, flight: null };
const input = { left: new Set(), right: new Set() };
const transport = {
  playing: false,
  auto: false,
  revision: 0,
  step: 0,
  bar: 0,
  nextTime: null,
  useAudioClock: false,
  active: null,
  skipFirstLane: null,
  section: -1,
  visuals: [],
};

const byId = (id) => document.getElementById(id);
const stage = byId("stage");
const player = byId("hero");
const trail = byId("jump-trail");
const effects = byId("sound-effects");
const playButton = byId("transport");
const autoButton = byId("auto");
const volume = byId("volume");
const score = byId("sequencer");
const sectionList = byId("section-list");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const sectionLabels = [];
const tiles = {};
const animations = new WeakMap();
const sparkDirections = [[-58, -22], [-36, -37], [-21, -51], [9, -51], [32, -38], [54, -18]];
let trailTimer;

function place(element, x, y, width, height) {
  element.style.left = (x / world.width) * 100 + "%";
  element.style.top = (y / world.height) * 100 + "%";
  if (width !== undefined) element.style.width = (width / world.width) * 100 + "%";
  if (height !== undefined) element.style.height = (height / world.height) * 100 + "%";
}

function setupStage() {
  for (const platform of platforms) {
    const image = document.createElement("img");
    image.src = "assets/platform.svg";
    image.className = "platform";
    image.alt = "";
    image.draggable = false;
    place(image, platform.x, platform.y - 10, platform.width, 95);
    byId("platforms").append(image);
  }

  for (const [lane, creature] of Object.entries(creatures)) {
    creature.button = byId(lane);
    creature.head = creature.y - creature.height * 0.94;
    creature.selection = 0;
    creature.badge = creature.button.querySelector(".creature-note");
    drawSelectedSound(lane);
    place(creature.button, creature.x, creature.y, creature.width, creature.height);
    creature.button.addEventListener("click", (event) => {
      if (event.detail > 0) stage.focus({ preventScroll: true });
      cycleSound(lane);
    });
  }

  place(player, hero.x, hero.y, 82, 108);
  setTrail(hero.x, hero.y - 18, creatures.drums.x, creatures.drums.head - 18, 98);
}

function setupScore() {
  for (const section of audio.sections) {
    const label = document.createElement("li");
    label.className = "section-name";
    label.textContent = section.name;
    sectionLabels.push(label);
    sectionList.append(label);
  }

  for (const [lane, caption] of Object.entries(lanes)) {
    const row = document.createElement("div");
    row.className = "lane-row";
    row.dataset.lane = lane;
    const label = document.createElement("button");
    label.type = "button";
    label.className = "lane-label";
    label.textContent = caption;
    label.setAttribute("aria-label", "Прыгнуть к персонажу: " + caption);
    label.title = "Прыгнуть к персонажу";
    label.addEventListener("click", (event) => {
      if (event.detail > 0) stage.focus({ preventScroll: true });
      jumpTo(lane);
    });
    row.append(label);

    tiles[lane] = Array.from({ length: steps }, (_, index) => {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "step";
      tile.dataset.lane = lane;
      tile.addEventListener("click", () => toggleStep(lane, index));
      row.append(tile);
      return tile;
    });
    score.append(row);
  }
  byId("tempo").textContent = audio.bpm + " BPM";
}

function soundName(lane, midi) {
  if (lane === "drums") return ({ 36: "БУМ", 38: "ПА", 42: "Ц" })[midi] || "ТУК";
  return noteNames[midi % 12] + (Math.floor(midi / 12) - 1);
}

function announce(message) {
  byId("status").textContent = message;
}

function animateFeedback(element, className, duration) {
  const previous = animations.get(element);
  if (previous) {
    clearTimeout(previous.timer);
    element.classList.remove(previous.className);
  }
  void element.offsetWidth;
  element.classList.add(className);
  const timer = setTimeout(() => {
    element.classList.remove(className);
    animations.delete(element);
  }, duration);
  animations.set(element, { className, timer });
}

function selectedSound(lane) {
  const creature = creatures[lane];
  return creature.pitches[creature.selection];
}

function drawSelectedSound(lane) {
  const name = soundName(lane, selectedSound(lane));
  const { badge, button } = creatures[lane];
  badge.textContent = name;
  button.setAttribute("aria-label", "Переключить звук " + laneOptions[lane] + ", сейчас " + name);
  button.title = "Выбран звук " + name + ". Нажми, чтобы сменить";
}

function cycleSound(lane) {
  const creature = creatures[lane];
  creature.selection = (creature.selection + 1) % creature.pitches.length;
  const midi = selectedSound(lane);
  drawSelectedSound(lane);
  wakeSound().then(() => audio.hit(lane, midi, { velocity: 0.92 }));
  showSound(lane, midi, true);
  announce(lanes[lane] + ", выбран звук " + soundName(lane, midi));
}

function showSound(lane, midi, preview = false) {
  const creature = creatures[lane];
  animateFeedback(creature.button, preview ? "is-previewing" : "is-hit", 410);

  if (reducedMotion.matches) return;
  const pop = document.createElement("span");
  pop.className = preview ? "sound-pop is-preview" : "sound-pop";
  pop.dataset.lane = lane;
  pop.textContent = soundName(lane, midi);
  place(pop, creature.x + creature.width * 0.35, creature.head + 6);
  effects.append(pop);
  setTimeout(() => pop.remove(), 680);

  if (preview) return;
  const burst = document.createElement("span");
  burst.className = "impact-burst";
  burst.dataset.lane = lane;
  place(burst, hero.x, creature.head + 3);
  for (const [x, y] of sparkDirections) {
    const spark = document.createElement("i");
    spark.style.setProperty("--dx", x + "px");
    spark.style.setProperty("--dy", y + "px");
    burst.append(spark);
  }
  effects.append(burst);
  setTimeout(() => burst.remove(), 550);
}

function pulse(lane) {
  const creature = creatures[lane];
  creature.button.classList.add("is-sounding");
  clearTimeout(creature.pulseTimer);
  creature.pulseTimer = setTimeout(() => creature.button.classList.remove("is-sounding"), 145);
}

function setTrail(startX, startY, endX, endY, height) {
  const middleX = (startX + endX) / 2;
  const middleY = (startY + endY) / 2 - 2 * height;
  trail.setAttribute("d", "M " + startX + " " + startY + " Q " + middleX + " " + middleY + " " + endX + " " + endY);
}

function wakeSound() {
  return audio.unlock().catch(() => {});
}

function jump() {
  if (!hero.grounded || hero.flight) return;
  wakeSound();
  clearTimeout(trailTimer);
  trail.setAttribute("d", "");
  hero.grounded = false;
  hero.lastCreature = null;
  hero.vy = -635;
}

function jumpTo(lane) {
  wakeSound();
  const target = creatures[lane];
  const distance = Math.abs(target.x - hero.x);
  const height = Math.min(110, 67 + distance * 0.075);
  hero.flight = {
    lane,
    fromX: hero.x,
    fromY: hero.y,
    height,
    elapsed: 0,
    duration: Math.min(0.86, 0.40 + distance / 1420),
  };
  hero.grounded = false;
  hero.lastCreature = null;
  setTrail(hero.x, hero.y - 15, target.x, target.head - 15, height);
  clearTimeout(trailTimer);
  trailTimer = setTimeout(() => trail.setAttribute("d", ""), 1040);
}

function stomp(lane) {
  const creature = creatures[lane];
  const midi = selectedSound(lane);
  const step = transport.active?.step ?? 0;

  hero.y = creature.head;
  hero.vy = -550;
  hero.grounded = false;
  hero.lastCreature = lane;
  live[lane][step] = midi;
  audio.hit(lane, midi, { velocity: 0.92 });
  showSound(lane, midi);
  animateFeedback(tiles[lane][step], "is-recorded", 430);
  announce(lanes[lane] + ", " + soundName(lane, midi) + ", шаг " + (step + 1));
  if (!transport.playing) startTransport(lane);
  drawScore();
}

function moveHero(delta) {
  const previousX = hero.x;
  const previousY = hero.y;
  if (hero.flight) {
    const flight = hero.flight;
    const target = creatures[flight.lane];
    flight.elapsed += delta;
    const fraction = Math.min(1, flight.elapsed / flight.duration);
    hero.x = flight.fromX + (target.x - flight.fromX) * fraction;
    hero.y = flight.fromY + (target.head - flight.fromY) * fraction - 4 * flight.height * fraction * (1 - fraction);
    if (fraction === 1) {
      hero.flight = null;
      stomp(flight.lane);
    }
  } else {
    const direction = Number(input.right.size > 0) - Number(input.left.size > 0);
    hero.x = Math.max(30, Math.min(world.width - 30, hero.x + direction * speed * delta));
    hero.vy += gravity * delta;
    hero.y += hero.vy * delta;
    hero.grounded = false;

    if (hero.lastCreature) {
      const old = creatures[hero.lastCreature];
      if (Math.abs(hero.x - old.x) >= old.width * 0.44) hero.lastCreature = null;
    }

    if (hero.vy >= 0) {
      const hits = [];
      for (const [lane, creature] of Object.entries(creatures)) {
        if (Math.abs(hero.x - creature.x) < creature.width * 0.44) hits.push({ y: creature.head, lane });
      }
      for (const platform of platforms) {
        if (hero.x >= platform.x + 4 && hero.x <= platform.x + platform.width - 4) hits.push(platform);
      }

      const surface = hits.filter((hit) => previousY <= hit.y && hero.y >= hit.y).sort((a, b) => a.y - b.y)[0];
      if (surface) {
        if (surface.lane && surface.lane !== hero.lastCreature) {
          stomp(surface.lane);
        } else {
          hero.y = surface.y;
          hero.vy = 0;
          hero.grounded = true;
          hero.lastCreature = surface.lane ?? null;
        }
      }
    }

    if (hero.y > world.height + 100) {
      Object.assign(hero, { x: 112, y: platforms[0].y, vy: 0, grounded: true, lastCreature: null });
    }
  }
  place(player, hero.x, hero.y);
  const rising = !hero.grounded && (hero.flight ? hero.y < previousY : hero.vy < 0);
  player.classList.toggle("is-airborne", !hero.grounded);
  player.classList.toggle("is-rising", rising);
  player.classList.toggle("is-falling", !hero.grounded && !rising);
  if (Math.abs(hero.x - previousX) > 0.04) {
    const facing = hero.x > previousX ? "1" : "-1";
    if (player.style.getPropertyValue("--facing") !== facing) player.style.setProperty("--facing", facing);
  }
}

function toggleStep(lane, step) {
  const previous = live[lane][step];
  const next = previous === null ? selectedSound(lane) : null;
  live[lane][step] = next;
  if (next !== null && !transport.playing) {
    wakeSound().then(() => audio.hit(lane, next, { velocity: 0.72 }));
  }
  drawScore();
}

function drawScore() {
  const bar = transport.active?.bar ?? 0;
  const currentStep = transport.active?.step ?? -1;
  const notesByStep = Array.from({ length: steps }, (_, index) => (
    transport.auto ? audio.stepNotes(index, bar) : []
  ));

  for (const [lane, buttons] of Object.entries(tiles)) {
    buttons.forEach((button, index) => {
      const note = live[lane][index];
      const automatic = notesByStep[index].find((event) => event.lane === lane)?.midi;
      const audible = note ?? automatic;
      const label = lanes[lane] + ", шаг " + (index + 1);
      button.classList.toggle("is-filled", audible !== undefined);
      button.classList.toggle("is-live", note !== null);
      button.classList.toggle("is-current", index === currentStep);
      button.setAttribute("aria-pressed", String(note !== null));
      button.setAttribute("aria-label", audible === undefined ? label : label + ", " + soundName(lane, audible));
      const tileText = note === null ? "" : soundName(lane, note);
      if (button.textContent !== tileText) button.textContent = tileText;
    });
  }

  sectionList.hidden = !transport.auto;
  sectionLabels.forEach((label, index) => {
    if (index === audio.sectionIndex(bar)) label.setAttribute("aria-current", "step");
    else label.removeAttribute("aria-current");
  });
}

function drawTransport() {
  playButton.setAttribute("aria-label", transport.playing ? "Остановить музыку" : "Запустить музыку");
  autoButton.setAttribute("aria-pressed", String(transport.auto));
  stage.dataset.playing = String(transport.playing);
  byId("transport-icon").textContent = transport.playing ? "■" : "▶";
  byId("transport-label").textContent = transport.playing ? "Стоп" : "Пуск";
  byId("mode-info").textContent = transport.auto ? "Автокомпозиция" : "Свободная игра";
  drawScore();
}

function startTransport(skipLane = null) {
  const revision = ++transport.revision;
  Object.assign(transport, { playing: true, step: 0, bar: 0, section: -1, skipFirstLane: skipLane });
  drawTransport();
  wakeSound().then(() => {
    if (revision !== transport.revision || !transport.playing) return;
    const now = audio.time();
    transport.useAudioClock = Number.isFinite(now);
    transport.nextTime = (now ?? performance.now() / 1000) + 0.04;
  });
}

function stopTransport() {
  ++transport.revision;
  Object.assign(transport, { playing: false, nextTime: null, active: null, section: -1 });
  transport.visuals.length = 0;
  audio.stop();
  drawTransport();
}

function nextCursor(count) {
  const index = (transport.bar * steps + transport.step + count) % (scoreLength * steps);
  transport.bar = Math.floor(index / steps);
  transport.step = index % steps;
  transport.nextTime += count * stepSeconds;
}

function eventsFor(step, bar) {
  const notes = transport.auto ? audio.stepNotes(step, bar) : [];
  const events = notes.filter((note) => live[note.lane][step] === null);
  for (const lane of Object.keys(lanes)) {
    const midi = live[lane][step];
    if (midi !== null) events.push({ lane, midi, velocity: 0.8 });
  }
  return events;
}

function tick() {
  if (transport.nextTime === null) return;
  const now = transport.useAudioClock ? audio.time() : performance.now() / 1000;
  if (!Number.isFinite(now)) return;

  if (now - transport.nextTime > stepSeconds * 2) {
    nextCursor(Math.floor((now - transport.nextTime) / stepSeconds));
    transport.visuals.length = 0;
  }

  while (transport.nextTime <= now + 0.08) {
    const { step, bar, nextTime } = transport;
    const notes = eventsFor(step, bar).filter((note) => note.lane !== transport.skipFirstLane);
    transport.skipFirstLane = null;
    if (transport.useAudioClock) audio.playStep(notes, { time: nextTime });
    transport.visuals.push({ step, bar, time: nextTime, notes });
    nextCursor(1);
  }

  while (transport.visuals[0]?.time <= now) {
    const beat = transport.visuals.shift();
    const section = transport.auto ? audio.sectionIndex(beat.bar) : 1;
    if (section !== transport.section) {
      audio.setSection(section);
      transport.section = section;
    }
    transport.active = beat;
    for (const note of beat.notes) pulse(note.lane);
    if (beat.notes.some((note) => note.lane === "drums" || note.lane === "bass")) {
      animateFeedback(stage, "beat-flash", 230);
    }
    drawScore();
  }
}

function bindInput() {
  stage.addEventListener("pointerdown", (event) => {
    if (!event.target.closest("button")) stage.focus({ preventScroll: true });
  });

  playButton.addEventListener("click", () => {
    if (transport.playing) stopTransport();
    else startTransport();
  });

  autoButton.addEventListener("click", () => {
    const turnOn = !transport.auto;
    if (transport.playing) stopTransport();
    transport.auto = turnOn;
    if (turnOn) {
      startTransport();
    } else {
      drawTransport();
    }
  });

  byId("clear").addEventListener("click", () => {
    Object.values(live).forEach((lane) => lane.fill(null));
    if (!transport.auto && transport.playing) stopTransport();
    else drawScore();
    announce("Твои ноты очищены");
  });

  const setVolume = () => audio.setVolume(Number(volume.value) / 100);
  volume.addEventListener("input", setVolume);
  setVolume();

  window.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement) return;
    if (moveKeys[event.code]) {
      event.preventDefault();
      if (!event.repeat) wakeSound();
      input[moveKeys[event.code]].add(event.code);
    } else if (["Space", "ArrowUp", "KeyW"].includes(event.code)) {
      if (event.code === "Space" && event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      if (!event.repeat) jump();
    } else if (digitLanes[event.key] && !event.repeat) {
      jumpTo(digitLanes[event.key]);
    }
  });

  window.addEventListener("keyup", (event) => input[moveKeys[event.code]]?.delete(event.code));
  window.addEventListener("blur", () => {
    input.left.clear();
    input.right.clear();
  });

  for (const button of document.querySelectorAll("[data-move]")) {
    const direction = button.dataset.move;
    if (direction === "jump") {
      button.addEventListener("click", jump);
      continue;
    }

    button.addEventListener("pointerdown", (event) => {
      button.setPointerCapture(event.pointerId);
      wakeSound();
      input[direction].add(event.pointerId);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      button.addEventListener(type, (event) => input[direction].delete(event.pointerId));
    }
  }
}

setupStage();
setupScore();
bindInput();
drawTransport();
setInterval(tick, 22);

let lastFrame = performance.now();
function drawFrame(time) {
  const delta = Math.min(0.025, (time - lastFrame) / 1000);
  moveHero(Math.max(0, delta));
  lastFrame = time;
  requestAnimationFrame(drawFrame);
}
requestAnimationFrame(drawFrame);
