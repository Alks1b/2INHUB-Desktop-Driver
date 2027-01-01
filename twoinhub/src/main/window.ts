import { app, BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

function appIconPath(): string {
  const name = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  return app.isPackaged
    ? join(process.resourcesPath, name)
    : join(__dirname, '../../resources', name)
}

export function createMainWindow(options: { showOnReady?: boolean } = {}): BrowserWindow {
  const showOnReady = options.showOnReady ?? true
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    frame: false,
    backgroundColor: '#F0F0F0',
    title: '2IN HUB',
    icon: appIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Keep Chromium's default background throttling: when minimized or hidden to the
      // tray the renderer pauses rAF/timers (GPU/renderer CPU drops near zero). Live
      // light output is produced in each module's utilityProcess host, not the renderer,
      // so background music/GIF streams are unaffected.
    },
  })

  if (showOnReady) {
    mainWindow.once('ready-to-show', () => {
      mainWindow.show()
    })
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  const rendererEntryPath = join(__dirname, '../renderer/index.html')
  const rendererDirUrl = pathToFileURL(join(__dirname, '../renderer')).href.replace(/\/?$/, '/')
  const rendererEntryUrl = pathToFileURL(rendererEntryPath).href
  const devOrigin = !app.isPackaged && rendererUrl ? new URL(rendererUrl).origin : null
  const isAllowedNavigation = (targetUrl: string): boolean => {
    try {
      const parsed = new URL(targetUrl)
      if (devOrigin) return parsed.origin === devOrigin
      return parsed.protocol === 'file:' && (parsed.href === rendererEntryUrl || parsed.href.startsWith(rendererDirUrl))
    } catch {
      return false
    }
  }
  const blockExternalNavigation = (event: { preventDefault(): void }, url: string): void => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  }
  // setWindowOpenHandler only covers new windows; keep the privileged preload out of
  // arbitrary pages if renderer content tries to navigate the main frame.
  mainWindow.webContents.on('will-navigate', blockExternalNavigation)
  mainWindow.webContents.on('will-redirect', blockExternalNavigation)

  if (!app.isPackaged && rendererUrl) {
    void mainWindow.loadURL(rendererUrl).catch((error) => {
      console.error('[twoinhub] failed to load renderer URL:', error)
    })
  } else {
    void mainWindow.loadFile(rendererEntryPath).catch((error) => {
      console.error('[twoinhub] failed to load renderer file:', error)
    })
  }

  return mainWindow
}