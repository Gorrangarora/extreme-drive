'use client';

type HapticStyle = 'light' | 'medium' | 'heavy';

interface CapacitorHapticsBridge {
  impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void> | void;
}

interface NativeWebkitBridge {
  messageHandlers?: {
    hapticImpact?: { postMessage: (style: HapticStyle) => void };
  };
}

/**
 * Cross-platform haptic feedback helper:
 * 1. Capacitor Haptics plugin (iOS UIImpactFeedbackGenerator / Android Haptics) when wrapped
 * 2. WKWebView native bridge (`window.webkit.messageHandlers.hapticImpact`)
 * 3. Web Vibration API fallback (`navigator.vibrate`) for Android browsers
 */
export function triggerHapticImpact(style: HapticStyle = 'light'): void {
  if (typeof window === 'undefined') return;

  const capHaptics = (
    window as Window & { Capacitor?: { Plugins?: { Haptics?: CapacitorHapticsBridge } } }
  ).Capacitor?.Plugins?.Haptics;
  if (capHaptics?.impact) {
    try {
      void capHaptics.impact({
        style: style === 'heavy' ? 'HEAVY' : style === 'medium' ? 'MEDIUM' : 'LIGHT',
      });
      return;
    } catch {
      // fall through
    }
  }

  const wk = (window as Window & { webkit?: NativeWebkitBridge }).webkit;
  if (wk?.messageHandlers?.hapticImpact) {
    try {
      wk.messageHandlers.hapticImpact.postMessage(style);
      return;
    } catch {
      // fall through
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const ms = style === 'heavy' ? 28 : style === 'medium' ? 16 : 8;
    try {
      navigator.vibrate(ms);
    } catch {
      // ignore
    }
  }
}
