import { useEffect, useMemo, useRef, useState } from 'react'
import { toAss } from '../../../shared/ass'
import { allIssues, shownText } from '../../../shared/checks'
import { maxCharsPerLine, round, wrapText } from '../../../shared/segment'
import type { Cue, Display, Language, LoadedProject, Project, PublicSettings } from '../../../shared/types'
import type { Run } from '../App'
import { mergeCues, newId, retime, splitCue, splitLong } from '../edit'
import { CueList } from './CueList'
import { ExportDialog } from './ExportDialog'
import { Preview } from './Preview'
import { StylePanel } from './StylePanel'
import { Timeline } from './Timeline'

interface Props {
  loaded: LoadedProject
  settings: PublicSettings
  run: Run
  onClose: () => void
  onSettings: () => void
  onHelp: () => void
  notify: (messages: string[]) => void
}

interface History {
  past: Project[]
  present: Project
  future: Project[]
  /** Cambios seguidos sobre lo mismo se deshacen de una vez. */
  group: string
}

export function Editor({ loaded, settings, run, onClose, onSettings, onHelp, notify }: Props) {
  const [history, setHistory] = useState<History>({ past: [], present: loaded.project, future: [], group: '' })
  const project = history.present
  const { duration } = project.media
  const [selected, setSelected] = useState<string | null>(project.cues[0]?.id ?? null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [videoError, setVideoError] = useState('')
  /** Momento en que debe detenerse la reproducción de una sola línea. */
  const stopAt = useRef<number | null>(null)
  const video = useRef<HTMLVideoElement>(null)

  const commit = (next: Project, group = '') =>
    setHistory((h) => ({
      past: group && group === h.group ? h.past : [...h.past.slice(-100), h.present],
      present: next,
      future: [],
      group
    }))
  const undo = () =>
    setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past.at(-1)!, future: [h.present, ...h.future], group: '' } : h))
  const redo = () =>
    setHistory((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), group: '' } : h))

  const setCues = (cues: Cue[], group = '') => commit({ ...project, cues: [...cues].sort((a, b) => a.start - b.start) }, group)
  const replace = (cue: Cue, group = '') => setCues(project.cues.map((c) => (c.id === cue.id ? cue : c)), group)

  const latest = useRef(project)
  latest.current = project
  useEffect(() => {
    const save = () => window.api.saveProject(latest.current).then(() => setSaveError(''), (e: Error) => setSaveError(e.message))
    const timer = setTimeout(save, 600)
    return () => clearTimeout(timer)
  }, [project])
  useEffect(() => () => void window.api.saveProject(latest.current), [])
  // Cerrar la ventana no desmonta la pantalla: se guarda en ese momento.
  useEffect(() => {
    const save = () => window.api.saveProjectNow(latest.current)
    window.addEventListener('beforeunload', save)
    return () => window.removeEventListener('beforeunload', save)
  }, [])

  const seek = (to: number) => {
    const target = Math.max(0, Math.min(duration, to))
    if (video.current) video.current.currentTime = target
    setTime(target)
  }
  const toggle = () => {
    stopAt.current = null
    const el = video.current
    if (el) void (el.paused ? el.play() : el.pause())
  }

  useEffect(() => {
    let frame = 0
    const tick = () => {
      const el = video.current
      if (el && stopAt.current != null && el.currentTime >= stopAt.current) {
        stopAt.current = null
        el.pause()
      }
      if (el) setTime(el.currentTime)
      frame = requestAnimationFrame(tick)
    }
    if (playing) tick()
    return () => cancelAnimationFrame(frame)
  }, [playing])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Con una ventana abierta, los atajos no deben actuar por detrás.
      if (document.querySelector('.overlay')) return
      const target = e.target as HTMLElement
      const typing = target.matches('input:not([type=range]):not([type=checkbox]), textarea, select')
      const letter = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (typing || (letter !== 'z' && letter !== 'y')) return
        e.preventDefault()
        if (letter === 'y' || e.shiftKey) redo()
        else undo()
      } else if (e.code === 'Space' && !typing) {
        e.preventDefault()
        // Si no, el espacio volvería a pulsar el último botón usado.
        target.blur()
        toggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const maxChars = maxCharsPerLine(project.media.width, project.media.height, project.style.fontSize)
  const issues = useMemo(
    () => new Map(project.cues.map((c, i) => [c.id, allIssues(c, project.cues[i + 1], maxChars, project.display)])),
    [project.cues, project.display, maxChars]
  )
  const doubtful = project.cues.filter((c) => issues.get(c.id)!.length)
  const ass = useMemo(() => toAss(project), [project])
  const active = project.cues.find((c) => time >= c.start && time < c.end)?.id ?? null

  // Durante la reproducción la lista sigue al video, salvo mientras se escribe.
  useEffect(() => {
    if (playing && active && !document.activeElement?.matches('textarea, input.time')) setSelected(active)
  }, [active, playing])

  const select = (cue: Cue) => {
    setSelected(cue.id)
    // Un poco después del inicio, para ver la línea con la animación de entrada terminada.
    seek(cue.start + Math.min(0.25, (cue.end - cue.start) / 2))
  }

  const nextDoubt = () => {
    const from = project.cues.findIndex((c) => c.id === selected)
    const next = doubtful.find((c) => project.cues.indexOf(c) > from) ?? doubtful[0]
    if (next) select(next)
  }

  const addCue = () => {
    const start = round(time)
    const following = project.cues.find((c) => c.start > start)
    const cue: Cue = { id: newId(), start, end: round(Math.min(start + 2, following?.start ?? duration)), text: 'Texto', words: [], doubts: [] }
    if (cue.end - cue.start < 0.1 || active) return
    setCues([...project.cues, cue])
    setSelected(cue.id)
  }

  const translate = async (to: Language) => {
    const complete = project.translationLanguage === to && project.cues.every((c) => c.translation)
    if (complete && !confirm('Ya hay una traducción. ¿Reemplazarla? Se pierden los cambios que le hiciste.')) return
    const glossary = localStorage.getItem('glossary') ?? ''
    const result = await run(() => window.api.translate(project, to, glossary))
    if (result) {
      commit(result.project)
      notify(result.warnings)
    }
  }

  const pause = () => video.current?.pause()

  const listen = (cue: Cue) => {
    seek(cue.start)
    stopAt.current = cue.end
    void video.current?.play()
  }

  const confirmCue = (cue: Cue) => {
    replace({ ...cue, confirmed: true })
    const from = project.cues.findIndex((c) => c.id === cue.id)
    const rest = doubtful.filter((c) => c.id !== cue.id)
    const next = rest.find((c) => project.cues.indexOf(c) > from) ?? rest[0]
    if (next) select(next)
  }

  const tooLong = (cue: Cue) => wrapText(shownText(cue, project.display), maxChars).length > 2
  const longLines = project.cues.filter(tooLong).length

  const setDisplay = (display: Display) => commit({ ...project, display })

  return (
    <div className="editor">
      <header>
        <button onClick={onClose}>← Inicio</button>
        <strong title={project.videoPath}>{project.name}</strong>
        <button onClick={undo} disabled={!history.past.length} title="Ctrl + Z">
          Deshacer
        </button>
        <button onClick={redo} disabled={!history.future.length} title="Ctrl + Mayús + Z">
          Rehacer
        </button>
        <span className="grow" />
        <label className="inline">
          Mostrar
          <select value={project.display} onChange={(e) => setDisplay(e.target.value as Display)}>
            <option value="original">Original</option>
            <option value="translation" disabled={!project.translationLanguage}>
              Traducción
            </option>
            <option value="bilingual" disabled={!project.translationLanguage}>
              Bilingüe
            </option>
          </select>
        </label>
        <select
          value=""
          aria-label="Traducir"
          onChange={(e) => (settings.hasAnthropicKey ? void translate(e.target.value as Language) : onSettings())}
        >
          <option value="" disabled>
            Traducir…
          </option>
          <option value="en">Al inglés</option>
          <option value="es">Al español</option>
        </select>
        <button onClick={onHelp}>Ayuda</button>
        <button onClick={onSettings}>Ajustes</button>
        <button className="primary" onClick={() => setExporting(true)}>
          Exportar
        </button>
      </header>

      <section className="left">
        <div className="summary">
          {doubtful.length ? (
            <button onClick={nextDoubt}>
              {doubtful.length} por revisar · ir a la siguiente
            </button>
          ) : (
            <span className="ok">Nada pendiente de revisar</span>
          )}
          <button onClick={addCue} disabled={!!active} title="Agrega una línea en el punto actual del video">
            + Línea
          </button>
        </div>
        <CueList
          translated={!!project.translationLanguage}
          onEditing={pause}
          onConfirm={confirmCue}
          onListen={listen}
          cues={project.cues}
          issues={issues}
          display={project.display}
          selected={selected}
          active={active}
          onSelect={select}
          onChange={(cue) => {
            const before = project.cues.find((c) => c.id === cue.id)!
            const typed = cue.text !== before.text || cue.translation !== before.translation
            // Quien corrige el texto ya lo ha revisado.
            replace(typed ? { ...cue, doubts: [] } : cue, typed ? `text-${cue.id}` : '')
          }}
          onTimes={(cue, start, end) => replace(retime(cue, start, end, duration))}
          onStart={(cue) => replace(retime(cue, time, cue.end, duration))}
          onEnd={(cue) => replace(retime(cue, cue.start, time, duration))}
          onSplit={(cue, cursor) => {
            const parts = splitCue(cue, cursor)
            if (parts) setCues(project.cues.flatMap((c) => (c.id === cue.id ? parts : [c])))
          }}
          onMerge={(cue) => {
            const i = project.cues.findIndex((c) => c.id === cue.id)
            setCues([...project.cues.slice(0, i), mergeCues(cue, project.cues[i + 1]), ...project.cues.slice(i + 2)])
          }}
          onDelete={(cue) => setCues(project.cues.filter((c) => c.id !== cue.id))}
        />
      </section>

      <Preview
        videoRef={video}
        videoUrl={loaded.videoUrl}
        ass={ass}
        time={time}
        duration={duration}
        playing={playing}
        onToggle={toggle}
        onSeek={seek}
        onPlaying={(p) => {
          setPlaying(p)
          if (!p && video.current) setTime(video.current.currentTime)
        }}
        onError={() => setVideoError('La vista previa no puede reproducir este video.')}
      />

      <StylePanel
        style={project.style}
        display={project.display}
        onChange={(style, group) => commit({ ...project, style }, group)}
        longLines={longLines}
        onSplitLong={() => setCues(splitLong(project.cues, tooLong))}
      />

      <Timeline
        cues={project.cues}
        peaks={loaded.peaks}
        duration={duration}
        time={time}
        playing={playing}
        selected={selected}
        onSelect={setSelected}
        onSeek={seek}
        onChange={(cue) => replace(cue)}
      />

      {(saveError || videoError) && <div className="save-error">{saveError || videoError}</div>}
      {exporting && <ExportDialog project={project} pending={doubtful.length} run={run} onClose={() => setExporting(false)} />}
    </div>
  )
}
