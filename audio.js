(() => {
  "use strict";

  const bpm = 112;
  const stepsPerBar = 8;
  const sections = [
    { name: "ВСТУПЛЕНИЕ", bars: 4, cutoff: 1800, echo: 0.14 },
    { name: "РАЗВИТИЕ", bars: 4, cutoff: 3200, echo: 0.10 },
    { name: "ПИК", bars: 4, cutoff: 5400, echo: 0.08 },
    { name: "ФИНАЛ", bars: 4, cutoff: 1500, echo: 0.17 },
  ];

  // Eight eighth notes per bar. Zero is a rest; pitched voices use D minor pentatonic.
  const score = [
    // Introduction: the same contour grows out of a pedal D.
    { bass: [38, 0, 0, 0, 0, 0, 0, 0], melody: [0, 0, 62, 0, 65, 0, 0, 0], drums: [0, 0, 0, 0, 0, 0, 0, 0] },
    { bass: [38, 0, 0, 0, 45, 0, 0, 0], melody: [0, 0, 67, 0, 65, 0, 62, 0], drums: [36, 0, 0, 0, 0, 0, 42, 0] },
    { bass: [43, 0, 0, 0, 0, 0, 0, 0], melody: [0, 0, 65, 0, 67, 0, 69, 0], drums: [36, 0, 42, 0, 0, 0, 42, 0] },
    { bass: [36, 0, 0, 0, 45, 0, 0, 0], melody: [72, 0, 0, 69, 67, 0, 0, 65], drums: [36, 0, 42, 0, 38, 0, 42, 42] },
    // Development: syncopated answers and a longer bass movement.
    { bass: [38, 0, 45, 0, 38, 0, 0, 48], melody: [62, 0, 65, 67, 0, 69, 0, 0], drums: [36, 0, 38, 42, 36, 0, 38, 42] },
    { bass: [41, 0, 0, 48, 41, 0, 48, 0], melody: [0, 72, 0, 69, 0, 65, 67, 0], drums: [36, 42, 38, 0, 42, 36, 38, 0] },
    { bass: [43, 0, 50, 0, 43, 0, 0, 48], melody: [67, 0, 69, 72, 0, 74, 0, 72], drums: [36, 0, 38, 42, 36, 42, 38, 0] },
    { bass: [36, 0, 43, 0, 45, 0, 45, 0], melody: [0, 69, 0, 67, 65, 0, 67, 69], drums: [36, 42, 38, 0, 36, 0, 38, 38] },
    // Peak: the motif jumps up an octave, supported by a denser drum pattern.
    { bass: [38, 45, 0, 50, 38, 0, 45, 48], melody: [74, 0, 77, 79, 0, 81, 0, 79], drums: [36, 42, 38, 42, 36, 42, 38, 42] },
    { bass: [41, 48, 0, 53, 41, 0, 48, 45], melody: [77, 0, 81, 0, 84, 0, 81, 77], drums: [36, 42, 38, 36, 42, 36, 38, 42] },
    { bass: [43, 50, 0, 55, 43, 0, 50, 48], melody: [79, 0, 81, 84, 0, 86, 0, 84], drums: [36, 42, 38, 42, 36, 36, 38, 42] },
    { bass: [36, 43, 0, 48, 45, 0, 45, 0], melody: [81, 84, 81, 79, 0, 77, 79, 0], drums: [36, 42, 38, 42, 36, 42, 38, 38] },
    // Ending: the melody falls back to D and leaves space before the restart.
    { bass: [41, 0, 0, 0, 48, 0, 0, 0], melody: [77, 0, 0, 72, 0, 69, 0, 0], drums: [36, 0, 38, 0, 0, 0, 42, 0] },
    { bass: [43, 0, 0, 0, 0, 0, 0, 0], melody: [67, 0, 0, 69, 0, 65, 0, 0], drums: [36, 0, 0, 0, 0, 0, 42, 0] },
    { bass: [36, 0, 0, 0, 45, 0, 0, 0], melody: [72, 0, 0, 67, 0, 65, 0, 0], drums: [0, 0, 0, 0, 0, 0, 0, 0] },
    { bass: [38, 0, 0, 0, 0, 0, 0, 0], melody: [62, 0, 0, 0, 0, 0, 0, 0], drums: [0, 0, 0, 0, 0, 0, 0, 0] },
  ];

  const lanes = ["bass", "melody", "drums"];
  const stepSeconds = 60 / bpm / 2;
  const floor = 0.00015;
  const active = new Set();

  let context;
  let master;
  let brightness;
  let echoGain;
  let melodyBus;
  let drumBus;
  let noise;
  let volume = 0.72;
  let currentSection = 0;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const wrap = (value, length) => ((Math.floor(value) % length) + length) % length;
  const frequency = midi => 440 * 2 ** ((midi - 69) / 12);

  function sectionIndex(bar) {
    let position = wrap(bar, score.length);
    for (let index = 0; index < sections.length; index += 1) {
      if (position < sections[index].bars) return index;
      position -= sections[index].bars;
    }
    return 0;
  }

  function stepNotes(step, bar) {
    const measure = score[wrap(bar, score.length)];
    const beat = wrap(step, stepsPerBar);
    return lanes
      .filter(lane => measure[lane][beat])
      .map(lane => ({ lane, midi: measure[lane][beat] }));
  }

  function configureAudio() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    context = new Context();

    master = context.createGain();
    master.gain.value = volume * 0.82;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.knee.value = 17;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.18;
    master.connect(compressor).connect(context.destination);

    brightness = context.createBiquadFilter();
    brightness.type = "lowpass";
    brightness.frequency.value = sections[currentSection].cutoff;
    brightness.Q.value = 0.45;
    brightness.connect(master);

    drumBus = context.createGain();
    drumBus.connect(master);
    melodyBus = context.createGain();
    melodyBus.connect(brightness);
    const delay = context.createDelay(1);
    delay.delayTime.value = stepSeconds * 1.5;
    const feedback = context.createGain();
    feedback.gain.value = 0.17;
    echoGain = context.createGain();
    echoGain.gain.value = sections[currentSection].echo;
    melodyBus.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(echoGain).connect(brightness);

    noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.25), context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
  }

  async function unlock() {
    try {
      if (!context) configureAudio();
      if (context && context.state !== "running") await context.resume();
    } catch {
      // The game can still collect notes when the browser doesn't allow audio.
    }
  }

  function time() {
    return context?.state === "running" ? context.currentTime : null;
  }

  function setVolume(value) {
    if (!Number.isFinite(value)) return;
    volume = clamp(value, 0, 1);
    if (context) {
      const now = context.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(volume * 0.82, now, 0.045);
    }
  }

  function setSection(index) {
    if (!sections[index] || currentSection === index) return;
    currentSection = index;
    if (!context) return;
    const now = context.currentTime;
    brightness.frequency.cancelScheduledValues(now);
    echoGain.gain.cancelScheduledValues(now);
    brightness.frequency.setTargetAtTime(sections[index].cutoff, now, 0.28);
    echoGain.gain.setTargetAtTime(sections[index].echo, now, 0.32);
  }

  function envelope(output, start, attack, decay, end, level, sustain = 0.28) {
    const gain = context.createGain();
    gain.connect(output);
    gain.gain.setValueAtTime(floor, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(level, floor), start + attack);
    gain.gain.exponentialRampToValueAtTime(Math.max(level * sustain, floor), start + decay);
    gain.gain.exponentialRampToValueAtTime(floor, end);
    return gain;
  }

  function oscillator(type, hz, gain, level = 1) {
    const source = context.createOscillator();
    source.type = type;
    source.frequency.value = hz;
    if (level === 1) {
      source.connect(gain);
    } else {
      const mix = context.createGain();
      mix.gain.value = level;
      source.connect(mix).connect(gain);
    }
    return source;
  }

  function filteredNoise(type, hz, output) {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    source.buffer = noise;
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = 0.7;
    source.connect(filter).connect(output);
    return source;
  }

  function schedule(gain, sources, start, end) {
    const voice = { gain, sources, start };
    active.add(voice);
    let pending = sources.length;
    for (const source of sources) {
      source.onended = () => {
        source.disconnect();
        pending -= 1;
        if (pending === 0) {
          gain.disconnect();
          active.delete(voice);
        }
      };
      source.start(start);
      source.stop(end);
    }
  }

  function playBass(midi, start, velocity) {
    const hz = frequency(midi);
    const end = start + 0.30;
    const gain = envelope(brightness, start, 0.009, 0.11, end, 0.23 * velocity, 0.58);
    schedule(gain, [
      oscillator("triangle", hz, gain),
      oscillator("sine", hz / 2, gain, 0.32),
    ], start, end);
  }

  function playMelody(midi, start, velocity) {
    const hz = frequency(midi);
    const end = start + 0.34;
    const gain = envelope(melodyBus, start, 0.006, 0.085, end, 0.17 * velocity, 0.39);
    schedule(gain, [
      oscillator("triangle", hz, gain),
      oscillator("sine", hz * 2, gain, 0.24),
      oscillator("sine", hz * 3, gain, 0.075),
    ], start, end);
  }

  function playDrum(midi, start, velocity) {
    if (midi === 36) {
      const end = start + 0.22;
      const gain = envelope(drumBus, start, 0.005, 0.073, end, 0.40 * velocity);
      const source = oscillator("sine", 131, gain);
      source.frequency.setValueAtTime(131, start);
      source.frequency.exponentialRampToValueAtTime(48, start + 0.061);
      schedule(gain, [source], start, end);
      return;
    }
    if (midi === 38 || midi === 42) {
      const isHat = midi === 42;
      const end = start + (isHat ? 0.085 : 0.18);
      const gain = envelope(drumBus, start, 0.004, 0.035, end, (isHat ? 0.10 : 0.28) * velocity, 0.22);
      const sources = [filteredNoise(isHat ? "highpass" : "bandpass", isHat ? 6700 : 1850, gain)];
      if (!isHat) sources.push(oscillator("triangle", 178, gain, 0.27));
      schedule(gain, sources, start, end);
      return;
    }
    const hz = frequency(midi);
    const end = start + 0.16;
    const gain = envelope(drumBus, start, 0.004, 0.037, end, 0.26 * velocity, 0.29);
    const source = oscillator("triangle", hz, gain);
    source.frequency.setValueAtTime(hz * 1.25, start);
    source.frequency.exponentialRampToValueAtTime(hz, start + 0.034);
    schedule(gain, [source, oscillator("sine", hz * 1.99, gain, 0.22)], start, end);
  }

  function hit(lane, midi, options = {}) {
    const now = time();
    if (now === null || !lanes.includes(lane)) return;
    const start = Number.isFinite(options.time) ? Math.max(now, options.time) : now;
    const velocity = Number.isFinite(options.velocity) ? clamp(options.velocity, 0, 1) : 0.88;
    if (velocity === 0) return;
    const defaultMidi = { bass: 38, melody: 62, drums: 36 };
    const note = Number.isFinite(midi) ? clamp(midi, 24, 94) : defaultMidi[lane];
    if (lane === "bass") playBass(note, start, velocity);
    else if (lane === "melody") playMelody(note, start, velocity);
    else playDrum(note, start, velocity);
  }

  function playStep(notes, options = {}) {
    const now = time();
    if (now === null) return;
    if (options.sectionIndex !== undefined) setSection(options.sectionIndex);
    const start = Number.isFinite(options.time) ? Math.max(now, options.time) : now;
    const intensity = Number.isFinite(options.intensity) ? clamp(options.intensity, 0, 1) : 1;
    for (const note of notes) {
      hit(note.lane, note.midi, { time: start, velocity: note.velocity ?? 0.68 * intensity });
    }
  }

  function stop() {
    if (!context || context.state === "closed") return;
    const now = context.currentTime;
    for (const voice of active) {
      const gain = voice.gain.gain;
      const isPending = voice.start > now;
      if (isPending) {
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(floor, now);
      } else {
        if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
        else gain.cancelScheduledValues(now);
        gain.setTargetAtTime(floor, now, 0.012);
      }
      for (const source of voice.sources) source.stop(now + (isPending ? 0 : 0.045));
    }
  }

  window.SkokAudio = { unlock, hit, stepNotes, sections, sectionIndex, bpm, setVolume, setSection, playStep, time, stop };
})();
