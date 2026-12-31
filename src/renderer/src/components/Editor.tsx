import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CircleHelp,
  Clapperboard,
  Download,
  Ellipsis,
  FileText,
  FolderInput,
  Image,
  Languages,
  ListChecks,
  Megaphone,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  Scissors,
  Search,
  Settings,
  Smartphone,
  Stamp,
  Undo2,
  Users,
  Wrench,
  X,
  Zap
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { subtitleBox, toAss } from '../../../shared/ass'
import { emojiFor, emojiPlace } from '../../../shared/emoji'
import { cameraAt, canReframe, cropFraction, view } from '../../../shared/reframe'
import { allIssues, shownText } from '../../../shared/checks'
import { findCuts } from '../../../shared/cuts'
import { findMatches, replaceAll, replaceOne } from '../../../shared/replace'
import { maxCharsPerLine, round, wrapText } from '../../../shared/segment'
import type { Clip, Command, Correction, Cue, Display, ExportRequest, Language, LoadedProject, Point, Project, PublicSettings, Tool } from '../../../shared/types'
import type { Export, Run } from '../App'
import { dispatch, useCommands } from '../commands'
import { mergeCues, newId, redistribute, retime, splitCue, splitLong } from '../edit'
import { lastExport, rememberExport, remember } from '../prefs'
import { Splitter, usePanels } from '../panels'
import { useStable } from '../stable'
import { applyProfile, profileOf, type Profile } from '../profiles'
import { exportSummary } from './ExportDialog'
import { Actions, ask, Dialog, MAC, MenuButton, MOD, plural } from '../ui'
import { CueList } from './CueList'
import { ExportDialog } from './ExportDialog'
import { CoverDialog, LogoDialog, SpeakersDialog, VerticalDialog } from './Extras'
import { Preview } from './Preview'
import { ReviewPanel } from './ReviewPanel'
import { StylePanel } from './StylePanel'
import { Timeline } from './Timeline'
import { ClipsDialog, CutsDialog, PublishDialog, ScriptDialog } from './Tools'
import type { Zone } from '../zones'

interface Props {
  loaded: LoadedProject
  settings: PublicSettings
  run: Run
  onExport: Export
  /** Ya hay una exportación avanzando. */
  exporting: boolean
  onClose: () => void
  onSettings: () => void
  onHelp: () => void
  notify: (messages: string[], kind?: 'success' | 'info', path?: string) => void
  /** Se soltó otro video sobre el editor. */
  onOpenFiles: (files: File[]) => void
  onSettingsSaved: (settings: PublicSettings) => void
}

interface History {
  past: Project[]
  present: Project
  future: Project[]
  /** Cambios seguidos sobre lo mismo se deshacen de una vez. */
  group: string
}

