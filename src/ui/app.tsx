import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { defaultDesign, eventText } from '../core/design'
import { safeFileName } from '../core/filenames'
import { emptyCheck, runCheck } from '../core/eligibility'
import { defaultReport } from '../core/report'
import { parseProject, serializeProject, type Project } from '../core/project'
import { download, readUpload, useFonts } from './assets'
import { DesignStep } from './design'
import { ExportStep } from './export'
import { NamesStep } from './names'
import { ask, keysTaken } from './parts'
import { QualifyStep } from './qualify'
import { ReportStep } from './report'

/** Edits with the same non-empty key in a row (typing, dragging) become one undo step. */
export type Commit = (change: (p: Project) => Project, key?: string) => void

const STEPS = ['1. Names', '2. Design', '3. Check and export', 'Who qualifies', 'Evaluation report'] as const
export const QUALIFY = 3
export const REPORT = 4
const MAX_UNDO = 100
// In the address for a moment, because the app stores nothing in the browser.
const UPDATED = '#updated'
const DONE = 'Update done. You have the newest version.'

interface State {
  project: Project
  past: Project[]
  /** Undone work, latest last. Any new change clears it. */
  future: Project[]
  lastKey: string
  saved: Project
}

const initial = (project: Project): State => ({ project, past: [], future: [], lastKey: '', saved: project })

function reload() {
  location.hash = UPDATED
  location.reload()
}

