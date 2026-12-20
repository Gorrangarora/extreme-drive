/**
 * Capacitor configuration for wrapping EXTREME DRIVE as a native iOS & Android app.
 * Usage:
 *   npm install -D @capacitor/cli @capacitor/core @capacitor/haptics
 *   npx cap add ios && npx cap add android
 *   npx cap sync
 */
const capacitorConfig = {
  appId: 'com.extremedrive.app',
  appName: 'EXTREME DRIVE',
  webDir: '.next',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  ios: {
    contentInset: 'always',
    allowsLinkPreview: false,
    scrollEnabled: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default capacitorConfig;
