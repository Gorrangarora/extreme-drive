'use client';

import dynamic from 'next/dynamic';
import { useGameStore } from '@/game/engine/store';
import { GameLogo } from '@/game/ui/GameLogo';
import { GameplayHUD } from '@/game/ui/GameplayHUD';
import { ZoneBanner } from '@/game/ui/ZoneBanner';
import { ShiftLights } from '@/game/ui/ShiftLights';
import { SpeedLines } from '@/game/ui/SpeedLines';
import { RaceMedals } from '@/game/ui/RaceMedals';
import { DailyGoals } from '@/game/ui/DailyGoals';
import { DriftScore } from '@/game/ui/DriftScore';
import { MainMenu } from '@/game/ui/MainMenu';
import { GaragePanel } from '@/game/ui/GaragePanel';
import { MultiplayerLobby } from '@/game/ui/MultiplayerLobby';
import { HostControllerBridge } from '@/game/components/HostControllerBridge';
import { PhoneControllerModal } from '@/game/ui/PhoneControllerModal';
import { LeaderboardsPanel, ProfilePanel, SettingsPanel } from '@/game/ui/MenuScreens';

const GameCanvas = dynamic(() => import('@/game/components/GameCanvas'), {
  ssr: false,
  loading: () => null,
});

export default function HomePage() {
  const screen = useGameStore((s) => s.screen);

  const roadside = useGameStore((s) => s.garageReturnToPlaying && s.screen === 'garage');
  const runId = useGameStore((s) => s.runId);
  const ready = useGameStore((s) => s.loadingProgress === 100);
  const loadingLabel = useGameStore((s) => s.loadingLabel);

  const renderScreen = () => {
    if (screen === 'playing' || roadside) {
      return (
        <main className="relative h-screen w-screen overflow-hidden bg-slate-950">
          <GameCanvas key={runId} />
          {roadside ? (
            <GaragePanel />
          ) : ready ? (
            <>
              <GameplayHUD />
              <DriftScore />
              <DailyGoals />
              <RaceMedals />
              <ZoneBanner />
              <SpeedLines />
              <ShiftLights />
            </>
          ) : (
            <div role="status" className="ed-loading">
              <GameLogo />
              Preparing {loadingLabel}
            </div>
          )}
        </main>
      );
    }

    if (screen === 'garage') {
      return <GaragePanel />;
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
