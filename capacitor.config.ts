// Capacitor configuration for packaging the exact same Naznet Web App (`dist/`) as an Android APK
// Both Web (https://naznet.com.ng) and Android APK connect to the exact same PocketBase backend.
const config = {
  appId: 'ng.com.naznet.app',
  appName: 'Naznet',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: [
      'naznet.com.ng',
      '*.naznet.com.ng',
      'fr7umpmrxb1h59o.pwz5.pocketbasecloud.com',
      '*.pocketbasecloud.com',
      'res.cloudinary.com',
    ],
  },
  android: {
    backgroundColor: '#170a2a',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
