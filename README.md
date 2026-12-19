# EXTREME DRIVE

Production-grade, scalable 3D browser open-world driving, multiplayer racing, and car combat game powered by **Next.js**, **Three.js**, **React Three Fiber**, **Rapier Physics**, **Colyseus 0.18**, and **Supabase**.

## Features

1. **Mode 1 — Open World Free Drive**
   - 3.6km × 3.6km continuous 9-biome open world: **Modern City** (skyscrapers, elevated flyover, street grid), **River & Bridges** (suspension, arch, viaduct & wooden crossings), **Hill Station** (switchbacks & Emerald Tunnel), **Snow Alpine Range** (icy grip, snowfall, mountain tunnel), **Forest** (instanced timberlands & lakes), **Countryside** (farms, barns & spinning windmills), **Industrial Zone** (warehouses, smokestacks, shipping containers, cargo trucks), **Coastal Area** (beach, port & lighthouse), and **Desert** (sand dunes & mesas).
   - Realistic driving physics, drifting, nitro boost, dynamic 24-hour day/night cycle, dynamic weather (Clear, Rain, Snow, Fog), NPC traffic, and GTA-style Police Pursuit wanted stars.

2. **Mode 2 — Multiplayer & AI Racing**
   - 7 tracks covering **Circuit**, **Street**, **Drag**, **Sprint**, **Mountain**, **Off-Road**, and **Snow** racing.
   - Checkpoints, lap tracking, 3-2-1-GO starting countdown, live standings, AI opponents, and real-time **Colyseus** online multiplayer rooms (public matchmaking & private invite codes).

3. **Mode 3 — Smash & Crash Car Combat Arena**
   - Free-For-All, Team Battles (Red vs Blue), and Last-Car-Standing inside enclosed combat domes (**Apex Steel Colosseum** and **Harbor Container Yard**).
   - Twin roof/hood **Machine Guns**, **Auto-Locking Homing Missiles** with animated HUD target lock reticle, **Proximity Mines**, weapon/repair/overdrive pickups, explosions, and respawns.

4. **Cars & Custom Garage**
   - 14 detailed `.glb` vehicles integrated from `car-module` (`public/models/cars/*.glb`) across Sedan, Sports, Racing, SUV, Off-Road Trail Crawler, Combat Enforcer, Naked Sport Bike, and Classic Cruiser Motorcycle classes.
   - Full paint/finish/neon/wheel/spoiler customization + 5-tier Engine, Handling, Brakes, Nitro, Armor, and Weapon upgrades + 5 drive-in roadside shutter repair garages.

---

## Local Development

### 1. Install Dependencies
```bash
npm install
npm --prefix server install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` (and `server/.env` if customizing server port/CORS):
```bash
cp .env.example .env.local
```

### 3. Start Frontend & Persistent Multiplayer Server
Terminal 1 (Next.js Frontend):
```bash
npm run dev
```
Terminal 2 (Colyseus Multiplayer Server):
```bash
npm run server:dev
```
Open [http://localhost:3000](http://localhost:3000).

---

## Testing & Verification

```bash
npm run typecheck
npm test
npm run server:build
npm run server:test
npm run build
```

---

## Production Deployment

### 1. Supabase Database Setup
1. Create a Supabase project.
2. Run the migration SQL in `supabase/migrations/001_initial_schema.sql` via the Supabase SQL Editor (creates `profiles`, `vehicles_owned`, `vehicle_upgrades`, `race_results`, `combat_matches`, `track_leaderboard` view, indexes, signup trigger, and RLS policies).
3. Copy your Project URL, Anon Key, and Service Role Key into Vercel & server environment variables.

### 2. Persistent Colyseus Multiplayer Server (Separate Host)
Host `server/` on a persistent Node.js / WebSocket host (e.g., Railway, Render, Fly.io, DigitalOcean, or AWS ECS — **do not** run persistent WebSocket sessions inside Vercel serverless functions):
- Root / Working directory: `server`
- Build command: `npm install && npm run build`
- Start command: `npm run start`
- Environment variables:
  - `PORT=2567`
  - `ALLOWED_ORIGINS=https://your-app.vercel.app`
- Health check endpoint: `GET /health`

### 3. Next.js Frontend on Vercel
1. Connect repository to Vercel (Root Directory `.`).
2. `vercel.json` is preconfigured with `npm run build` and revalidated caching headers for `/models/*`.
3. Set Vercel environment variables:
   - `NEXT_PUBLIC_APP_URL=https://your-app.vercel.app`
   - `NEXT_PUBLIC_MULTIPLAYER_URL=https://your-colyseus-server-domain.com`
   - `NEXT_PUBLIC_SUPABASE_URL=...`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=...`
   - `SUPABASE_SERVICE_ROLE_KEY=...` (server-side only, never `NEXT_PUBLIC_`)
4. Deploy!
