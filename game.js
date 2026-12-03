import * as audio from "./audio.js";

export const world = { width: 1200, height: 510 };
export const steps = 8;
export const platforms = [
  { x: -16, y: 420, width: 233 },
  { x: 230, y: 438, width: 290 },
  { x: 530, y: 392, width: 292 },
  { x: 839, y: 347, width: 377 },
];

function creature(x, y, width, height, pitches) {
  return { x, y, width, height, pitches, head: y - height * 0.94 };
}

export const creatures = {
  drums: creature(378, 438, 174, 136, [36, 38, 42]),
  bass: creature(677, 392, 183, 143, [38, 41, 45]),
  melody: creature(1014, 347, 164, 128, [65, 69, 72, 74, 67]),
};
export const lanes = { bass: "Бас", melody: "Мелодия", drums: "Удары" };
export const laneOptions = { bass: "баса", melody: "мелодии", drums: "ударных" };
export const sparkDirections = [[-58, -22], [-36, -37], [-21, -51], [9, -51], [32, -38], [54, -18]];

const stepSeconds = 30 / audio.bpm;
const scoreLength = audio.sections.reduce((sum, section) => sum + section.bars, 0);
const gravity = 1380;
const speed = 390;
const moveKeys = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
const digitLanes = { "1": "bass", "2": "melody", "3": "drums" };
const jumpKeys = new Set(["Space", "ArrowUp", "KeyW"]);
const noteNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const laneIds = Object.keys(lanes);
const spawn = { x: 112, y: platforms[0].y, vy: 0, grounded: true, lastCreature: null, flight: null };

export function soundName(lane, midi) {
  if (lane === "drums") return ({ 36: "БУМ", 38: "ПА", 42: "Ц" })[midi] || "ТУК";
  return noteNames[midi % 12] + (Math.floor(midi / 12) - 1);
}

function emptyScore() {
  return Object.fromEntries(laneIds.map((lane) => [lane, Array(steps).fill(null)]));
}

function trailPath(startX, startY, endX, endY, height) {
  const middleX = (startX + endX) / 2;
  const middleY = (startY + endY) / 2 - 2 * height;
  return `M ${startX} ${startY} Q ${middleX} ${middleY} ${endX} ${endY}`;
}

