'use client';

import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase';
import { useGameStore } from './store';
import type { VehicleCustomization } from '../vehicles/catalog';

async function getAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const sb = getSupabaseBrowserClient();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function syncProfileFromCloud(): Promise<void> {
  const token = await getAccessToken();
  if (!token) return;
  try {
    const res = await fetch('/api/profile', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      ok: boolean;
      profile?: { username?: string; credits?: number; xp?: number };
      vehicles?: Array<Record<string, unknown>>;
    };
    if (!data.ok || !data.profile) return;
    const store = useGameStore.getState();
    if (typeof data.profile.username === 'string') {
      store.setUser({ ...store.user, username: data.profile.username });
    }
    if (Array.isArray(data.vehicles)) {
      for (const v of data.vehicles) {
        const vid = String(v.vehicle_id ?? '');
        if (!vid) continue;
        store.updateCustomization(vid, {
          paintColor: typeof v.paint_color === 'string' ? v.paint_color : undefined,
          accentColor: typeof v.accent_color === 'string' ? v.accent_color : undefined,
          finish:
            typeof v.finish === 'string'
              ? (v.finish as VehicleCustomization['finish'])
              : undefined,
          wheelStyle:
            typeof v.wheel_style === 'string'
              ? (v.wheel_style as VehicleCustomization['wheelStyle'])
              : undefined,
          wheelColor: typeof v.wheel_color === 'string' ? v.wheel_color : undefined,
          spoiler:
            typeof v.spoiler === 'string'
              ? (v.spoiler as VehicleCustomization['spoiler'])
              : undefined,
          neonColor: typeof v.neon_color === 'string' ? v.neon_color : undefined,
        });
      }
    }
  } catch {
    // non-fatal offline fallback
  }
}

export async function pushVehicleCustomizationToCloud(
  vehicleId: string,
  custom: VehicleCustomization
): Promise<void> {
  const token = await getAccessToken();
  if (!token) return;
  try {
    await fetch('/api/profile', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        vehicleCustomization: {
          vehicleId,
          paintColor: custom.paintColor,
          accentColor: custom.accentColor,
          finish: custom.finish,
          wheelStyle: custom.wheelStyle,
          wheelColor: custom.wheelColor,
          spoiler: custom.spoiler,
          neonColor: custom.neonColor,
          upgrades: custom.upgrades,
        },
      }),
    });
  } catch {
    // non-fatal
  }
}

export async function submitRaceResultToCloud(payload: {
  trackId: string;
  vehicleId: string;
  position: number;
  totalRacers: number;
  finishTimeMs: number;
  isMultiplayer: boolean;
  rewardCredits: number;
}): Promise<void> {
  const token = await getAccessToken();
  if (!token) return;
  try {
    await fetch('/api/leaderboard', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ kind: 'race', ...payload }),
    });
  } catch {
    // non-fatal
  }
}

export async function submitCombatResultToCloud(payload: {
  arenaId: string;
  variant: 'ffa' | 'team' | 'last_car_standing';
  vehicleId: string;
  kills: number;
  deaths: number;
  damageDealt: number;
  score: number;
  won: boolean;
  isMultiplayer: boolean;
}): Promise<void> {
  const token = await getAccessToken();
  if (!token) return;
  try {
    await fetch('/api/leaderboard', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ kind: 'combat', ...payload }),
    });
  } catch {
    // non-fatal
  }
}
