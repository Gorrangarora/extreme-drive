-- EXTREME DRIVE — Supabase PostgreSQL Production Schema, Indexes & RLS Policies
-- Run in Supabase SQL Editor or via `supabase db push`

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Player Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 3 AND 24),
  avatar_url TEXT,
  credits BIGINT NOT NULL DEFAULT 65000 CHECK (credits >= 0),
  xp BIGINT NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  races_won INTEGER NOT NULL DEFAULT 0,
  races_played INTEGER NOT NULL DEFAULT 0,
  combat_kills INTEGER NOT NULL DEFAULT 0,
  combat_wins INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Owned Vehicles & Visual Customization
CREATE TABLE IF NOT EXISTS public.vehicles_owned (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL,
  paint_color TEXT NOT NULL DEFAULT '#e11d48',
  accent_color TEXT NOT NULL DEFAULT '#18181b',
  finish TEXT NOT NULL DEFAULT 'metallic' CHECK (finish IN ('metallic', 'matte', 'gloss', 'chrome')),
  wheel_style TEXT NOT NULL DEFAULT 'sport',
  wheel_color TEXT NOT NULL DEFAULT '#d4d4d8',
  spoiler TEXT NOT NULL DEFAULT 'gt_wing',
  neon_color TEXT NOT NULL DEFAULT '#06b6d4',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, vehicle_id)
);

-- 3. Performance & Weapon Upgrades per Vehicle
CREATE TABLE IF NOT EXISTS public.vehicle_upgrades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL,
  engine_level SMALLINT NOT NULL DEFAULT 1 CHECK (engine_level BETWEEN 0 AND 5),
  handling_level SMALLINT NOT NULL DEFAULT 1 CHECK (handling_level BETWEEN 0 AND 5),
  brakes_level SMALLINT NOT NULL DEFAULT 1 CHECK (brakes_level BETWEEN 0 AND 5),
  nitro_level SMALLINT NOT NULL DEFAULT 1 CHECK (nitro_level BETWEEN 0 AND 5),
  armor_level SMALLINT NOT NULL DEFAULT 1 CHECK (armor_level BETWEEN 0 AND 5),
  weapons_level SMALLINT NOT NULL DEFAULT 1 CHECK (weapons_level BETWEEN 0 AND 5),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, vehicle_id)
);

-- 4. Race History & Track Times (Feeds Leaderboards)
CREATE TABLE IF NOT EXISTS public.race_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  position SMALLINT NOT NULL CHECK (position >= 1),
  total_racers SMALLINT NOT NULL CHECK (total_racers >= 1),
  finish_time_ms INTEGER NOT NULL CHECK (finish_time_ms > 0),
  is_multiplayer BOOLEAN NOT NULL DEFAULT FALSE,
  reward_credits INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Combat Arena Match History
CREATE TABLE IF NOT EXISTS public.combat_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  arena_id TEXT NOT NULL,
  variant TEXT NOT NULL CHECK (variant IN ('ffa', 'team', 'last_car_standing')),
  vehicle_id TEXT NOT NULL,
  kills INTEGER NOT NULL DEFAULT 0,
  deaths INTEGER NOT NULL DEFAULT 0,
  damage_dealt INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  won BOOLEAN NOT NULL DEFAULT FALSE,
  is_multiplayer BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast leaderboard & profile lookups
CREATE INDEX IF NOT EXISTS idx_race_results_track_time ON public.race_results (track_id, finish_time_ms ASC);
CREATE INDEX IF NOT EXISTS idx_race_results_user ON public.race_results (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_combat_matches_score ON public.combat_matches (score DESC);
CREATE INDEX IF NOT EXISTS idx_combat_matches_user ON public.combat_matches (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_xp ON public.profiles (xp DESC);

-- Public Leaderboard View (fastest time per user/track)
CREATE OR REPLACE VIEW public.track_leaderboard AS
SELECT DISTINCT ON (r.track_id, r.user_id)
  r.track_id,
  r.user_id,
  p.username,
  r.vehicle_id,
  r.finish_time_ms,
  r.is_multiplayer,
  r.created_at
FROM public.race_results r
JOIN public.profiles p ON p.id = r.user_id
ORDER BY r.track_id, r.user_id, r.finish_time_ms ASC;

-- Automatic profile provisioning trigger on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  base_username TEXT;
BEGIN
  base_username := COALESCE(
    NEW.raw_user_meta_data ->> 'username',
    'Driver_' || substring(NEW.id::text from 1 for 6)
  );

  INSERT INTO public.profiles (id, username)
  VALUES (NEW.id, base_username)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.vehicles_owned (user_id, vehicle_id)
  VALUES (NEW.id, 'car-sierra-red')
  ON CONFLICT (user_id, vehicle_id) DO NOTHING;

  INSERT INTO public.vehicle_upgrades (user_id, vehicle_id)
  VALUES (NEW.id, 'car-sierra-red')
  ON CONFLICT (user_id, vehicle_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- =========================================================================
-- ROW LEVEL SECURITY (RLS)
-- =========================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles_owned ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_upgrades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.race_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.combat_matches ENABLE ROW LEVEL SECURITY;

-- Profiles: public read for leaderboards, self-only write
CREATE POLICY "Profiles are publicly viewable"
  ON public.profiles FOR SELECT USING (true);
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- Vehicles Owned: self read/insert/update
CREATE POLICY "Users read own vehicles"
  ON public.vehicles_owned FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own vehicles"
  ON public.vehicles_owned FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own vehicles"
  ON public.vehicles_owned FOR UPDATE USING (auth.uid() = user_id);

-- Upgrades: self read/insert/update
CREATE POLICY "Users read own upgrades"
  ON public.vehicle_upgrades FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own upgrades"
  ON public.vehicle_upgrades FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own upgrades"
  ON public.vehicle_upgrades FOR UPDATE USING (auth.uid() = user_id);

-- Race Results: public read for leaderboards, authenticated user insert for self
CREATE POLICY "Race results publicly readable"
  ON public.race_results FOR SELECT USING (true);
CREATE POLICY "Users insert own race results"
  ON public.race_results FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Combat Matches: public read for rankings, authenticated user insert for self
CREATE POLICY "Combat matches publicly readable"
  ON public.combat_matches FOR SELECT USING (true);
CREATE POLICY "Users insert own combat matches"
  ON public.combat_matches FOR INSERT WITH CHECK (auth.uid() = user_id);
