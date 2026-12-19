'use client';

import dynamic from 'next/dynamic';
import { useGameStore } from '@/game/engine/store';
import { GameplayHUD } from '@/game/ui/GameplayHUD';
import { GameLogo } from '@/game/ui/GameLogo';
import { GaragePanel } from '@/game/ui/GaragePanel';
import { MultiplayerLobby } from '@/game/ui/MultiplayerLobby';
import { HostControllerBridge } from '@/game/components/HostControllerBridge';
import { PhoneControllerModal } from '@/game/ui/PhoneControllerModal';
import {
  LeaderboardsPanel,
  MainMenu,
  ProfilePanel,
  SettingsPanel,
} from '@/game/ui/MenuScreens';

const GameCanvas = dynamic(() => import('@/game/components/GameCanvas'), {
  ssr: false,
  loading: () => (
    <div className="flex h-screen w-screen flex-col items-center justify-center bg-slate-950 text-white">
      <div className="text-xs font-black tracking-[0.35em] text-cyan-400 uppercase animate-pulse mb-4">
        Initializing Physics &amp; 3D Engine
      </div>
      <GameLogo size="lg" showSubtitle />
      <div className="mt-6 h-1.5 w-64 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-cyan-400 to-sky-500" />
      </div>
    </div>
  ),
});

export default function HomePage() {
  const screen = useGameStore((s) => s.screen);
  const garageReturnToPlaying = useGameStore((s) => s.garageReturnToPlaying);

  const renderScreen = () => {
    if (screen === 'playing') {
      return (
        <main className="relative h-screen w-screen overflow-hidden bg-slate-950">
          <GameCanvas />
          <GameplayHUD />
        </main>
      );
    }

    if (screen === 'garage') {
      return (
        <>
          {garageReturnToPlaying && (
            <main className="hidden" aria-hidden="true">
              <GameCanvas />
            </main>
          )}
          <GaragePanel />
        </>
      );
    }
    if (screen === 'multiplayer') return <MultiplayerLobby />;
    if (screen === 'leaderboards') return <LeaderboardsPanel />;
    if (screen === 'profile') return <ProfilePanel />;
    if (screen === 'settings') return <SettingsPanel />;

    return <MainMenu />;
  };

  return (
    <>
      <HostControllerBridge />
      <PhoneControllerModal />
      {renderScreen()}
    </>
  );
}