export function App() {
  const [state, setState] = useState(() => initial({ attendees: [], design: defaultDesign(), check: emptyCheck(), report: defaultReport() }))
  const [step, setStep] = useState(0)
  const [message, setMessage] = useState(location.hash === UPDATED ? DONE : '')
  // Screens with names pasted or a file chosen, but not imported yet
  const [busy, setBusy] = useState({ names: false, check: false })
  const importing = busy.names || busy.check
  const { fonts, error: fontError } = useFonts()
  const { project, past, future, saved } = state
  const [offline, setOffline] = useState(false)
  const [update, setUpdate] = useState<ServiceWorkerRegistration | null>(null)
  const updating = useRef(false)
  useEffect(() => {
    if (message !== DONE) return
    history.replaceState(null, '', location.pathname + location.search)
    const timer = setTimeout(() => setMessage(''), 6000)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    void sw.ready.then((reg) => {
      setOffline(true)
      const look = () => {
        if (reg.waiting) setUpdate(reg)
        reg.installing?.addEventListener('statechange', () => reg.waiting && setUpdate(reg))
      }
      look()
      reg.addEventListener('updatefound', look)
      // The browser only looks for a new version when a page loads, and this one can stay open for days.
      document.addEventListener('visibilitychange', () => document.hidden || void reg.update().catch(() => {}))
    })
    sw.addEventListener('controllerchange', () => updating.current && reload())
    sw.addEventListener('message', (e) => {
      if (e.data !== 'other tabs') return
      updating.current = false
      setMessage('This app is open in another tab. Save your work there and close that tab, then update again.')
    })
  }, [])
  const unsaved = project !== saved
  const check = useMemo(() => runCheck(project.check), [project.check])

  const commit: Commit = useCallback((change, key = '') => {
    setState((s) => {
      const project = change(s.project)
      if (project === s.project) return s
      const merge = key !== '' && key === s.lastKey
      return { ...s, project, past: merge ? s.past : [...s.past.slice(-MAX_UNDO), s.project], future: [], lastKey: key }
    })
  }, [])
  const undo = () => setState((s) => (s.past.length ? { ...s, project: s.past.at(-1)!, past: s.past.slice(0, -1), future: [...s.future, s.project], lastKey: '' } : s))
  const redo = () => setState((s) => (s.future.length ? { ...s, project: s.future.at(-1)!, past: [...s.past, s.project], future: s.future.slice(0, -1), lastKey: '' } : s))

  useEffect(() => {
    if (!unsaved && !importing) return
    const warn = (e: BeforeUnloadEvent) => updating.current || e.preventDefault() // already asked before updating
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [unsaved, importing])

  /** F5 and Ctrl+R ask in the app's own window. The browser's own button and closing the tab can only use the browser's. */
  const refresh = async () => {
    if (!(await ask('Reload without saving?', 'Your unsaved work will be lost. To keep it, cancel and save the project first.', 'Reload anyway'))) return
    updating.current = true
    location.reload()
  }
  const updateNow = async () => {
    if ((unsaved || importing) && !(await ask('Update without saving?', 'Updating reloads the page, and your unsaved work will be lost. To keep it, cancel and save the project first.', 'Update anyway'))) return
    updating.current = true
    // Nothing waiting means it already took over, so a reload is enough.
    if (update!.waiting) update!.waiting.postMessage('update')
    else reload()
  }

  const saveProject = async () => {
    if (!(await ask('This file contains personal data', 'It holds every attendee name, any emails and evaluation answers you imported, and your design. Anyone who has the file can read it.', 'Download project'))) return
    const event = eventText(project.design, 'event')
    download(new Blob([serializeProject(project)], { type: 'application/json' }), `${event.trim() ? safeFileName(event) : 'certificates'}.project.json`)
    setState((s) => ({ ...s, saved: project }))
    setMessage('Project file downloaded.')
  }

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((unsaved || importing) && (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r'))) {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) void refresh()
        return
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return
      const key = e.key.toLowerCase()
      const run = key === 's' ? saveProject : key === 'y' || (key === 'z' && e.shiftKey) ? redo : key === 'z' ? undo : null
      if (!run) return
      // Text boxes keep their own undo, except the certificate wording, which is part of the design.
      if (key !== 's' && keysTaken() && !document.activeElement!.matches('.inspector textarea, .inspector .word')) return
      e.preventDefault()
      void run()
    }
    addEventListener('keydown', keys)
    return () => removeEventListener('keydown', keys)
  })

  const openProject = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    try {
      const opened = parseProject(new TextDecoder().decode(await readUpload(file, 100)))
      if (unsaved && !(await ask('Replace your unsaved work?', 'Opening this project replaces the names and design you have now, and they are not saved.', 'Open project'))) return
      setState(initial(opened))
      setMessage(`Opened "${file.name}" with ${opened.attendees.length} names. It contains personal data, so keep the file private.`)
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      input.value = ''
    }
  }

  const go = (to: number) => {
    setStep(to)
    setMessage('')
    scrollTo(0, 0)
  }
  const counts = [project.attendees.length, 0, 0, check.open, 0]

  return (
    <>
      <header class="bar">
        <div class="wrap">
          <div class="brand">
            <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M28 10A6 6 0 0 0 22 4H10A6 6 0 0 0 4 10V22A6 6 0 0 0 10 28H13.4A5.6 5.6 0 0 0 19 22.4V18H13.5" /><circle cx="26" cy="26" r="4" /></svg>
            Gawadro
          </div>
          <nav aria-label="Steps">
            {STEPS.map((label, i) => (
              <>
                {i === QUALIFY && <hr />}
                <button key={label} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>
                  {label}
                  {counts[i]! > 0 && <span class={i === QUALIFY ? 'count alert' : 'count'} title={i === QUALIFY ? 'Records to review' : 'Names on the list'} aria-hidden="true">{counts[i]}</span>}
                </button>
              </>
            ))}
          </nav>
          <div class="tools">
            {unsaved && <span class="unsaved">Unsaved</span>}
            <button class="icon" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo (Ctrl+Z)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4 4 7.5 7.5 11M4.5 7.5h7a4.25 4.25 0 0 1 0 8.5H8" /></svg></button>
            <button class="icon" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo (Ctrl+Y)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 16 7.5 12.5 11M15.5 7.5h-7a4.25 4.25 0 0 0 0 8.5H12" /></svg></button>
            <span role="status">
              {update && <button class="icon soft" onClick={updateNow} aria-label="Update now" title="A new version is ready. Update now"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 8.5A6.25 6.25 0 0 0 4.7 6.7M4.2 3.5v3.5h3.5M4 11.5a6.25 6.25 0 0 0 11.3 1.8M15.8 16.5V13h-3.5" /></svg></button>}
            </span>
            <label class="button">
              Open
              <input type="file" aria-label="Open project" accept=".json,application/json" onChange={(e) => openProject(e.currentTarget)} />
            </label>
            <button class={unsaved ? 'soft' : ''} aria-label="Save project" onClick={saveProject}>Save</button>
          </div>
        </div>
      </header>
      <main class="wrap">
        {fontError && <p role="alert" class="callout error">{fontError}</p>}
        {/* Stays mounted, so switching steps never drops an import in progress. */}
        <div hidden={step !== 0}><NamesStep attendees={project.attendees} design={project.design} commit={commit} onImporting={(names) => setBusy((b) => ({ ...b, names }))} goTo={go} /></div>
        <div hidden={step !== QUALIFY}><QualifyStep project={project} check={check} commit={commit} onImporting={(c) => setBusy((b) => ({ ...b, check: c }))} goTo={go} /></div>
        {step === 1 && <DesignStep project={project} commit={commit} fonts={fonts} goTo={go} undo={undo} />}
        {step === 2 && <ExportStep project={project} check={check} commit={commit} fonts={fonts} goTo={go} />}
        {step === REPORT && <ReportStep project={project} check={check} commit={commit} goTo={go} />}
      </main>
      <div role="status" class={message ? 'popup' : ''}>{message && <><p>{message}</p><button onClick={() => setMessage('')}>Close</button></>}</div>
      <footer class="wrap">Your files stay on this device. Nothing is uploaded.{offline && ' Ready to use offline.'}</footer>
    </>
  )
}
