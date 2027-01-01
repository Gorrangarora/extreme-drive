'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CornerDownLeft, Volume2, VolumeX } from 'lucide-react';
import { GameLogo } from './GameLogo';
import { useGameStore } from '../engine/store';
import { audioEngine } from '../engine/audio';
import { VEHICLES } from '../vehicles/catalog';
import { COMBAT_ARENAS, type CombatVariant } from '../combat/arenas';
import { RACE_TRACKS, type RaceTrackDefinition } from '../racing/tracks';

const Studio = dynamic(() => import('../components/Studio'), { ssr: false });
const rules: [CombatVariant, string][] = [
  ['ffa', 'Free for all'],
  ['team', 'Team battle'],
  ['last_car_standing', 'Last car standing'],
];

function Route({ track }: { track: RaceTrackDefinition }) {
  const xs = track.checkpoints.map((c) => c.x);
  const zs = track.checkpoints.map((c) => c.z);
  const x = Math.min(...xs),
    z = Math.min(...zs);
  const w = Math.max(...xs) - x,
    h = Math.max(...zs) - z;
  const scale = Math.min(300 / (w || 1), 188 / (h || 1));
  const points = track.checkpoints.map((p) =>
    w === 0
      ? [60 + ((p.z - z) * 300) / h, 145]
      : [210 + (p.x - x - w / 2) * scale, 145 + (p.z - z - h / 2) * scale],
  );
  const last = points[points.length - 1];
  return (
    <svg viewBox="0 0 420 290" className="event-route" role="img" aria-label={track.name + ' route'}>
      <defs>
        <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="10" cy="10" r="1" fill="#a8aaa5" />
        </pattern>
      </defs>
      <rect width="420" height="290" fill="url(#dots)" />
      <g transform="rotate(-13 210 145) skewX(-14) translate(32 0)">
        <path
          d={'M' + points.map((p) => p.join(' ')).join('L') + (track.isCircuit ? 'Z' : '')}
          stroke="currentColor"
          strokeWidth="7"
          strokeLinejoin="round"
          fill="none"
        />
        {!track.isCircuit && <circle cx={last[0]} cy={last[1]} r="8" />}
        <circle
          cx={points[0][0]}
          cy={points[0][1]}
          r="10"
          fill="var(--signal)"
          stroke="var(--paper)"
          strokeWidth="3"
        />
      </g>
    </svg>
  );
}

