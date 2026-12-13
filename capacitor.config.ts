import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.aiya.mobile',
  appName: 'AIYA',
  webDir: 'web/dist',
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
}

export default config
