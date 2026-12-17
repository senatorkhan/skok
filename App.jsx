import React, { useEffect, useRef, useSyncExternalStore } from "react";
import { bpm, sections, sectionIndex, stepNotes } from "./audio.js";
import { creatures, laneOptions, lanes, platforms, soundName, sparkDirections, steps, world } from "./game.js";
import bassImage from "./assets/bass.svg";
import drumsImage from "./assets/drums.svg";
import heroImage from "./assets/hero.svg";
import melodyImage from "./assets/melody.svg";
import platformImage from "./assets/platform.svg";

const creatureImages = { drums: drumsImage, bass: bassImage, melody: melodyImage };

function position(x, y, width, height) {
  return {
    left: `${x / world.width * 100}%`,
    top: `${y / world.height * 100}%`,
    width: width === undefined ? undefined : `${width / world.width * 100}%`,
    height: height === undefined ? undefined : `${height / world.height * 100}%`,
  };
}

function Hero({ game }) {
  const { x, y, grounded, rising, facing } = useSyncExternalStore(game.subscribeHero, game.getHeroSnapshot);
  const motionClass = grounded ? "" : rising ? " is-airborne is-rising" : " is-airborne is-falling";

  return (
    <img
      className={`hero${motionClass}`}
      id="hero"
      src={heroImage}
      alt="Лис, которым ты управляешь"
      draggable={false}
      style={{ ...position(x, y, 82, 108), "--facing": facing }}
    />
  );
}

function SoundEffects({ effects }) {
  return (
    <div id="sound-effects" aria-hidden="true">
      {effects.map(({ id, type, lane, midi, x, y }) => type === "burst" ? (
        <span key={id} className="impact-burst" data-lane={lane} style={position(x, y)}>
          {sparkDirections.map(([dx, dy]) => <i key={dx} style={{ "--dx": `${dx}px`, "--dy": `${dy}px` }} />)}
        </span>
      ) : (
        <span key={id} className={type === "preview" ? "sound-pop is-preview" : "sound-pop"} data-lane={lane} style={position(x, y)}>
          {soundName(lane, midi)}
        </span>
      ))}
    </div>
  );
}

function Stage({ game, state, stageRef, focusStage }) {
  const [startPlatform] = platforms;

  return (
    <section
      ref={stageRef}
      className={state.beat ? "stage beat-flash" : "stage"}
      id="stage"
      tabIndex={-1}
      aria-label="Игровая сцена"
      aria-describedby="stage-hint"
      data-playing={state.playing}
      onPointerDown={(event) => {
        if (!event.target.closest("button")) focusStage();
      }}
    >
      <div className="ambience" aria-hidden="true">
        <span className="cloud" />
        <span className="cloud" />
        <span className="cloud" />
        <span className="air-wave" />
      </div>
      <p className="stage-hint" id="stage-hint">
        <span><strong>Ты управляешь лисом.</strong> Прыгни на зверька, чтобы записать его звук.</span>
        <span>Нажми на зверька, чтобы сменить и услышать звук.</span>
      </p>
      <svg className="trail" viewBox={`0 0 ${world.width} ${world.height}`} preserveAspectRatio="none" aria-hidden="true">
        <path id="jump-trail" d={state.trail} fill="none" stroke="#1b1645" strokeWidth="4" strokeLinecap="round" strokeDasharray="4 13" opacity=".55" />
      </svg>
      <div id="platforms" aria-hidden="true">
        {platforms.map(({ x, y, width }) => (
          <img key={x} className="platform" src={platformImage} alt="" draggable={false} style={position(x, y - 10, width, 95)} />
        ))}
      </div>
      <span className="start-marker" style={position(startPlatform.x + startPlatform.width / 2, startPlatform.y + 40)}>
        Старт
      </span>
      {Object.entries(creatures).map(([lane, { x, y, width, height }]) => {
        const name = soundName(lane, state.sounds[lane]);
        const classes = ["creature", state.feedback[lane], state.pulses[lane] && "is-sounding"];

        return (
          <button
            key={lane}
            type="button"
            className={classes.filter(Boolean).join(" ")}
            id={lane}
            data-lane={lane}
            aria-label={`Переключить звук ${laneOptions[lane]}, сейчас ${name}`}
            title={`Выбран звук ${name}. Нажми, чтобы сменить`}
            style={position(x, y, width, height)}
            onClick={(event) => {
              if (event.detail > 0) focusStage();
              game.cycleSound(lane);
            }}
          >
            <img src={creatureImages[lane]} alt="" draggable={false} />
            <span className="creature-note" aria-hidden="true">{name}</span>
          </button>
        );
      })}
      <Hero game={game} />
      <SoundEffects effects={state.effects} />
    </section>
  );
}

function TouchControls({ game }) {
  return (
    <div className="touch-controls" aria-label="Управление движением">
      {[["left", "←", "Двигаться влево"], ["right", "→", "Двигаться вправо"]].map(([direction, icon, label]) => {
        const release = (event) => game.releaseDirection(direction, event.pointerId);

        return (
          <button
            key={direction}
            type="button"
            data-move={direction}
            aria-label={label}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              game.pressDirection(direction, event.pointerId);
            }}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={release}
          >
            {icon}
          </button>
        );
      })}
      <button type="button" data-move="jump" onClick={() => game.jump()}>Прыжок</button>
    </div>
  );
}

