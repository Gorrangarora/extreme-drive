import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSupabaseServerClient, isSupabaseConfigured } from '@/lib/supabase';

const SubmitRaceSchema = z.object({
  kind: z.literal('race'),
  trackId: z.string().min(2).max(64),
  vehicleId: z.string().min(2).max(64),
  position: z.number().int().min(1).max(32),
  totalRacers: z.number().int().min(1).max(32),
  finishTimeMs: z.number().int().min(3000).max(3600000),
  isMultiplayer: z.boolean(),
  rewardCredits: z.number().int().min(0).max(50000),
});

const SubmitCombatSchema = z.object({
  kind: z.literal('combat'),
  arenaId: z.string().min(2).max(64),
  variant: z.enum(['ffa', 'team', 'last_car_standing']),
  vehicleId: z.string().min(2).max(64),
  kills: z.number().int().min(0).max(200),
  deaths: z.number().int().min(0).max(200),
  damageDealt: z.number().int().min(0).max(500000),
  score: z.number().int().min(0).max(500000),
  won: z.boolean(),
  isMultiplayer: z.boolean(),
});

const SubmitSchema = z.discriminatedUnion('kind', [SubmitRaceSchema, SubmitCombatSchema]);

export async function GET(req: NextRequest) {
  const trackId = req.nextUrl.searchParams.get('trackId') || 'circuit-metro-gp';
  const board = req.nextUrl.searchParams.get('board') || 'race';

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      configured: false,
      board,
      trackId,
      entries: [],
      message: 'Supabase not configured. Connect Supabase environment variables to store global leaderboards.',
    });
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { configured: false, entries: [], error: 'Supabase client unavailable' },
      { status: 503 }
    );
  }

  if (board === 'combat') {
    const { data, error } = await supabase
      .from('combat_matches')
      .select('id, arena_id, variant, vehicle_id, kills, deaths, score, won, is_multiplayer, created_at, profiles(username)')
      .order('score', { ascending: false })
      .limit(25);

    if (error) {
      return NextResponse.json({ configured: true, entries: [], error: error.message }, { status: 500 });
    }
    return NextResponse.json({ configured: true, board: 'combat', entries: data ?? [] });
  }

  const { data, error } = await supabase
    .from('track_leaderboard')
    .select('track_id, user_id, username, vehicle_id, finish_time_ms, is_multiplayer, created_at')
    .eq('track_id', trackId)
    .order('finish_time_ms', { ascending: true })
    .limit(25);

  if (error) {
    return NextResponse.json({ configured: true, entries: [], error: error.message }, { status: 500 });
  }

  return NextResponse.json({ configured: true, board: 'race', trackId, entries: data ?? [] });
}

export async function POST(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, configured: false, error: 'Supabase is not configured on this deployment.' },
      { status: 503 }
    );
  }

  const authHeader = req.headers.get('authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Authentication bearer token required.' }, { status: 401 });
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Database unavailable.' }, { status: 503 });
  }

  const { data: userRes, error: authErr } = await supabase.auth.getUser(token);
  if (authErr || !userRes.user) {
    return NextResponse.json({ ok: false, error: 'Invalid or expired auth session.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = SubmitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Validation failed', issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const userId = userRes.user.id;
  const payload = parsed.data;

  if (payload.kind === 'race') {
    const { error } = await supabase.from('race_results').insert({
      user_id: userId,
      track_id: payload.trackId,
      vehicle_id: payload.vehicleId,
      position: payload.position,
      total_racers: payload.totalRacers,
      finish_time_ms: payload.finishTimeMs,
      is_multiplayer: payload.isMultiplayer,
      reward_credits: payload.rewardCredits,
    });
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  const { error } = await supabase.from('combat_matches').insert({
    user_id: userId,
    arena_id: payload.arenaId,
    variant: payload.variant,
    vehicle_id: payload.vehicleId,
    kills: payload.kills,
    deaths: payload.deaths,
    damage_dealt: payload.damageDealt,
    score: payload.score,
    won: payload.won,
    is_multiplayer: payload.isMultiplayer,
  });

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
