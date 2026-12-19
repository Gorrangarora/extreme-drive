'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Globe,
  Lock,
  RefreshCw,
  Swords,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useGameStore } from '../engine/store';
import {
  multiplayerClient,
  type PublicRoomSummary,
  getMultiplayerBaseUrl,
  isMultiplayerConfigured,
} from '../multiplayer/colyseusClient';
import { RACE_TRACKS } from '../racing/tracks';
import { COMBAT_ARENAS, type CombatVariant } from '../combat/arenas';

export function MultiplayerLobby() {
  const setScreen = useGameStore((s) => s.setScreen);
  const startMode = useGameStore((s) => s.startMode);

  const [serverOnline, setServerOnline] = useState(false);
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [roomKind, setRoomKind] = useState<'race_room' | 'combat_room' | 'open_world_room'>('race_room');
  const [trackId, setTrackId] = useState(RACE_TRACKS[0].id);
  const [arenaId, setArenaId] = useState(COMBAT_ARENAS[0].id);
  const [combatVariant, setCombatVariant] = useState<CombatVariant>('ffa');
  const [isPrivate, setIsPrivate] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const refreshRooms = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const res = await multiplayerClient.fetchPublicRooms();
    setServerOnline(res.online);
    setRooms(res.rooms);
    if (!res.online && res.error) {
      setErrorMsg(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    multiplayerClient.fetchPublicRooms().then((res) => {
      if (!active) return;
      setServerOnline(res.online);
      setRooms(res.rooms);
      if (!res.online && res.error) {
        setErrorMsg(res.error);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCreateOrJoin = async (action: 'create' | 'joinOrCreate', targetRoomId?: string) => {
    setErrorMsg(null);
    setStatusMsg('Connecting to Colyseus multiplayer server...');
    try {
      const options: Record<string, unknown> = {
        isPrivate,
        roomName:
          roomName.trim() ||
          (roomKind === 'race_room'
            ? 'Apex Online Race'
            : roomKind === 'combat_room'
              ? 'Smash & Crash Arena'
              : 'Global Free Drive'),
      };
      if (roomKind === 'race_room') options.trackId = trackId;
      if (roomKind === 'combat_room') {
        options.arenaId = arenaId;
        options.variant = combatVariant;
      }

      const room = await multiplayerClient.createOrJoinRoom({
        roomType: roomKind,
        action: targetRoomId ? 'joinById' : action,
        roomId: targetRoomId,
        options,
      });

      const state = room.state as { roomCode?: string };
      const code = state?.roomCode || '';

      if (roomKind === 'race_room') {
        multiplayerClient.sendReady(true);
        startMode('racing', {
          trackId,
          multiplayer: true,
          roomId: room.roomId,
          roomCode: code,
        });
      } else if (roomKind === 'combat_room') {
        multiplayerClient.sendReady(true);
        startMode('combat', {
          arenaId,
          combatVariant,
          multiplayer: true,
          roomId: room.roomId,
          roomCode: code,
        });
      } else {
        startMode('open_world', {
          multiplayer: true,
          roomId: room.roomId,
          roomCode: code || 'OPEN',
        });
      }
    } catch (err) {
      setErrorMsg((err as Error).message || 'Failed to connect to multiplayer room.');
      setStatusMsg(null);
    }
  };

  const handleJoinByCode = async () => {
    if (!inviteCode.trim()) return;
    setErrorMsg(null);
    try {
      const roomSummary = await multiplayerClient.joinRoomByCode(inviteCode);
      const kind =
        roomSummary.name === 'combat_room'
          ? 'combat_room'
          : roomSummary.name === 'open_world_room'
            ? 'open_world_room'
            : 'race_room';
      const room = await multiplayerClient.createOrJoinRoom({
        roomType: kind,
        action: 'joinById',
        roomId: roomSummary.roomId,
      });
      const code = roomSummary.metadata.roomCode || inviteCode.toUpperCase();
      if (kind === 'race_room') {
        multiplayerClient.sendReady(true);
        startMode('racing', {
          trackId: roomSummary.metadata.trackId || RACE_TRACKS[0].id,
          multiplayer: true,
          roomId: room.roomId,
          roomCode: code,
        });
      } else if (kind === 'combat_room') {
        multiplayerClient.sendReady(true);
        startMode('combat', {
          arenaId: roomSummary.metadata.arenaId || COMBAT_ARENAS[0].id,
          combatVariant: (roomSummary.metadata.variant as CombatVariant) || 'ffa',
          multiplayer: true,
          roomId: room.roomId,
          roomCode: code,
        });
      } else {
        startMode('open_world', { multiplayer: true, roomId: room.roomId });
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-slate-950 text-white p-6 overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setScreen('menu')}
              className="flex items-center gap-2 rounded-xl bg-slate-900 border border-slate-700 px-4 py-2 text-sm font-bold hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4 text-cyan-400" /> Back
            </button>
            <div>
              <h1 className="text-2xl font-black uppercase tracking-wider">Online Multiplayer</h1>
              <p className="text-xs text-slate-400">
                Real-time authoritative Colyseus WebSockets •{' '}
                {isMultiplayerConfigured() ? getMultiplayerBaseUrl() : 'Standalone Web Mode'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold border ${
                serverOnline
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-red-500/15 border-red-500/40 text-red-300'
              }`}
            >
              {serverOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {serverOnline ? 'SERVER ONLINE' : 'SERVER OFFLINE'}
            </div>
            <button
              onClick={refreshRooms}
              className="flex items-center gap-1.5 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 p-4 text-sm text-amber-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-bold">Multiplayer Connection Status</div>
              <div className="mt-1 text-xs text-amber-300/90">{errorMsg}</div>
              {isMultiplayerConfigured() && (
                <div className="mt-2 text-xs text-slate-300">
                  To start the local persistent Colyseus server, run:{' '}
                  <code className="rounded bg-slate-900 px-2 py-0.5 text-cyan-300">npm run server:dev</code>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => startMode('open_world')}
                className="rounded-lg bg-cyan-600 px-3 py-2 text-xs font-black uppercase text-white hover:bg-cyan-500"
              >
                Play Open World
              </button>
              <button
                onClick={() => startMode('racing', { trackId })}
                className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-black uppercase text-white hover:bg-emerald-500"
              >
                Race vs AI
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="rounded-xl bg-cyan-500/15 border border-cyan-500/40 p-3 text-sm text-cyan-200">
            {statusMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Host / Matchmake Room */}
          <div className="lg:col-span-5 rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-4">
            <h2 className="text-lg font-black uppercase tracking-wide text-cyan-400">
              Create or Matchmake
            </h2>

            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => setRoomKind('race_room')}
                className={`rounded-xl p-2.5 text-xs font-bold flex flex-col items-center gap-1 border ${
                  roomKind === 'race_room'
                    ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                    : 'bg-slate-950 text-slate-300 border-slate-800'
                }`}
              >
                <Trophy className="h-4 w-4" /> Racing
              </button>
              <button
                onClick={() => setRoomKind('combat_room')}
                className={`rounded-xl p-2.5 text-xs font-bold flex flex-col items-center gap-1 border ${
                  roomKind === 'combat_room'
                    ? 'bg-orange-500 text-slate-950 border-orange-400'
                    : 'bg-slate-950 text-slate-300 border-slate-800'
                }`}
              >
                <Swords className="h-4 w-4" /> Combat
              </button>
              <button
                onClick={() => setRoomKind('open_world_room')}
                className={`rounded-xl p-2.5 text-xs font-bold flex flex-col items-center gap-1 border ${
                  roomKind === 'open_world_room'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-slate-950 text-slate-300 border-slate-800'
                }`}
              >
                <Globe className="h-4 w-4" /> Open World
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-400 uppercase block mb-1">
                Room Name
              </label>
              <input
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="e.g. Friday Night Drift"
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm focus:border-cyan-400 focus:outline-none"
              />
            </div>

            {roomKind === 'race_room' && (
              <div>
                <label className="text-xs font-bold text-slate-400 uppercase block mb-1">
                  Track Selection
                </label>
                <select
                  value={trackId}
                  onChange={(e) => setTrackId(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                >
                  {RACE_TRACKS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.category.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {roomKind === 'combat_room' && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-400 uppercase block mb-1">
                    Arena
                  </label>
                  <select
                    value={arenaId}
                    onChange={(e) => setArenaId(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                  >
                    {COMBAT_ARENAS.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-400 uppercase block mb-1">
                    Combat Rules
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'ffa', label: 'Free-For-All' },
                        { id: 'team', label: 'Team Battle' },
                        { id: 'last_car_standing', label: 'Last Standing' },
                      ] as const
                    ).map((v) => (
                      <button
                        key={v.id}
                        onClick={() => setCombatVariant(v.id)}
                        className={`rounded-lg py-2 px-1 text-[11px] font-bold ${
                          combatVariant === v.id
                            ? 'bg-orange-500 text-slate-950'
                            : 'bg-slate-950 text-slate-300 border border-slate-800'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="rounded border-slate-600"
              />
              <Lock className="h-3.5 w-3.5 text-amber-400" /> Private Room (Invite Code Only)
            </label>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                disabled={!serverOnline}
                onClick={() => handleCreateOrJoin('joinOrCreate')}
                className="rounded-xl bg-cyan-500 py-3 text-sm font-black text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
              >
                Quick Match
              </button>
              <button
                disabled={!serverOnline}
                onClick={() => handleCreateOrJoin('create')}
                className="rounded-xl bg-slate-800 border border-slate-700 py-3 text-sm font-bold hover:bg-slate-700 disabled:opacity-40"
              >
                Host Room
              </button>
            </div>

            {/* Join by Invite Code */}
            <div className="border-t border-slate-800 pt-4">
              <label className="text-xs font-bold text-slate-400 uppercase block mb-1.5">
                Join Private Room by Invite Code
              </label>
              <div className="flex gap-2">
                <input
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="6-CHAR CODE"
                  maxLength={8}
                  className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 font-mono text-sm uppercase tracking-widest"
                />
                <button
                  disabled={!serverOnline || !inviteCode.trim()}
                  onClick={handleJoinByCode}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-black text-slate-950 disabled:opacity-40"
                >
                  Join
                </button>
              </div>
            </div>
          </div>

          {/* Right: Live Active Public Rooms */}
          <div className="lg:col-span-7 rounded-2xl bg-slate-900/90 border border-slate-800 p-5 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-black uppercase tracking-wide text-white flex items-center gap-2">
                <Users className="h-5 w-5 text-cyan-400" /> Active Public Rooms
              </h2>
              <span className="text-xs text-slate-400">{rooms.length} live rooms</span>
            </div>

            {rooms.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-10 text-center text-slate-400">
                <p className="font-semibold text-slate-300">No active public rooms right now.</p>
                <p className="mt-1 text-xs max-w-sm">
                  Create a room on the left to host a race or combat arena, or share your invite code with friends.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 overflow-y-auto">
                {rooms.map((rm) => (
                  <div
                    key={rm.roomId}
                    className="flex items-center justify-between rounded-xl bg-slate-950 border border-slate-800 p-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-cyan-300">
                          {rm.metadata.mode || rm.name}
                        </span>
                        <span className="font-bold text-sm">
                          {rm.metadata.roomName || rm.name}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-400 flex items-center gap-3">
                        <span>
                          Players: {rm.clients}/{rm.maxClients}
                        </span>
                        {rm.metadata.roomCode && (
                          <span className="flex items-center gap-1 font-mono text-amber-300">
                            Code: {rm.metadata.roomCode}
                            <Copy className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => handleCreateOrJoin('joinOrCreate', rm.roomId)}
                      className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-cyan-400"
                    >
                      Join Room
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
