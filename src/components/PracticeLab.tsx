// In-page practice lab: a collapsed editor that runs the exercise through the
// dev-only local runner (POST /api/lab/run) and shows the compiler's own
// diagnostics plus the program's output. The editor chunk (CodeMirror) is
// lazy-loaded on first open; drafts persist per exercise+file in localStorage
// (src/practice/lab-drafts.ts) and never touch progress state.
//
// Output is raw and two-phase — no auto-grading. "My tests pass" stays a
// self-reported checkbox on the card.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import CodeBlock from './CodeBlock'
import { createLabTheme } from './labEditorTheme'
import type { PracticeFile } from '../practice/archive'
import { labRecipeFor } from '../practice/lab-recipes'
import { clearDrafts, loadDraft, saveDraft } from '../practice/lab-drafts'
import type { EditorView } from 'codemirror'

const DEFAULT_RUN_TIMEOUT_MS = 5_000
const SAVE_DEBOUNCE_MS = 400

export interface PracticeLabProps {
  /** Practice directory, e.g. `raii`. */
  topic: string
  /** Exercise directory inside the practice folder, e.g. `guard-basics`. */
  exerciseDirectory: string
  /** Exercise title, used in the summary line. */
  title: string
  /** The topic's bundled practice files. */
  files: readonly PracticeFile[]
  /** Whether the dev-only loopback runner is expected to exist (defaults to `import.meta.env.DEV`). */
  localRunnerAvailable?: boolean
}

interface LabHealth {
  command: string
  version: string
}

interface LabPhase {
  status: number | null
  signal: string | null
  stdout: string
  stderr: string
  timedOut: boolean
}

