import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSupabaseServerClient, isSupabaseConfigured } from '@/lib/supabase';

const ProfilePatchSchema = z.object({
  username: z.string().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/).optional(),
  creditsDelta: z.number().int().min(-100000).max(50000).optional(),
  vehicleCustomization: z
    .object({
      vehicleId: z.string().min(2).max(64),
      paintColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      finish: z.enum(['metallic', 'matte', 'gloss', 'chrome', 'iridescent', 'carbon']),
      wheelStyle: z.string().min(2).max(32),
      wheelColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      spoiler: z.string().min(2).max(32),
      neonColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      upgrades: z.object({
        engine: z.number().int().min(0).max(5),
        handling: z.number().int().min(0).max(5),
        brakes: z.number().int().min(0).max(5),
        nitro: z.number().int().min(0).max(5),
        armor: z.number().int().min(0).max(5),
        weapons: z.number().int().min(0).max(5),
      }),
    })
    .optional(),
});

async function authenticateRequest(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return { error: 'Supabase not configured', status: 503 as const };
  }
  const authHeader = req.headers.get('authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return { error: 'Missing Authorization Bearer token', status: 401 as const };
  }
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return { error: 'Supabase client unavailable', status: 503 as const };
  }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return { error: 'Invalid auth token', status: 401 as const };
  }
  return { supabase, user: data.user };
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ('error' in auth) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const [{ data: profile }, { data: vehicles }, { data: upgrades }, { data: history }] =
    await Promise.all([
      auth.supabase.from('profiles').select('*').eq('id', auth.user.id).single(),
      auth.supabase.from('vehicles_owned').select('*').eq('user_id', auth.user.id),
      auth.supabase.from('vehicle_upgrades').select('*').eq('user_id', auth.user.id),
      auth.supabase
        .from('race_results')
        .select('*')
        .eq('user_id', auth.user.id)
        .order('created_at', { ascending: false })
        .limit(15),
    ]);

  return NextResponse.json({
    ok: true,
    profile,
    vehicles: vehicles ?? [],
    upgrades: upgrades ?? [],
    raceHistory: history ?? [],
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ('error' in auth) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = ProfilePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Invalid input', issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { username, vehicleCustomization } = parsed.data;
  if (username) {
    const { error } = await auth.supabase
      .from('profiles')
      .update({ username, updated_at: new Date().toISOString() })
      .eq('id', auth.user.id);
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
  }

  if (vehicleCustomization) {
    const v = vehicleCustomization;
    const { error: vehErr } = await auth.supabase.from('vehicles_owned').upsert(
      {
        user_id: auth.user.id,
        vehicle_id: v.vehicleId,
        paint_color: v.paintColor,
        accent_color: v.accentColor,
        finish: v.finish,
        wheel_style: v.wheelStyle,
        wheel_color: v.wheelColor,
        spoiler: v.spoiler,
        neon_color: v.neonColor,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,vehicle_id' }
    );
    if (vehErr) {
      return NextResponse.json({ ok: false, error: vehErr.message }, { status: 500 });
    }

    const { error: upgErr } = await auth.supabase.from('vehicle_upgrades').upsert(
      {
        user_id: auth.user.id,
        vehicle_id: v.vehicleId,
        engine_level: v.upgrades.engine,
        handling_level: v.upgrades.handling,
        brakes_level: v.upgrades.brakes,
        nitro_level: v.upgrades.nitro,
        armor_level: v.upgrades.armor,
        weapons_level: v.upgrades.weapons,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,vehicle_id' }
    );
    if (upgErr) {
      return NextResponse.json({ ok: false, error: upgErr.message }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true });
}