function Score({ game, state, focusStage }) {
  const bar = state.active?.bar ?? 0;
  const currentStep = state.active?.step ?? -1;
  const currentSection = sectionIndex(bar);
  const notesByStep = Array.from({ length: steps }, (_, index) => state.auto ? stepNotes(index, bar) : []);

  return (
    <section className="score" aria-label="Восьмишаговый секвенсор">
      <div className="score-top">
        <p className="mode-info" id="mode-info">{state.auto ? "Автокомпозиция" : "Свободная игра"}</p>
        <ol className="section-list" id="section-list" aria-label="Части автокомпозиции" hidden={!state.auto}>
          {sections.map(({ name }, index) => (
            <li key={name} className="section-name" aria-current={index === currentSection ? "step" : undefined}>{name}</li>
          ))}
        </ol>
        <span className="tempo" id="tempo">{bpm} BPM</span>
      </div>
      <div className="sequencer" id="sequencer">
        {Object.entries(lanes).map(([lane, caption]) => (
          <div className="lane-row" data-lane={lane} key={lane}>
            <button
              type="button"
              className="lane-label"
              aria-label={`Прыгнуть к персонажу: ${caption}`}
              title="Прыгнуть к персонажу"
              onClick={(event) => {
                if (event.detail > 0) focusStage();
                game.jumpTo(lane);
              }}
            >
              {caption}
            </button>
            {state.live[lane].map((note, index) => {
              const automatic = notesByStep[index].find((event) => event.lane === lane)?.midi;
              const audible = note ?? automatic;
              const label = `${caption}, шаг ${index + 1}`;
              const isLive = note !== null;
              const isAuto = !isLive && automatic !== undefined;
              const name = audible === undefined ? "" : soundName(lane, audible);
              const source = isLive ? "твоя нота" : "нота из автокомпозиции";
              const action = isLive ? "Убрать свою ноту" : isAuto ? "Заменить на выбранный звук" : "Добавить выбранный звук";
              const classes = [
                "step",
                isAuto && "is-auto",
                isLive && "is-live",
                index === currentStep && "is-current",
                state.recording[lane] === index && "is-recorded",
              ];

              return (
                <button
                  type="button"
                  key={index}
                  className={classes.filter(Boolean).join(" ")}
                  data-lane={lane}
                  aria-pressed={isLive}
                  aria-label={name ? `${label}, ${name}, ${source}` : `${label}, пауза`}
                  title={action}
                  onClick={() => game.toggleStep(lane, index)}
                >
                  {name}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <ul className="score-key" aria-label="Обозначения в секвенсоре">
        <li><span className="score-swatch" aria-hidden="true" />Пауза</li>
        <li><span className="score-swatch is-live" aria-hidden="true" />Твоя нота</li>
        {state.auto && <li><span className="score-swatch is-auto" aria-hidden="true" />Нота из «Авто»</li>}
      </ul>
      <div className="bottomline">
        <p className="keyboard-hint"><kbd>←</kbd> <kbd>→</kbd> движение · <kbd>Пробел</kbd> прыжок · <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> или название дорожки — прыжок к персонажу</p>
        <p id="status" className="sr-only" role="status">{state.status}</p>
        <label className="volume-control">
          Громкость <input id="volume" type="range" min="0" max="100" value={state.volume} onChange={(event) => game.setVolume(event.currentTarget.valueAsNumber)} />
        </label>
      </div>
    </section>
  );
}

export default function App({ game }) {
  const state = useSyncExternalStore(game.subscribe, game.getSnapshot);
  const stageRef = useRef(null);
  const focusStage = () => stageRef.current?.focus({ preventScroll: true });

  useEffect(() => game.mount(), [game]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1 className="wordmark">СКОК!</h1>
          <p className="capline">Музыкальный платформер</p>
        </div>
        <div className="toolbar" aria-label="Управление музыкой">
          <button type="button" className="transport" id="transport" aria-label={state.playing ? "Остановить музыку" : "Запустить музыку"} onClick={() => game.toggleTransport()}>
            <span aria-hidden="true" id="transport-icon">{state.playing ? "■" : "▶"}</span>
            <span id="transport-label">{state.playing ? "Стоп" : "Пуск"}</span>
          </button>
          <button type="button" className="auto-button" id="auto" aria-pressed={state.auto} aria-label="Авто, режим композиции" onClick={() => game.toggleAuto()}>Авто</button>
          <button type="button" className="clear-button" id="clear" aria-label="Очистить свои ноты" onClick={() => game.clearNotes()}>Очистить</button>
        </div>
      </header>
      <Stage game={game} state={state} stageRef={stageRef} focusStage={focusStage} />
      <TouchControls game={game} />
      <Score game={game} state={state} focusStage={focusStage} />
    </main>
  );
}
