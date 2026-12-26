import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.assetmanager.app",
  appName: "Asset Manager",
  webDir: "out",
  server: {
    androidScheme: "https"
  }
};

export default config;