interface LabRun {
  compiler: LabHealth
  command: readonly string[]
  compile: LabPhase
  run: LabPhase | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseHealth(data: unknown): LabHealth | null {
  if (!isRecord(data)) return null
  const compiler = data.compiler
  if (!isRecord(compiler)) return null
  if (typeof compiler.command !== 'string' || typeof compiler.version !== 'string') return null
  return { command: compiler.command, version: compiler.version }
}

function parsePhase(value: unknown): LabPhase | null {
  if (!isRecord(value)) return null
  const { status, signal, stdout, stderr, timedOut } = value
  const statusOk = status === null || typeof status === 'number'
  const signalOk = signal === null || typeof signal === 'string'
  if (!statusOk || !signalOk || typeof stdout !== 'string' || typeof stderr !== 'string' || typeof timedOut !== 'boolean') {
    return null
  }
  return { status, signal, stdout, stderr, timedOut }
}

function parseRunResponse(data: unknown): LabRun | null {
  if (!isRecord(data)) return null
  const compiler = parseHealth(data)
  const compile = parsePhase(data.compile)
  if (compiler === null || compile === null) return null
  if (!Array.isArray(data.command) || data.command.some((part) => typeof part !== 'string')) return null
  const run = data.run === null ? null : parsePhase(data.run)
  if (data.run !== null && run === null) return null
  return { compiler, command: data.command, compile, run }
}

function statusFor(result: LabRun, runTimeoutMs: number): string {
  if (result.compile.timedOut) return 'Compilation timed out'
  if (result.compile.status !== 0) return 'Compilation failed'
  if (result.run === null) return 'Compiled without a program to run'
  if (result.run.timedOut) return `Timed out after ${Math.round(runTimeoutMs / 1000)} s`
  if (result.run.signal !== null) return `Killed by signal ${result.run.signal}`
  return `Program exited ${result.run.status ?? 'unknown'}`
}

function compileText(result: LabRun): string {
  const diagnostics = `${result.compile.stdout}${result.compile.stderr}`.trim()
  return [
    `compiler: ${result.compiler.version}`,
    `$ ${result.command.join(' ')}`,
    '',
    diagnostics.length > 0 ? diagnostics : 'No diagnostics.',
  ].join('\n')
}

function runText(run: LabPhase, runTimeoutMs: number): string {
  const sections: string[] = []
  const stdout = run.stdout.trimEnd()
  if (stdout.length > 0) sections.push(stdout)
  const stderr = run.stderr.trimEnd()
  if (stderr.length > 0) sections.push(`--- stderr ---\n${stderr}`)
  if (sections.length === 0) sections.push('(no output)')
  const footer = run.timedOut
    ? `timed out after ${Math.round(runTimeoutMs / 1000)} s — process killed`
    : run.signal !== null
      ? `killed by signal ${run.signal}`
      : `exit code ${run.status ?? 'unknown'}`
  sections.push(`[${footer}]`)
  return sections.join('\n\n')
}

function fileName(path: string): string {
  return path.split('/').at(-1) ?? path
}

/** Collapsed exercise README, rendered as faithful plain text under the objective. */
export function PracticeTaskBrief({
  topic,
  exerciseDirectory,
  files,
}: {
  topic: string
  exerciseDirectory: string
  files: readonly PracticeFile[]
}): ReactElement | null {
  const readme = files.find(
    (file) => file.path === `practice/${topic}/${exerciseDirectory}/README.md`,
  )
  if (readme === undefined) return null
  return (
    <details className="mt-3">
      <summary className="min-h-[44px] cursor-pointer py-3 font-semibold">Task brief</summary>
      <pre
        className="mt-1 max-w-[var(--measure)] overflow-x-auto whitespace-pre-wrap text-sm leading-relaxed text-mid"
        style={{ fontFamily: 'var(--font-code)' }}
      >
        {readme.content}
      </pre>
    </details>
  )
}

export default function PracticeLab({
  topic,
  exerciseDirectory,
  title,
  files,
  localRunnerAvailable = import.meta.env.DEV,
}: PracticeLabProps): ReactElement | null {
  const recipe = useMemo(() => labRecipeFor(topic, exerciseDirectory), [topic, exerciseDirectory])
  const editable = recipe !== null ? (recipe.editable ?? recipe.compile) : []
  const runTimeoutMs = recipe?.runTimeoutMs ?? DEFAULT_RUN_TIMEOUT_MS

  const originals = useMemo(() => {
    const map = new Map<string, string>()
    for (const path of recipe?.files ?? []) {
      const file = files.find((entry) => entry.path === path)
      if (file !== undefined) map.set(path, file.content)
    }
    return map
  }, [recipe, files])

  const [opened, setOpened] = useState(false)
  const [activeFile, setActiveFile] = useState<string | null>(null)
  const [health, setHealth] = useState<'checking' | 'ok' | 'failed'>('checking')
  const [editorReady, setEditorReady] = useState(false)
  const [editorFailed, setEditorFailed] = useState(false)
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('')
  const [result, setResult] = useState<LabRun | null>(null)
  const [resetDone, setResetDone] = useState(false)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const contentsRef = useRef<Map<string, string> | null>(null)
  const activeFileRef = useRef<string | null>(null)
  const silentRef = useRef(false)
  const saveTimerRef = useRef<number | null>(null)
  const healthStartedRef = useRef(false)
  const runRef = useRef<() => void>(() => {})

  function currentContents(): Map<string, string> {
    if (contentsRef.current === null) {
      const map = new Map<string, string>()
      for (const path of editable) {
        map.set(path, loadDraft(topic, exerciseDirectory, path) ?? originals.get(path) ?? '')
      }
      contentsRef.current = map
    }
    return contentsRef.current
  }

  function syncEditor(): void {
    const view = viewRef.current
    const file = activeFileRef.current
    if (view === null || file === null) return
    contentsRef.current?.set(file, view.state.doc.toString())
  }

  function persistDrafts(): void {
    syncEditor()
    const map = contentsRef.current
    if (map === null) return
    for (const path of editable) {
      saveDraft(topic, exerciseDirectory, path, map.get(path) ?? '')
    }
  }

  function scheduleSave(): void {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      persistDrafts()
    }, SAVE_DEBOUNCE_MS)
  }

  function selectFile(path: string): void {
    if (path === activeFileRef.current) return
    persistDrafts()
    setActiveFile(path)
  }

  function resetNow(): void {
    clearDrafts(topic, exerciseDirectory)
    const map = contentsRef.current ?? new Map<string, string>()
    for (const path of editable) map.set(path, originals.get(path) ?? '')
    contentsRef.current = map
    const view = viewRef.current
    const active = activeFileRef.current
    if (view !== null && active !== null) {
      silentRef.current = true
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: map.get(active) ?? '' } })
      silentRef.current = false
    }
    setResult(null)
    setStatus('')
    setResetDone(true)
    window.setTimeout(() => setResetDone(false), 2000)
  }

  async function runNow(): Promise<void> {
    if (running || health !== 'ok' || recipe === null) return
    persistDrafts()
    const map = currentContents()
    const payload: Record<string, string> = {}
    for (const path of recipe.files) {
      payload[path] = map.get(path) ?? originals.get(path) ?? ''
    }
    setRunning(true)
    setStatus('Running…')
    setResult(null)
    try {
      const response = await fetch('/api/lab/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exerciseId: `${topic}/${exerciseDirectory}`, files: payload }),
      })
      const data: unknown = await response.json().catch(() => null)
      const parsed = response.ok ? parseRunResponse(data) : null
      if (parsed === null) {
        setStatus('The lab request failed — check the dev-server output.')
        return
      }
      setResult(parsed)
      setStatus(statusFor(parsed, runTimeoutMs))
    } catch {
      setStatus('The lab request failed — is the dev server still running?')
    } finally {
      setRunning(false)
    }
  }

  // Keep the keyboard shortcut dispatcher current without re-mounting the editor.
  useEffect(() => {
    runRef.current = () => {
      void runNow()
    }
  })

  // Flush drafts when the component unmounts (unit navigation) or the page unloads.
  useEffect(() => {
    function flush(): void {
      persistDrafts()
    }
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic, exerciseDirectory])

  // Probe the dev-only runner once, on first open.
  useEffect(() => {
    if (!localRunnerAvailable || !opened || healthStartedRef.current) return
    healthStartedRef.current = true
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch('/api/lab/health', { headers: { accept: 'application/json' } })
        if (!response.ok) throw new Error(`health ${response.status}`)
        const data: unknown = await response.json()
        if (parseHealth(data) === null) throw new Error('health shape')
        if (!cancelled) setHealth('ok')
      } catch {
        if (!cancelled) setHealth('failed')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [localRunnerAvailable, opened])

  // Mount the (lazy) editor on first open, once the runner is reachable.
  const healthOk = health === 'ok'
  useEffect(() => {
    if (!localRunnerAvailable || !opened || !healthOk || editorFailed || viewRef.current !== null) return
    if (containerRef.current === null) return
    let cancelled = false
    const active = activeFileRef.current ?? editable[0] ?? null
    if (active === null) return
    const initialDoc = currentContents().get(active) ?? ''
    void (async () => {
      try {
        const [cm, cppModule] = await Promise.all([
          import('codemirror'),
          import('@codemirror/lang-cpp'),
        ])
        if (cancelled || containerRef.current === null) return
        const view = new cm.EditorView({
          doc: initialDoc,
          extensions: [
            cm.basicSetup,
            cppModule.cpp(),
            createLabTheme(cm.EditorView),
            cm.EditorView.updateListener.of((update) => {
              if (!update.docChanged) return
              const file = activeFileRef.current
              if (file === null) return
              contentsRef.current?.set(file, update.state.doc.toString())
              if (!silentRef.current) scheduleSave()
            }),
            cm.EditorView.domEventHandlers({
              keydown: (event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault()
                  runRef.current()
                  return true
                }
                return false
              },
            }),
          ],
          parent: containerRef.current,
        })
        if (cancelled) {
          view.destroy()
          return
        }
        if (activeFileRef.current === null) activeFileRef.current = active
        viewRef.current = view
        setEditorReady(true)
      } catch {
        if (!cancelled) setEditorFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localRunnerAvailable, opened, healthOk, editorFailed])

  // Swap the visible file when a tab is chosen.
  useEffect(() => {
    activeFileRef.current = activeFile
    const view = viewRef.current
    if (view === null || activeFile === null) return
    const next = currentContents().get(activeFile) ?? ''
    if (view.state.doc.toString() === next) return
    silentRef.current = true
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } })
    silentRef.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile])

  if (recipe === null) return null

  if (!localRunnerAvailable) {
    return (
      <p className="mt-4 max-w-[var(--measure)] text-sm text-mid">
        In-browser Compile &amp; Run is available only when running the local dev server (<code>npm run dev</code>).
        Download the practice files above and use the terminal command below to compile and run on your machine.
      </p>
    )
  }

  const showTabs = editable.length > 1 && !editorFailed

  return (
    <details
      className="mt-4 border-b border-line pb-4"
      onToggle={(event) => {
        if (event.currentTarget.open && !opened) {
          setOpened(true)
          setActiveFile((current) => current ?? editable[0] ?? null)
        } else if (!event.currentTarget.open && opened) {
          persistDrafts()
        }
      }}
    >
      <summary className="min-h-[44px] cursor-pointer py-3 font-semibold">
        {`Practice lab — run “${title}” here`}
      </summary>
      <div className="mt-1">
        {health === 'failed' && (
          <p className="max-w-[var(--measure)] text-sm text-mid">
            The lab needs the local dev server and a C++ compiler: run npm run dev on this machine.
            Downloads and the terminal command below still work.
          </p>
        )}
        {health === 'checking' && <p className="text-sm text-mid">Checking the local lab…</p>}
        {healthOk && (
          <>
            {editorFailed ? (
              <p className="max-w-[var(--measure)] text-sm text-mid">
                The lab editor failed to load — reload the page to retry.
              </p>
            ) : (
              <>
                {showTabs && (
                  <div aria-label="Files in this exercise" className="flex flex-wrap gap-2">
                    {editable.map((path) => (
                      <button
                        key={path}
                        type="button"
                        aria-pressed={path === activeFile}
                        onClick={() => selectFile(path)}
                        className={[
                          'inline-flex min-h-[44px] items-center rounded-[var(--radius)] border px-3 text-sm font-semibold',
                          path === activeFile ? 'border-accent text-accent' : 'border-line',
                        ].join(' ')}
                      >
                        {fileName(path)}
                      </button>
                    ))}
                  </div>
                )}
                <div
                  ref={containerRef}
                  className="mt-2 overflow-hidden rounded-[var(--radius)] border border-line"
                />
                {!editorReady && <p className="mt-2 text-sm text-mid">Loading the editor…</p>}
              </>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void runNow()}
                disabled={running}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius)] border border-accent px-4 py-2 font-semibold text-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {running ? 'Running…' : 'Run'}
              </button>
              <button
                type="button"
                onClick={resetNow}
                disabled={running}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius)] border border-line px-4 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {resetDone ? 'Starters restored' : 'Reset to starter'}
              </button>
              <p role="status" aria-live="polite" className="text-sm text-mid">
                {status}
              </p>
            </div>
            {result !== null && (
              <div className="mt-4 space-y-4">
                <CodeBlock caption="Compilation" code={compileText(result)} />
                {result.run !== null && (
                  <CodeBlock caption="Program output" code={runText(result.run, runTimeoutMs)} />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </details>
  )
}