export function createGame() {
  const listeners = new Set();
  const heroListeners = new Set();
  const hero = { ...spawn };
  const input = { left: new Set(), right: new Set() };
  const timers = new Map();
  const transport = {
    revision: 0,
    step: 0,
    bar: 0,
    nextTime: null,
    useAudioClock: false,
    skipFirstLane: null,
    section: -1,
    visuals: [],
  };
  let view = {
    playing: false,
    auto: false,
    active: null,
    live: emptyScore(),
    sounds: Object.fromEntries(laneIds.map((lane) => [lane, creatures[lane].pitches[0]])),
    trail: trailPath(spawn.x, spawn.y - 18, creatures.drums.x, creatures.drums.head - 18, 98),
    status: "",
    feedback: {},
    pulses: {},
    effects: [],
    recording: {},
    volume: 72,
    beat: false,
  };
  let heroView = { x: spawn.x, y: spawn.y, grounded: true, rising: false, facing: 1 };
  let nextEffectId = 0;
  let mounted = false;

  function update(patch) {
    view = { ...view, ...patch };
    listeners.forEach((listener) => listener());
  }

  function cancelTimer(key) {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }

  function after(key, duration, callback) {
    cancelTimer(key);
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      callback();
    }, duration));
  }

  function flashLane(field, lane, value, duration) {
    update({ [field]: { ...view[field], [lane]: value } });
    after(`${field}-${lane}`, duration, () => {
      const { [lane]: expired, ...remaining } = view[field];
      update({ [field]: remaining });
    });
  }

  function addEffect(effect, duration) {
    const id = nextEffectId++;
    update({ effects: [...view.effects, { ...effect, id }] });
    after(`effect-${id}`, duration, () => {
      update({ effects: view.effects.filter((item) => item.id !== id) });
    });
  }

  function showSound(lane, midi, preview = false) {
    const target = creatures[lane];
    flashLane("feedback", lane, preview ? "is-previewing" : "is-hit", 410);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    addEffect({
      type: preview ? "preview" : "pop",
      lane,
      midi,
      x: target.x + target.width * 0.35,
      y: target.head + 6,
    }, 680);
    if (!preview) addEffect({ type: "burst", lane, x: hero.x, y: target.head + 3 }, 550);
  }

  function changeNote(lane, step, midi) {
    const row = [...view.live[lane]];
    row[step] = midi;
    update({ live: { ...view.live, [lane]: row } });
  }

  function cycleSound(lane) {
    const { pitches } = creatures[lane];
    const index = pitches.indexOf(view.sounds[lane]);
    const midi = pitches[(index + 1) % pitches.length];
    update({
      sounds: { ...view.sounds, [lane]: midi },
      status: `${lanes[lane]}, выбран звук ${soundName(lane, midi)}`,
    });
    audio.unlock().then(() => {
      if (mounted) audio.hit(lane, midi, { velocity: 0.92 });
    });
    showSound(lane, midi, true);
  }

  function jump() {
    if (!hero.grounded || hero.flight) return;
    void audio.unlock();
    cancelTimer("trail");
    update({ trail: "" });
    Object.assign(hero, { grounded: false, lastCreature: null, vy: -635 });
  }

  function jumpTo(lane) {
    void audio.unlock();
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
    update({ trail: trailPath(hero.x, hero.y - 15, target.x, target.head - 15, height) });
    after("trail", 1040, () => update({ trail: "" }));
  }

  function stomp(lane) {
    const midi = view.sounds[lane];
    const step = view.active?.step ?? 0;
    Object.assign(hero, { y: creatures[lane].head, vy: -550, grounded: false, lastCreature: lane });
    changeNote(lane, step, midi);
    audio.hit(lane, midi, { velocity: 0.92 });
    showSound(lane, midi);
    flashLane("recording", lane, step, 430);
    update({ status: `${lanes[lane]}, ${soundName(lane, midi)}, шаг ${step + 1}` });
    if (!view.playing) startTransport(lane);
  }

  function moveFreely(delta) {
    const previousY = hero.y;
    const direction = Number(input.right.size > 0) - Number(input.left.size > 0);
    hero.x = Math.max(30, Math.min(world.width - 30, hero.x + direction * speed * delta));
    hero.vy += gravity * delta;
    hero.y += hero.vy * delta;
    hero.grounded = false;

    if (hero.lastCreature) {
      const target = creatures[hero.lastCreature];
      if (Math.abs(hero.x - target.x) >= target.width * 0.44) hero.lastCreature = null;
    }

    if (hero.vy >= 0) {
      const hits = [];
      for (const [lane, target] of Object.entries(creatures)) {
        if (Math.abs(hero.x - target.x) < target.width * 0.44) hits.push({ y: target.head, lane });
      }
      for (const platform of platforms) {
        if (hero.x >= platform.x + 4 && hero.x <= platform.x + platform.width - 4) hits.push(platform);
      }

      const surface = hits.filter((hit) => previousY <= hit.y && hero.y >= hit.y).sort((a, b) => a.y - b.y)[0];
      if (surface) {
        if (surface.lane && surface.lane !== hero.lastCreature) {
          stomp(surface.lane);
        } else {
          Object.assign(hero, {
            y: surface.y, vy: 0, grounded: true, lastCreature: surface.lane ?? null,
          });
        }
      }
    }

    if (hero.y > world.height + 100) Object.assign(hero, spawn);
  }

  function moveHero(delta) {
    const previousX = hero.x;
    const previousY = hero.y;
    if (hero.flight) {
      const { flight } = hero;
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
      moveFreely(delta);
    }

    const rising = !hero.grounded && (hero.flight ? hero.y < previousY : hero.vy < 0);
    const facing = Math.abs(hero.x - previousX) > 0.04 ? Math.sign(hero.x - previousX) : heroView.facing;
    if (hero.x !== heroView.x || hero.y !== heroView.y || hero.grounded !== heroView.grounded ||
        rising !== heroView.rising || facing !== heroView.facing) {
      heroView = { x: hero.x, y: hero.y, grounded: hero.grounded, rising, facing };
      heroListeners.forEach((listener) => listener());
    }
  }

  function toggleStep(lane, step) {
    const midi = view.live[lane][step] === null ? view.sounds[lane] : null;
    changeNote(lane, step, midi);
    if (midi !== null && !view.playing) {
      audio.unlock().then(() => {
        if (mounted) audio.hit(lane, midi, { velocity: 0.72 });
      });
    }
  }

  function startTransport(skipLane = null) {
    const revision = ++transport.revision;
    Object.assign(transport, { step: 0, bar: 0, section: -1, skipFirstLane: skipLane });
    update({ playing: true });

    audio.unlock().then(() => {
      if (revision !== transport.revision || !view.playing) return;
      const now = audio.time();
      transport.useAudioClock = Number.isFinite(now);
      transport.nextTime = (now ?? performance.now() / 1000) + 0.04;
    });
  }

  function stopTransport() {
    ++transport.revision;
    Object.assign(transport, { nextTime: null, section: -1 });
    transport.visuals.length = 0;
    audio.stop();
    update({ playing: false, active: null });
  }

  function nextCursor(count) {
    const index = (transport.bar * steps + transport.step + count) % (scoreLength * steps);
    transport.bar = Math.floor(index / steps);
    transport.step = index % steps;
    transport.nextTime += count * stepSeconds;
  }

  function eventsFor(step, bar) {
    const automatic = view.auto ? audio.stepNotes(step, bar) : [];
    const events = automatic.filter((note) => view.live[note.lane][step] === null);
    for (const lane of laneIds) {
      const midi = view.live[lane][step];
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
      const section = view.auto ? audio.sectionIndex(beat.bar) : 1;
      if (section !== transport.section) {
        audio.setSection(section);
        transport.section = section;
      }
      for (const note of beat.notes) flashLane("pulses", note.lane, true, 145);
      const flash = beat.notes.some((note) => note.lane === "drums" || note.lane === "bass");
      update({ active: { step: beat.step, bar: beat.bar }, beat: flash || view.beat });
      if (flash) after("beat", 230, () => update({ beat: false }));
    }
  }

  function toggleTransport() {
    if (view.playing) stopTransport();
    else startTransport();
  }

  function toggleAuto() {
    const auto = !view.auto;
    if (view.playing) stopTransport();
    update({ auto });
    if (auto) startTransport();
  }

  function clearNotes() {
    if (!view.auto && view.playing) stopTransport();
    update({ live: emptyScore(), status: "Твои ноты очищены" });
  }

  function setVolume(volume) {
    audio.setVolume(volume / 100);
    update({ volume });
  }

  function pressDirection(direction, id) {
    void audio.unlock();
    input[direction].add(id);
  }

  function releaseDirection(direction, id) {
    input[direction]?.delete(id);
  }

  function keyDown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement) return;
    const direction = moveKeys[event.code];
    if (direction) {
      event.preventDefault();
      if (!event.repeat) pressDirection(direction, event.code);
    } else if (jumpKeys.has(event.code)) {
      if (event.code === "Space" && event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      if (!event.repeat) jump();
    } else if (digitLanes[event.key] && !event.repeat) {
      jumpTo(digitLanes[event.key]);
    }
  }

  function keyUp(event) {
    releaseDirection(moveKeys[event.code], event.code);
  }

  function releaseMovement() {
    input.left.clear();
    input.right.clear();
  }

  function mount() {
    mounted = true;
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", releaseMovement);
    audio.setVolume(view.volume / 100);

    const interval = setInterval(tick, 22);
    let previousFrame = performance.now();
    let frame = requestAnimationFrame(drawFrame);
    function drawFrame(time) {
      const delta = Math.min(0.025, Math.max(0, (time - previousFrame) / 1000));
      moveHero(delta);
      previousFrame = time;
      frame = requestAnimationFrame(drawFrame);
    }

    return () => {
      mounted = false;
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", releaseMovement);
      releaseMovement();
      clearInterval(interval);
      cancelAnimationFrame(frame);
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      stopTransport();
      update({ feedback: {}, pulses: {}, effects: [], recording: {}, beat: false });
    };
  }

  return {
    mount,
    getSnapshot: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getHeroSnapshot: () => heroView,
    subscribeHero(listener) {
      heroListeners.add(listener);
      return () => heroListeners.delete(listener);
    },
    toggleTransport, toggleAuto, clearNotes, setVolume, cycleSound, jumpTo,
    toggleStep, jump, pressDirection, releaseDirection,
  };
}
