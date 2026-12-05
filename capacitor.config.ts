import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "dev.danishali.qadr",
  appName: "Qadr Budget Tracker",
  webDir: "dist",
  server: {
    androidScheme: "https",
    iosScheme: "https",
  },
  android: {
    backgroundColor: "#FBF7F1",
    allowMixedContent: false,
  },
  ios: {
    backgroundColor: "#FBF7F1",
    contentInset: "automatic",
    scheme: "Fuloos",
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: "LIGHT",
      backgroundColor: "#FBF7F1",
    },
  },
};

export default config;
