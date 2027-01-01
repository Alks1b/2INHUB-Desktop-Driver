/// <reference types="vite/client" />

import type { TwoInHubApi } from '@shared/ipc'

declare global {
  interface Window {
    twoinhub: TwoInHubApi
  }
}

export {}