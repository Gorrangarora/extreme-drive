import 'dotenv/config';
import cors from 'cors';
import { defineServer, defineRoom, matchMaker } from 'colyseus';
import { RaceRoom } from './rooms/RaceRoom.js';
import { CombatRoom } from './rooms/CombatRoom.js';
import { OpenWorldRoom } from './rooms/OpenWorldRoom.js';
import { ControllerRoom } from './rooms/ControllerRoom.js';

function isPrivateLanOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname;
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host)
    );
  } catch {
    return false;
  }
}

const port = Number(process.env.PORT || 2567);
const rawOrigins = process.env.ALLOWED_ORIGINS || 'http://localhost:3000';
const allowedOrigins = rawOrigins
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const server = defineServer({
  rooms: {
    race_room: defineRoom(RaceRoom).filterBy(['trackId', 'isPrivate', 'roomCode']),
    combat_room: defineRoom(CombatRoom).filterBy(['arenaId', 'variant', 'isPrivate', 'roomCode']),
    open_world_room: defineRoom(OpenWorldRoom),
    controller_room: defineRoom(ControllerRoom).filterBy(['pairCode']),
  },
  express: (app) => {
    app.use(
      cors({
        origin: (origin, cb) => {
          if (
            !origin ||
            allowedOrigins.includes('*') ||
            allowedOrigins.includes(origin) ||
            isPrivateLanOrigin(origin)
          ) {
            cb(null, true);
          } else {
            cb(new Error('CORS origin not allowed'));
          }
        },
        credentials: true,
      })
    );

    app.get('/health', (_req: unknown, res: { json: (body: unknown) => void }) => {
      res.json({
        ok: true,
        service: 'extreme-drive-colyseus',
        uptimeSec: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    });

    app.get('/api/rooms', async (_req: unknown, res: { json: (body: unknown) => void; status: (code: number) => { json: (body: unknown) => void } }) => {
      try {
        const rooms = await matchMaker.query({ private: false });
        const publicRooms = rooms
          .filter((r) => !r.metadata?.isPrivate)
          .map((r) => ({
            roomId: r.roomId,
            name: r.name,
            clients: r.clients,
            maxClients: r.maxClients,
            metadata: r.metadata ?? {},
          }));
        res.json({ ok: true, rooms: publicRooms });
      } catch (err) {
        res.status(500).json({ ok: false, error: (err as Error).message, rooms: [] });
      }
    });

    app.get('/api/rooms/by-code/:code', async (req: { params: { code?: string } }, res: { json: (body: unknown) => void; status: (code: number) => { json: (body: unknown) => void } }) => {
      try {
        const code = String(req.params.code || '').trim().toUpperCase();
        if (!code) {
          res.status(400).json({ ok: false, error: 'Room code required' });
          return;
        }
        const rooms = await matchMaker.query({});
        const match = rooms.find((r) => String(r.metadata?.roomCode || '').toUpperCase() === code);
        if (!match) {
          res.status(404).json({ ok: false, error: 'Room code not found' });
          return;
        }
        res.json({
          ok: true,
          room: {
            roomId: match.roomId,
            name: match.name,
            clients: match.clients,
            maxClients: match.maxClients,
            metadata: match.metadata ?? {},
          },
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: (err as Error).message });
      }
    });
  },
});

server.listen(port);
console.log(`EXTREME DRIVE Multiplayer Server listening on ws://localhost:${port}`);