export function MainMenu() {
  const page = useGameStore((s) => s.menuPage);
  const setPage = useGameStore((s) => s.setMenuPage);
  const screen = useGameStore((s) => s.setScreen);
  const launch = useGameStore((s) => s.startMode);
  const carId = useGameStore((s) => s.selectedVehicleId);
  const selectCar = useGameStore((s) => s.selectVehicle);
  const user = useGameStore((s) => s.user);
  const muted = useGameStore((s) => s.muted);
  const modal = useGameStore((s) => s.controllerModalOpen);
  const getState = useGameStore.getState;
  const [trackIndex, setTrack] = useState(() =>
    Math.max(
      0,
      RACE_TRACKS.findIndex((t) => t.id === getState().selectedTrackId),
    ),
  );
  const [arenaIndex, setArena] = useState(() =>
    Math.max(
      0,
      COMBAT_ARENAS.findIndex((a) => a.id === getState().selectedArenaId),
    ),
  );
  const [rule, setRule] = useState(() => getState().combatVariant);
  const [focus, setFocus] = useState(0);
  const root = useRef<HTMLElement>(null);
  const carIndex = Math.max(
    0,
    VEHICLES.findIndex((v) => v.id === carId),
  );
  const track = RACE_TRACKS[trackIndex],
    arena = COMBAT_ARENAS[arenaIndex];
  const race = page === 'racing',
    event = race || page === 'arena';
  const entries: [string, () => void][] =
    page === 'home'
      ? [
          ['Drive', () => setPage('drive')],
          ['Garage', () => screen('garage')],
          ['Online', () => screen('multiplayer')],
          ['Driver', () => setPage('driver')],
          ['Settings', () => screen('settings')],
        ]
      : page === 'driver'
        ? [
            ['Profile', () => screen('profile')],
            ['Rankings', () => screen('leaderboards')],
            ['Pair phone', () => getState().setControllerModalOpen(true)],
          ]
        : [
            ['Free Drive', () => launch('open_world')],
            ['Jeep Drive', () => {
              selectCar('jeep-expedition');
              launch('open_world');
            }],
            ['Racing', () => setPage('racing')],
            ['Arena', () => setPage('arena')],
          ];
  function back() {
    setFocus(0);
    setPage(event ? 'drive' : 'home');
  }
  function cycle(dir: number) {
    audioEngine.playUiClick();
    if (race) setTrack((i) => (i + dir + RACE_TRACKS.length) % RACE_TRACKS.length);
    else if (event) setArena((i) => (i + dir + COMBAT_ARENAS.length) % COMBAT_ARENAS.length);
    else {
      const owned = VEHICLES.filter((v) => getState().unlockedVehicles.includes(v.id));
      const current = owned.findIndex((v) => v.id === carId);
      if (owned.length) selectCar(owned[(current + dir + owned.length) % owned.length].id);
    }
  }
  function start() {
    audioEngine.resume();
    if (race) launch('racing', { trackId: track.id });
    else launch('combat', { arenaId: arena.id, combatVariant: rule });
  }

  useEffect(() => {
    if (modal) return;
    function action(key: string) {
      if (key === 'Escape') back();
      if (key === 'ArrowRight' || key === 'ArrowLeft') cycle(key === 'ArrowRight' ? 1 : -1);
      if (key === 'Enter') root.current?.querySelector<HTMLButtonElement>('[data-selected]')?.click();
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const dir = key === 'ArrowDown' ? 1 : -1;
        if (page === 'arena')
          setRule(
            (r) => rules[(rules.findIndex(([id]) => id === r) + dir + rules.length) % rules.length][0],
          );
        else if (!event) {
          const next = (focus + dir + entries.length) % entries.length;
          root.current?.querySelectorAll<HTMLButtonElement>('nav button')[next]?.focus();
        }
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key))
        return;
      e.preventDefault();
      if (!e.repeat) action(e.key);
    }
    window.addEventListener('keydown', onKey);
    let frame = 0;
    let last: string | undefined;
    function poll() {
      const pad = navigator.getGamepads?.()[0];
      const key =
        pad &&
        ([
          'Enter',
          'Escape',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
        ].find((k, i) => k && pad.buttons[i]?.pressed) ||
          '');
      if (key && last === '') action(key);
      last = key ?? undefined;
      frame = requestAnimationFrame(poll);
    }
    poll();
    return () => {
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(frame);
    };
  });

  const subject = race ? 'track' : event ? 'arena' : 'vehicle';
  const count = race ? RACE_TRACKS.length : COMBAT_ARENAS.length;
  const number = (n: number) => String(n).padStart(2, '0');
  const minutes = Math.round(track.timeOfDay * 60);
  const chooser = (
    <div className="ed-switch">
      <button aria-label={'Previous ' + subject} onClick={() => cycle(-1)}>
        <ArrowLeft />
      </button>
      <strong aria-live="polite">
        {event
          ? number((race ? trackIndex : arenaIndex) + 1) + ' / ' + number(count)
          : VEHICLES[carIndex].name}
      </strong>
      <button aria-label={'Next ' + subject} onClick={() => cycle(1)}>
        <ArrowRight />
      </button>
    </div>
  );

  return (
    <main className={'front-end ' + (event ? 'event-screen' : 'showroom')} ref={root}>
      <header>
        <GameLogo />
        {event ? (
          <span className="ed-label">{race ? 'Racing' : 'Arena'}</span>
        ) : (
          <div className="ed-account">
            <button
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              onClick={() => {
                audioEngine.resume();
                getState().setAudioSettings({ muted: !muted });
                audioEngine.syncVolumes();
              }}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            <button onClick={() => screen('profile')}>{user.username}</button>
          </div>
        )}
      </header>
      {event ? (
        <>
          <section className="event-details">
            <div>
              <div className="ed-label">{race ? track.category : 'Combat'}</div>
              <h1>{race ? track.name : arena.name}</h1>
              {race ? (
                <p>
                  {track.isCircuit ? track.laps + ' laps' : 'Point to point'} ·{' '}
                  {number(Math.floor(minutes / 60))}:{number(minutes % 60)} · {track.weatherPreset}
                </p>
              ) : (
                <p>{arena.description}</p>
              )}
            </div>
            {race ? (
              <Route track={track} />
            ) : (
              <nav aria-label="Arena rules">
                {rules.map(([id, label]) => (
                  <button key={id} aria-pressed={id === rule} onClick={() => setRule(id)}>
                    {label}
                  </button>
                ))}
              </nav>
            )}
          </section>
          <div className="ed-event-foot">
            <button
              onClick={() => {
                useGameStore.setState({
                  selectedTrackId: track.id,
                  selectedArenaId: arena.id,
                  combatVariant: rule,
                });
                screen('garage');
              }}
            >
              {VEHICLES[carIndex].name}
            </button>
            {chooser}
          </div>
          <footer>
            <button onClick={back}>Back to Drive</button>
            <button data-selected className="ed-primary" onClick={start}>
              {race ? 'Start race' : 'Enter arena'}
            </button>
          </footer>
        </>
      ) : (
        <>
          <div className="studio-view" aria-hidden="true">
            <Studio />
          </div>
          <nav key={page} aria-label={page}>
            {entries.map(([label, fn], i) => (
              <button
                key={label}
                data-selected={focus === i ? true : undefined}
                onMouseEnter={() => setFocus(i)}
                onFocus={() => setFocus(i)}
                onClick={() => {
                  audioEngine.resume();
                  audioEngine.playUiClick();
                  setFocus(0);
                  fn();
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <footer>
            {page === 'home' ? (
              <button
                className="ed-select"
                onClick={() =>
                  root.current?.querySelector<HTMLButtonElement>('nav [data-selected]')?.click()
                }
              >
                <CornerDownLeft /> Select
              </button>
            ) : (
              <button onClick={back}>← Back</button>
            )}
            {chooser}
          </footer>
        </>
      )}
    </main>
  );
}
