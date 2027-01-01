import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Json = Record<string, unknown>

/** Minimal contract a model host must expose to the JSON-lines utilityProcess bridge. */
export interface JsonLineHost {
  executeCommand(root: Json): Promise<void>
  dispose(): Promise<void>
}

interface ParentPortLike {
  on(event: 'message', listener: (event: { data: unknown }) => void): void
  postMessage(message: unknown): void
}

export interface JsonLineHostOptions<TModel> {
  /** Log prefix, e.g. `k98pro-node`. */
  logPrefix: string
  /** Model data file under `../data/models` next to the compiled host bundle. */
  modelFile: string
  /** Optional env vars checked before `--model` (most specific first). */
  modelEnvVars?: string[]
  createHost: (
    model: TModel,
    emitEvent: (event: string, payload: Record<string, unknown>) => void,
  ) => JsonLineHost
  onModelLoaded?: (model: TModel) => void
}

/** Multi-model variant (family module): every model file is loaded and passed to the host factory. */
export interface JsonLineFamilyHostOptions<TModel> {
  logPrefix: string
  /** Model data files under `../data/models` next to the compiled host bundle. */
  modelFiles: readonly string[]
  /** Optional env vars checked before `--model` (each may point at one model JSON). */
  modelEnvVars?: string[]
  createHost: (
    models: TModel[],
    emitEvent: (event: string, payload: Record<string, unknown>) => void,
  ) => JsonLineHost
  onModelsLoaded?: (models: TModel[]) => void
}

function resolveModelPaths(
  defaultFiles: readonly string[],
  envVars: readonly string[] | undefined,
): string[] {
  const runtimeProcess = Reflect.get(globalThis, 'process') as
    | { env?: Record<string, string | undefined> }
    | undefined
  for (const name of envVars ?? []) {
    const fromEnv = runtimeProcess?.env?.[name]
    if (fromEnv) return [fromEnv]
  }
  const argIndex = process.argv.indexOf('--model')
  if (argIndex >= 0 && process.argv[argIndex + 1]) return [process.argv[argIndex + 1]]
  const stem = typeof __dirname === 'string' ? __dirname : process.cwd()
  return defaultFiles.map((file) => join(stem, '..', 'data', 'models', file))
}

function sendLine(line: string): void {
  const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort
  if (parentPort && typeof parentPort.postMessage === 'function') {
    parentPort.postMessage({ type: 'out', line })
    return
  }
  if (typeof process.send === 'function') {
    process.send({ type: 'out', line })
    return
  }
  process.stdout.write(`${line}\n`)
}

function bootJsonLineHost<TModel>(
  options: { logPrefix: string },
  modelPaths: string[],
  createHost: (models: TModel[], emit: (event: string, payload: Record<string, unknown>) => void) => JsonLineHost,
  onModelsLoaded: (models: TModel[]) => void,
): void {
  const { logPrefix } = options
  const boot = async (): Promise<void> => {
    const models: TModel[] = []
    for (const modelPath of modelPaths) {
      try {
        models.push(JSON.parse(readFileSync(modelPath, 'utf8')) as TModel)
      } catch (error) {
        console.error(
          `[${logPrefix}] cannot load model ${modelPath}: ${error instanceof Error ? error.message : String(error)}`,
        )
        process.exit(1)
        return
      }
    }
    onModelsLoaded(models)

    const host = createHost(models, (event, payload) => {
      if (event === '__reply') {
        sendLine(JSON.stringify(payload))
        return
      }
      sendLine(JSON.stringify({ event, payload }))
    })
    const starter = host as unknown as { start?: () => Promise<void> | void }
    try {
      await starter.start?.()
    } catch (error) {
      console.error(
        `[${logPrefix}] host start failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    let queue = Promise.resolve()
    const handleLine = (line: string): void => {
      const trimmed = line.trim()
      if (!trimmed) return
      queue = queue
        .then(async () => {
          let parsed: unknown
          try {
            parsed = JSON.parse(trimmed)
          } catch {
            return
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
          await host.executeCommand(parsed as Record<string, unknown>)
        })
        .catch((error) => {
          console.error(
            `[${logPrefix}] line handler error: ${error instanceof Error ? error.message : String(error)}`,
          )
        })
    }

    let shuttingDown = false
    const shutdown = (): void => {
      if (shuttingDown) return
      shuttingDown = true
      const force = setTimeout(() => process.exit(0), 3000)
      force.unref?.()
      void host.dispose()
        .catch((error) => {
          console.error(
            `[${logPrefix}] host dispose failed: ${error instanceof Error ? error.message : String(error)}`,
          )
        })
        .finally(() => {
          clearTimeout(force)
          process.exit(0)
        })
    }
    const onMessage = (data: unknown): void => {
      if (typeof data === 'string') {
        handleLine(data)
        return
      }
      if (!data || typeof data !== 'object') return
      const message = data as { type?: string; line?: string }
      if (message.type === 'shutdown') {
        shutdown()
        return
      }
      if (message.type === 'line' && typeof message.line === 'string') handleLine(message.line)
    }

    const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort
    if (parentPort && typeof parentPort.on === 'function') {
      parentPort.on('message', (event) => {
        onMessage(event?.data)
      })
    } else if (typeof process.send === 'function') {
      process.on('message', (message: unknown) => {
        onMessage(message)
      })
    } else {
      let buffer = ''
      process.stdin.setEncoding('utf8')
      process.stdin.on('data', (chunk: string) => {
        buffer += chunk
        let index = buffer.indexOf('\n')
        while (index >= 0) {
          handleLine(buffer.slice(0, index))
          buffer = buffer.slice(index + 1)
          index = buffer.indexOf('\n')
        }
      })
      process.stdin.on('end', () => {
        if (buffer.trim()) handleLine(buffer)
        void queue
          .then(() => host.dispose())
          .catch((error) => {
            console.error(
              `[${logPrefix}] host dispose failed: ${error instanceof Error ? error.message : String(error)}`,
            )
          })
          .finally(() => process.exit(0))
      })
    }

    process.on('SIGTERM', shutdown)
    process.on('SIGINT', shutdown)
    process.on('disconnect', shutdown)
  }

  void boot()
}

export function runJsonLineHost<TModel>(options: JsonLineHostOptions<TModel>): void {
  bootJsonLineHost<TModel>(
    options,
    resolveModelPaths([options.modelFile], options.modelEnvVars),
    (models, emit) => options.createHost(models[0], emit),
    (models) => options.onModelLoaded?.(models[0]),
  )
}

export function runJsonLineFamilyHost<TModel>(options: JsonLineFamilyHostOptions<TModel>): void {
  bootJsonLineHost<TModel>(
    options,
    resolveModelPaths(options.modelFiles, options.modelEnvVars),
    (models, emit) => options.createHost(models, emit),
    (models) => options.onModelsLoaded?.(models),
  )
}
