// @vitest-environment jsdom
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GaragePanel } from '../game/ui/GaragePanel';
import { SettingsPanel } from '../game/ui/MenuScreens';
import { useGameStore } from '../game/engine/store';
import { pushVehicleCustomizationToCloud } from '../game/engine/cloudSync';

vi.mock('@/lib/supabase', () => ({ isSupabaseConfigured: () => false }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('../game/engine/cloudSync', () => ({ pushVehicleCustomizationToCloud: vi.fn() }));
vi.mock('../game/engine/audio', () => ({ audioEngine: { playUiClick: vi.fn() } }));

const state = useGameStore.getState;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  useGameStore.setState(useGameStore.getInitialState(), true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function render(element: ReactElement) {
  act(() => root.render(element));
}
function click(name: string) {
  const item = [...document.querySelectorAll('button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent)?.trim() === name,
  );
  if (!item) throw new Error('Missing control ' + name);
  act(() => item.click());
}
function key(code: string) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code }));
  });
}

it('previews paint locally, cancels with Escape and syncs only when fitted', () => {
  render(createElement(GaragePanel));
  const id = state().selectedVehicleId;
  const original = state().customizations[id];
  click('Paint');
  click('Solaris Red');
  expect(document.body.textContent).toContain('Unsaved');
  expect(state().customizations[id]).toEqual(original);
  key('Escape');
  expect(document.body.textContent).not.toContain('Unsaved');
  expect(pushVehicleCustomizationToCloud).not.toHaveBeenCalled();
  click('Solaris Red');
  click('Fit changes');
  expect(state().customizations[id].paintColor).toBe('#be191e');
  expect(pushVehicleCustomizationToCloud).toHaveBeenCalledTimes(1);
});

it('shows the price before spending and fits the selected upgrade once', () => {
  render(createElement(GaragePanel));
  const { credits, selectedVehicleId } = state();
  click('Upgrades');
  click('Armor');
  expect(state().credits).toBe(credits);
  click('Upgrade · 1440 CR');
  expect(state().credits).toBe(credits - 1440);
  expect(state().customizations[selectedVehicleId].upgrades.armor).toBe(2);
});

it('rejects a duplicate key and handles Escape without closing settings while capturing', () => {
  const back = vi.fn();
  render(createElement(SettingsPanel, { onBack: back }));
  click('Keyboard');
  click('fire F');
  key('KeyW');
  expect(document.body.textContent).toContain('Already assigned');
  key('Escape');
  expect(back).not.toHaveBeenCalled();
  expect(state().keybinds.fire).toBe('KeyF');
  click('fire F');
  key('KeyJ');
  expect(state().keybinds.fire).toBe('KeyJ');
  key('Escape');
  expect(back).toHaveBeenCalledTimes(1);
});