export function Editor({ loaded, settings, run, onExport, exporting, onClose, onSettings, onHelp, notify, onOpenFiles, onSettingsSaved }: Props) {
  const [history, setHistory] = useState<History>({ past: [], present: loaded.project, future: [], group: '' })
  const project = history.present
  const { duration } = project.media
  const [selected, setSelected] = useState<string | null>(project.cues[0]?.id ?? null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [videoError, setVideoError] = useState('')
  /** Momento en que debe detenerse la reproducción de una sola línea. */
  const stopAt = useRef<number | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [tool, setTool] = useState<Tool | null>(null)
  const panels = usePanels()
  const [onlyDoubtful, setOnlyDoubtful] = useState(false)
  const [find, setFind] = useState('')
  const [replacement, setReplacement] = useState('')
  /** Coincidencia de la búsqueda en la que se está. */
  const [found, setFound] = useState(0)
  const [keep, setKeep] = useState(false)
  const [learned, setLearned] = useState<Correction | null>(null)
  const [clips, setClips] = useState<(Clip & { chosen: boolean })[]>([])
  /** Herramienta que se vuelve a abrir cuando termina de verse un clip. */
  const reopen = useRef<Tool | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [zone, setZone] = useState<Zone | ''>(() => (localStorage.getItem('zone') as Zone | null) ?? '')
  /** Lo último que se arrastró, para poder dejar el cambio en una sola línea. */
  const [dragged, setDragged] = useState<{ cueId: string; before: Point | undefined; own: boolean } | null>(null)
  const chooseZone = (next: Zone | '') => {
    setZone(next)
    localStorage.setItem('zone', next)
  }
  const cuts = useMemo(() => findCuts(project, loaded.peaks), [project.cues, project.cuts, project.media, loaded.peaks])
  const skip = useRef(cuts)
  skip.current = cuts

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
      // La vista previa salta lo que la exportación va a quitar.
      const cut = el && skip.current.find((c) => el.currentTime >= c.start && el.currentTime < c.end - 0.05)
      if (cut) el.currentTime = cut.end
      if (el) setTime(el.currentTime)
      frame = requestAnimationFrame(tick)
    }
    if (playing) tick()
    return () => cancelAnimationFrame(frame)
  }, [playing])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Con una ventana o un menú abierto, los atajos no deben actuar por detrás.
      const target = e.target as HTMLElement
      if (document.querySelector('dialog[open]') || target.closest('[role=menu]')) return
      if (reviewing && !e.ctrlKey && !e.metaKey && !e.altKey && reviewKey(e)) return
      const typing = target.matches('input:not([type=range]):not([type=checkbox]), textarea, select')
      const mod = e.ctrlKey || e.metaKey
      const letter = e.key.toLowerCase()
      const run = (command: Command) => {
        e.preventDefault()
        dispatch(command, 'key')
      }

      if (e.code === 'Space' && (MAC ? e.altKey : e.ctrlKey)) run('listen')
      else if (mod && letter === 'e') run(e.shiftKey ? 'export' : 'quick-export')
      else if (mod && letter === 'f') run('find')
      else if (mod && (e.key === '1' || e.key === '2')) run(e.key === '1' ? 'toggle-lines' : 'toggle-style')
      else if (mod && letter === 'enter') run('confirm')
      else if (mod) {
        // Dentro de un campo, deshacer es cosa del campo.
        if (!typing && (letter === 'z' || letter === 'y')) run(letter === 'y' || e.shiftKey ? 'redo' : 'undo')
      } else if (typing || e.altKey) return
      else if (letter === 'i') run('start-here')
      else if (letter === 'o') run('end-here')
      // Las flechas ya tienen su uso en controles, pestañas y la barra de posición.
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !target.matches('input, [role=tab]')) {
        run(e.key === 'ArrowUp' ? 'previous' : 'next')
      } else if (e.code === 'Space' && !target.matches('button:focus-visible')) {
        e.preventDefault()
        // Si no, el espacio volvería a pulsar el último botón usado.
        target.blur()
        toggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const openTool = (name: Tool) => {
    video.current?.pause()
    // La búsqueda vive en el panel de líneas y recorre todas.
    if (name === 'replace') {
      panels.show('lines')
      setOnlyDoubtful(false)
    }
    setTool(name)
  }

  const step = (by: number) => {
    const lines = only ? project.cues.filter((c) => only.has(c.id)) : project.cues
    const at = lines.findIndex((c) => c.id === selected)
    const next = lines[at < 0 ? 0 : at + by]
    if (!next) return
    select(next)
    // Quien recorre la lista con el teclado sigue en ella.
    if (document.activeElement?.closest('.cues')) requestAnimationFrame(() => document.querySelector<HTMLElement>('.cues > li.selected')?.focus())
  }

  const splitAt = (cue: Cue, cursor: number | null) => {
    const parts = splitCue(cue, cursor)
    if (parts) setCues(project.cues.flatMap((c) => (c.id === cue.id ? parts : [c])))
  }
  const mergeNext = (cue: Cue) => {
    const i = project.cues.findIndex((c) => c.id === cue.id)
    if (project.cues[i + 1]) setCues([...project.cues.slice(0, i), mergeCues(cue, project.cues[i + 1]), ...project.cues.slice(i + 2)])
  }

  useCommands((command) => {
    const cue = project.cues.find((c) => c.id === selected)
    const field = document.activeElement
    const typing = field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === 'text')
    if (command.startsWith('tool:')) openTool(command.slice(5) as Tool)
    else if (command.startsWith('translate:')) {
      if (settings.hasAnthropicKey) void translate(command.slice(10) as Language)
      else onSettings()
    } else if (command === 'undo' || command === 'redo') {
      if (typing) document.execCommand(command)
      else if (command === 'undo') undo()
      else redo()
    } else if (command === 'home') onClose()
    else if (command === 'export') setChoosing(true)
    else if (command === 'quick-export') void quickExport()
    else if (command === 'find') openTool('replace')
    else if (command === 'toggle-lines') panels.toggle('lines')
    else if (command === 'toggle-style') panels.toggle('style')
    else if (command === 'import') void importLines()
    else if (command === 'previous') step(-1)
    else if (command === 'next') step(1)
    else if (command === 'start-here' || command === 'end-here' || command === 'listen' || command === 'confirm') {
      if (!cue) return true
      if (command === 'listen') listen(cue)
      else if (command === 'confirm') confirmCue(cue)
      else replace(command === 'start-here' ? retime(cue, time, cue.end, duration) : retime(cue, cue.start, time, duration))
    } else if (command === 'split') {
      if (cue) splitAt(cue, field instanceof HTMLTextAreaElement ? field.selectionStart : null)
    } else if (command === 'merge') {
      if (cue) mergeNext(cue)
    } else if (command === 'delete') {
      if (cue) setCues(project.cues.filter((c) => c.id !== cue.id))
    } else return false
    return true
  })

  /** En la revisión bastan dos teclas: Intro da por buena la línea y espacio la oye desde el principio. */
  const reviewKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement
    if (e.key === 'Escape') {
      setReviewing(false)
      return true
    }
    if (target.matches('textarea, input, select, button:focus-visible')) return false
    const cue = project.cues.find((c) => c.id === selected)
    if (!cue || (e.key !== 'Enter' && e.code !== 'Space')) return false
    e.preventDefault()
    if (e.key === 'Enter') confirmCue(cue)
    else listen(cue)
    return true
  }

  /** Como saldrá: con medidas verticales si hay reencuadre. */
  const shown = useMemo(() => view(project), [project])
  const maxChars = maxCharsPerLine(shown.media.width, shown.media.height, project.style.fontSize)
  const issues = useMemo(
    () => new Map(project.cues.map((c, i) => [c.id, allIssues(c, project.cues[i + 1], maxChars, project.display)])),
    [project.cues, project.display, maxChars]
  )
  const doubtful = project.cues.filter((c) => issues.get(c.id)!.length)
  const ass = useMemo(() => toAss(shown), [shown])
  const filtering = onlyDoubtful && doubtful.length > 0
  /** La línea abierta se queda aunque deje de tener dudas, para no perderla mientras se corrige. */
  const only = useMemo(
    () => (filtering ? new Set(project.cues.filter((c) => c.id === selected || issues.get(c.id)!.length).map((c) => c.id)) : undefined),
    [filtering, project.cues, issues, selected]
  )
  const active = project.cues.find((c) => time >= c.start && time < c.end)?.id ?? null

  // Durante la reproducción la lista sigue al video, salvo mientras se escribe.
  useEffect(() => {
    if (playing && active && !document.activeElement?.matches('textarea, input.time')) setSelected(active)
  }, [active, playing])

  const current = project.cues.find((c) => c.id === selected) ?? null
  // En la revisión cada línea se oye sola al llegar a ella.
  useEffect(() => {
    if (reviewing && current && !current.confirmed) listen(current)
  }, [reviewing, selected])

  /** Reemplaza las líneas por las de un archivo ya hecho; se puede deshacer. */
  const importLines = async () => {
    video.current?.pause()
    const cues = await run(() => window.api.readSubtitles(project))
    if (!cues) return
    const ok = await ask({
      title: `¿Reemplazar las líneas actuales por las ${cues.length} del archivo?`,
      detail: 'Puedes deshacerlo.',
      ok: 'Reemplazar'
    })
    if (!ok) return
    commit({ ...latest.current, cues, translationLanguage: null, display: 'original' })
    setSelected(cues[0].id)
  }

  const startReview = () => {
    panels.show('lines')
    const from = project.cues.findIndex((c) => c.id === selected)
    const first = doubtful.find((c) => project.cues.indexOf(c) >= from) ?? doubtful[0]
    if (!first) return
    setSelected(first.id)
    setTool(null)
    setReviewing(true)
  }

  const shownCue = project.cues.find((c) => c.id === active) ?? null
  const box = shownCue ? subtitleBox(shownCue, shown) : null
  const code = shownCue ? emojiFor(shownCue, project) : null
  const emoji = shownCue && code ? { code, ...emojiPlace(shownCue, shown) } : null
  const crop = project.reframe ? { x: cameraAt(project, time), width: cropFraction(project.media) } : null
  /** Dónde queda «izquierda» y «derecha» en este video. */
  const sides = useMemo(
    () =>
      project.reframe && {
        left: project.reframe.people[0] ?? 0.2,
        center: 0.5,
        right: project.reframe.people.length > 1 ? project.reframe.people.at(-1)! : 0.8
      },
    [project.reframe]
  )

  const move = (pos: Point) => {
    if (!shownCue) return
    if (shownCue.pos) replace({ ...shownCue, pos }, `drag-${shownCue.id}`)
    else commit({ ...project, style: { ...project.style, pos } }, 'drag')
  }
  const moved = (before: Point | undefined) => shownCue && setDragged({ cueId: shownCue.id, before, own: !!shownCue.pos })
  /** Devuelve las demás líneas a su sitio y deja el nuevo solo en esta. */
  const onlyThis = () => {
    const cue = project.cues.find((c) => c.id === dragged?.cueId)
    if (!cue || !project.style.pos) return
    const cues = project.cues.map((c) => (c.id === cue.id ? { ...c, pos: project.style.pos } : c))
    commit({ ...project, cues, style: { ...project.style, pos: dragged!.before } })
    setDragged(null)
  }
  const backToGeneral = () => {
    const cue = project.cues.find((c) => c.id === dragged?.cueId)
    if (cue) replace({ ...cue, pos: undefined })
    setDragged(null)
  }

  /** Al cambiar la forma del video se parten las líneas que ya no caben. */
  const reframe = (next: Project['reframe']) => {
    const changed = view({ ...project, reframe: next })
    const max = maxCharsPerLine(changed.media.width, changed.media.height, project.style.fontSize)
    const long = (cue: Cue) => wrapText(shownText(cue, project.display), max).length > 2
    const cues = next ? splitLong(project.cues, long) : project.cues.map((c) => ({ ...c, focus: undefined }))
    commit({ ...project, reframe: next, cues })
    setDragged(null)
  }

  const useProfile = (profile: Profile) => {
    commit(applyProfile(project, profile))
    chooseZone(profile.zone)
    setDragged(null)
  }

  const profile = profileOf(project.destination)
  /** Lo que repite el botón de un clic: lo último exportado o lo que pide el destino. */
  const quick =
    lastExport(project.destination) ??
    (profile && { kinds: profile.kinds, versions: [project.display], resolution: profile.resolution, cut: true })

  const quickExport = async () => {
    if (!quick) return setChoosing(true)
    const versions = quick.versions.filter((v) => v === 'original' || project.translationLanguage)
    const request: ExportRequest = {
      ...quick,
      versions: versions.length ? versions : [project.display],
      cut: quick.cut && cuts.length > 0,
      project,
      repeat: true
    }
    const left = doubtful.length ? ` Quedaban ${plural(doubtful.length, 'línea', 'líneas')} por revisar.` : ''
    const result = await onExport(() => window.api.export(request), `¡Listo!${left}`)
    if (!result) return
    rememberExport(project.destination, quick)
    if (!result.background) notify([`Exportado: ${result.path.split(/[\\/]/).pop()}.${left}`], 'success', result.path)
  }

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
    const yes = await ask({
      title: `Traducir al ${to === 'en' ? 'inglés' : 'español'}`,
      detail: `El texto se envía a Claude y se cobra en tu cuenta de Anthropic.${complete ? ' La traducción que ya tienes se reemplaza, con los cambios que le hiciste.' : ''}`,
      ok: 'Traducir'
    })
    if (!yes) return
    const glossary = localStorage.getItem('glossary') ?? ''
    const result = await run(() => window.api.translate(project, to, glossary))
    if (result) {
      commit(result.project)
      notify(result.warnings)
    }
  }

  const pause = () => video.current?.pause()

  /** No entra en deshacer: los textos se guardan en todos los pasos para no perderlos. */
  const setTexts = (publish: Project['publish']) =>
    setHistory((h) => {
      const add = (p: Project) => ({ ...p, publish })
      return { ...h, past: h.past.map(add), present: add(h.present), future: h.future.map(add) }
    })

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
  const matches = useMemo(() => (tool === 'replace' ? findMatches(project.cues, find) : []), [tool, project.cues, find])
  const match = matches.length ? matches[Math.min(found, matches.length - 1)] : undefined
  const goTo = (at: number) => {
    if (!matches.length) return
    const next = (at + matches.length) % matches.length
    setFound(next)
    const cue = project.cues.find((c) => c.id === matches[next].cueId)!
    select(cue)
  }
  const learnReplacement = () => keep && replacement.trim() && remember({ from: find.trim(), to: replacement.trim() })
  const replaceEvery = () => {
    setCues(replaceAll(project.cues, find, replacement))
    learnReplacement()
  }
  const replaceThis = () => {
    if (!match) return
    setCues(replaceOne(project.cues, match, find, replacement))
    learnReplacement()
  }
  const playClip = (clip: Clip) => {
    setTool(null)
    reopen.current = 'clips'
    listen({ id: '', text: '', words: [], doubts: [], start: clip.start, end: clip.end })
  }
  const longLines = useMemo(() => project.cues.filter(tooLong).length, [project.cues, project.display, maxChars])

  const setDisplay = (display: Display) => commit({ ...project, display })

  const resizeLines = useStable((width?: number) => panels.resize('lines', width))
  const resizeStyle = useStable((width?: number) => panels.resize('style', width))
  const onEditing = useStable(pause)
  const onConfirm = useStable(confirmCue)
  const onListen = useStable(listen)
  const onSelect = useStable(select)
  const onChange = useStable((cue: Cue) => {
    const before = project.cues.find((c) => c.id === cue.id)!
    const typed = cue.text !== before.text || cue.translation !== before.translation
    // Quien corrige el texto ya lo ha revisado.
    replace(typed ? { ...cue, doubts: [] } : cue, typed ? `text-${cue.id}` : '')
  })
  const onTimes = useStable((cue: Cue, start: number, end: number) => replace(retime(cue, start, end, duration)))
  const onStart = useStable((cue: Cue) => replace(retime(cue, time, cue.end, duration)))
  const onEnd = useStable((cue: Cue) => replace(retime(cue, cue.start, time, duration)))
  const onSplit = useStable(splitAt)
  const onMerge = useStable(mergeNext)
  const onDelete = useStable((cue: Cue) => setCues(project.cues.filter((c) => c.id !== cue.id)))
  const onStyle = useStable((style: Project['style'], group?: string) => commit({ ...project, style }, group))
  const onKeywords = useStable((keywords: string) => commit({ ...project, keywords }, 'keywords'))
  const onSplitLong = useStable(() => setCues(splitLong(project.cues, tooLong)))
  const onRedistribute = useStable((max: number | null) => setCues(redistribute(project.cues, max, tooLong)))
  const onProfile = useStable(useProfile)
  const onEmojis = useStable((emojis: boolean) => commit({ ...project, emojis }))
  const onVertical = useStable(() => setTool('vertical'))

  return (
    <div
      className={`editor ${panels.className}`}
      style={panels.style}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const files = [...e.dataTransfer.files]
        if (!files.length) return
        void ask({ title: '¿Cerrar este video y abrir el nuevo?', detail: 'Los cambios ya están guardados.', ok: 'Abrir el nuevo' }).then(
          (yes) => yes && onOpenFiles(files)
        )
      }}
    >
      <header>
        <button className="ghost" onClick={onClose}>
          <ChevronLeft />
          Inicio
        </button>
        <strong title={project.videoPath}>{project.name}</strong>
        <button
          className="icon ghost"
          onClick={() => panels.toggle('lines')}
          aria-pressed={panels.shown('lines')}
          aria-label="Panel de líneas"
          title={`Mostrar u ocultar las líneas (${MOD}1)`}
        >
          <PanelLeft />
        </button>
        <button
          className="icon ghost"
          onClick={() => panels.toggle('style')}
          aria-pressed={panels.shown('style')}
          aria-label="Panel de estilo"
          title={`Mostrar u ocultar el estilo (${MOD}2)`}
        >
          <PanelRight />
        </button>
        <button className="icon ghost" onClick={undo} disabled={!history.past.length} aria-label="Deshacer" title={`Deshacer (${MOD}Z)`}>
          <Undo2 />
        </button>
        <button
          className="icon ghost"
          onClick={redo}
          disabled={!history.future.length}
          aria-label="Rehacer"
          title={`Rehacer (${MAC ? '⇧⌘Z' : 'Ctrl+Mayús+Z'})`}
        >
          <Redo2 />
        </button>
        <span className="grow" />
        <MenuButton
          label="Herramientas"
          icon={<Wrench />}
          items={[
            ...(['en', 'es'] as const).map((to) => ({
              label: to === 'en' ? 'Traducir al inglés…' : 'Traducir al español…',
              icon: <Languages />,
              hint: '',
              separator: false,
              onSelect: () => (settings.hasAnthropicKey ? void translate(to) : onSettings())
            })),
            {
              label: 'Importar subtítulos…',
              icon: <FolderInput />,
              hint: '',
              separator: false,
              onSelect: () => void importLines()
            },
            ...(
              [
                ['replace', 'Buscar y reemplazar', <Search />, `${MOD}F`, true],
                ['cuts', 'Recortar silencios y muletillas', <Scissors />],
                ['script', 'Aplicar un guion', <FileText />],
                ['vertical', 'Vertical automático', <Smartphone />, '', true],
                ['speakers', 'Color por persona', <Users />],
                ['logo', 'Logo del canal', <Stamp />],
                ['clips', 'Sacar clips', <Clapperboard />, '', true],
                ['cover', 'Portada con título', <Image />],
                ['publish', 'Textos para publicar', <Megaphone />]
              ] as const
            ).map(([name, label, icon, hint, separator]) => ({
              label,
              icon,
              hint,
              separator,
              onSelect: () => openTool(name)
            }))
          ]}
        />
        {!MAC && <MenuButton
          compact
          label="Ajustes y ayuda"
          icon={<Ellipsis />}
          className="app-menu"
          items={[
            { label: 'Ajustes…', icon: <Settings />, hint: `${MOD},`, onSelect: onSettings },
            { label: 'Ayuda', icon: <CircleHelp />, onSelect: onHelp }
          ]}
        />}
        {quick && (
          <button
            className="icon"
            onClick={() => void quickExport()}
            aria-label="Exportar como la última vez"
            title={`Exportar de una vez: ${exportSummary(quick)} (${MOD}E)`}
          >
            <Zap />
          </button>
        )}
        <button className="primary" onClick={() => setChoosing(true)}>
          <Download />
          Exportar
        </button>
      </header>

      <section className="left">
        <Splitter side="lines" onResize={resizeLines} />
        {reviewing && (
          <ReviewPanel
            cue={current && (!current.confirmed || doubtful.length) ? current : null}
            pending={doubtful.length}
            issues={(current && issues.get(current.id)) || []}
            display={project.display}
            onChange={(cue) => replace({ ...cue, doubts: [] }, `text-${cue.id}`)}
            onConfirm={() => current && confirmCue(current)}
            onListen={() => current && listen(current)}
            onSkip={nextDoubt}
            onExit={() => setReviewing(false)}
          />
        )}
        {!reviewing && (
          <>
        <div className="summary">
          {doubtful.length ? (
            <button className="pending" onClick={startReview} title="Recorre solo las líneas dudosas">
              <ListChecks />
              Revisar {doubtful.length}
            </button>
          ) : (
            <span className="ok">Nada pendiente de revisar</span>
          )}
          <span className="grow" />
          {project.translationLanguage && (
            <select aria-label="Mostrar" title="Qué texto se muestra" value={project.display} onChange={(e) => setDisplay(e.target.value as Display)}>
              <option value="original">Original</option>
              <option value="translation">Traducción</option>
              <option value="bilingual">Bilingüe</option>
            </select>
          )}
          <button
            onClick={addCue}
            disabled={!!active}
            title={active ? 'Ya hay una línea en este momento del video' : 'Agrega una línea en el punto actual del video'}
          >
            <Plus />
            Línea
          </button>
        </div>
        {doubtful.length > 0 && tool !== 'replace' && (
          <div className="segmented filter" role="radiogroup" aria-label="Qué líneas se ven">
            {[false, true].map((value) => (
              <label key={String(value)}>
                <input type="radio" name="filter" checked={filtering === value} onChange={() => setOnlyDoubtful(value)} />
                <span>{value ? `Con dudas (${doubtful.length})` : `Todas (${project.cues.length})`}</span>
              </label>
            ))}
          </div>
        )}
        {tool === 'replace' && (
          <div className="replace" onKeyDown={(e) => e.key === 'Escape' && setTool(null)}>
            <div className="find">
              <input
                autoFocus
                placeholder="Buscar"
                value={find}
                onChange={(e) => {
                  setFind(e.target.value)
                  setFound(0)
                }}
                // Enter pasa a la siguiente coincidencia; con Mayús, a la anterior.
                onKeyDown={(e) => e.key === 'Enter' && goTo(found + (e.shiftKey ? -1 : 1))}
              />
              <span className="muted">{find.trim() && (matches.length ? `${Math.min(found, matches.length - 1) + 1} de ${matches.length}` : 'Nada')}</span>
              <button className="icon ghost" onClick={() => goTo(found - 1)} disabled={!matches.length} aria-label="Anterior" title="Anterior (Mayús+Intro)">
                <ChevronUp />
              </button>
              <button className="icon ghost" onClick={() => goTo(found + 1)} disabled={!matches.length} aria-label="Siguiente" title="Siguiente (Intro)">
                <ChevronDown />
              </button>
              <button className="icon ghost" onClick={() => setTool(null)} aria-label="Cerrar la búsqueda" title="Cerrar (Esc)">
                <X />
              </button>
            </div>
            <input placeholder="Reemplazar por" value={replacement} onChange={(e) => setReplacement(e.target.value)} />
            <label className="inline">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
              Recordar para próximos videos
            </label>
            <div className="actions">
              <span className="grow" />
              <button disabled={!match} onClick={replaceThis}>
                Reemplazar
              </button>
              <button className="primary" disabled={!matches.length} onClick={replaceEvery}>
                Reemplazar todo
              </button>
            </div>
          </div>
        )}
        <CueList
          onLearn={setLearned}
          translated={!!project.translationLanguage}
          only={only}
          onEditing={onEditing}
          onConfirm={onConfirm}
          onListen={onListen}
          cues={project.cues}
          issues={issues}
          display={project.display}
          selected={selected}
          active={active}
          onSelect={onSelect}
          emojis={!!project.emojis}
          speakers={project.speakers}
          sides={sides}
          find={tool === 'replace' ? find : ''}
          match={match}
          onChange={onChange}
          onTimes={onTimes}
          onStart={onStart}
          onEnd={onEnd}
          onSplit={onSplit}
          onMerge={onMerge}
          onDelete={onDelete}
        />
        {learned && (
          <div className="learned" role="status">
            <span>
              ¿Recordar «{learned.from}» → «{learned.to}» para otros videos?
            </span>
            <button
              className="primary"
              onClick={() => {
                remember(learned)
                setLearned(null)
              }}
            >
              Recordar
            </button>
            <button onClick={() => setLearned(null)}>No</button>
          </div>
        )}
          </>
        )}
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
          if (!p && reopen.current) {
            setTool(reopen.current)
            reopen.current = null
          }
        }}
        onError={() => setVideoError('La vista previa no puede reproducir este video.')}
        media={shown.media}
        crop={crop}
        style={project.style}
        emoji={emoji}
        logo={project.logo && settings.logo ? { ...project.logo, url: settings.logo } : null}
        zone={zone}
        onZone={chooseZone}
        box={box}
        onMargin={(margin) => commit({ ...project, style: { ...project.style, margin, pos: undefined } })}
        onMove={move}
        onMoveEnd={moved}
        own={!!shownCue?.pos}
        dragged={dragged && shownCue?.id === dragged.cueId ? (dragged.own ? 'one' : 'all') : null}
        onOnlyThis={onlyThis}
        onGeneral={backToGeneral}
        onKeep={() => setDragged(null)}
      />

      <StylePanel
        onResize={resizeStyle}
        style={project.style}
        display={project.display}
        onChange={onStyle}
        keywords={project.keywords ?? ''}
        onKeywords={onKeywords}
        longLines={longLines}
        onSplitLong={onSplitLong}
        onRedistribute={onRedistribute}
        destination={project.destination}
        onProfile={onProfile}
        emojis={!!project.emojis}
        onEmojis={onEmojis}
        suggestVertical={project.destination === 'redes' && !project.reframe && canReframe(project.media)}
        onVertical={onVertical}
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
        cuts={cuts}
      />

      {tool === 'vertical' && <VerticalDialog project={project} run={run} onChange={reframe} onClose={() => setTool(null)} />}
      {tool === 'speakers' && <SpeakersDialog project={project} run={run} onChange={commit} onClose={() => setTool(null)} />}
      {tool === 'logo' && (
        <LogoDialog
          project={project}
          settings={settings}
          run={run}
          onSettings={onSettingsSaved}
          onChange={(logo, group) => commit({ ...latest.current, logo }, group)}
          onClose={() => setTool(null)}
        />
      )}
      {tool === 'cover' && <CoverDialog project={project} time={time} run={run} notify={notify} onClose={() => setTool(null)} />}
      {(saveError || videoError) && <div className="save-error">{saveError || videoError}</div>}
      {choosing && (
        <ExportDialog
          project={project}
          cuts={cuts}
          pending={doubtful.length}
          onExport={onExport}
          exporting={exporting}
          initial={quick}
          onReview={() => {
            setChoosing(false)
            startReview()
          }}
          onClose={() => setChoosing(false)}
        />
      )}
      {tool === 'cuts' && <CutsDialog project={project} cuts={cuts} onChange={(c) => commit({ ...project, cuts: c }, 'cuts')} onClose={() => setTool(null)} />}
      {tool === 'script' && <ScriptDialog cues={project.cues} onApply={setCues} onClose={() => setTool(null)} />}
      {tool === 'publish' &&
        (settings.hasAnthropicKey ? (
          <PublishDialog project={project} run={run} onTexts={setTexts} onClose={() => setTool(null)} />
        ) : (
          <Dialog title="Textos para publicar" onClose={() => setTool(null)}>
            <p>Para escribir los textos agrega tu clave de Anthropic en Ajustes.</p>
            <Actions
              main={
                <button
                  className="primary"
                  onClick={() => {
                    setTool(null)
                    onSettings()
                  }}
                >
                  Abrir Ajustes
                </button>
              }
              cancel={<button onClick={() => setTool(null)}>Cerrar</button>}
            />
          </Dialog>
        ))}
      {tool === 'clips' && (
        <ClipsDialog
          project={project}
          time={time}
          clips={clips}
          setClips={setClips}
          hasKey={settings.hasAnthropicKey}
          cut={cuts.length > 0}
          run={run}
          onExport={onExport}
          exporting={exporting}
          onPlay={playClip}
          onSettings={onSettings}
          onClose={() => setTool(null)}
        />
      )}
    </div>
  )
}
