import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase';

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'extreme-drive-frontend',
    timestamp: new Date().toISOString(),
    supabaseConfigured: isSupabaseConfigured(),
    multiplayerUrl: process.env.NEXT_PUBLIC_MULTIPLAYER_URL || 'http://localhost:2567',
  });
}
