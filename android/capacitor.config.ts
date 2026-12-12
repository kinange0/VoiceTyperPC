import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hans.voicetyper.app',
  appName: 'VoiceTyperPC',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    cleartext: true,
    allowNavigation: ['localhost', '127.0.0.1'],
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#0B0F17',
  },
};

export default config;
