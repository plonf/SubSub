// Recorre el flujo completo sin ventana. Lo usan las compilaciones automáticas para
// comprobar el instalador en Windows y Mac: SubSub --self-test=<carpeta>
import { app } from 'electron'
import { spawnSync } from 'node:child_process'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emojiFor } from '../shared/emoji'
import { assignSpeakers } from '../shared/speakers'
import { toSrt } from '../shared/srt'
import { PRESETS } from '../shared/styles'
import { findFraming } from './faces'
import { burn, cover, probe } from './ffmpeg'
import { ensureModels, modelPaths } from './models'
import { binary } from './paths'
import { findSpeakers, processVideo } from './pipeline'

export async function selfTest(dir: string): Promise<void> {
  const lines: string[] = []
  const log = (line: string) => {
    lines.push(line)
    console.log(line)
  }
  let code = 0
  try {
    await mkdir(dir, { recursive: true })
    const signal = new AbortController().signal
    let last = ''
    await ensureModels('es', signal, (stage) => {
      if (stage !== last) log((last = stage))
    })

    // El paquete del modelo trae un audio de muestra en español.
    const sample = join(modelPaths('es').general!.encoder, '..', 'test_wavs', 'es.wav')
    const video = join(dir, 'muestra.mp4')
    const made = spawnSync(binary('ffmpeg'), ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x334455:s=1280x720:r=30', '-i', sample, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video], { encoding: 'utf8' })
    if (made.status !== 0) throw new Error(`ffmpeg: ${made.stderr || made.error}`)

    const media = await probe(video)
    const { project } = await processVideo(
      { videoPath: video, name: 'muestra.mp4', media, existingProjectId: null },
      { engine: 'local', language: 'es', review: false, translateTo: null, style: PRESETS.find((s) => s.name === 'Karaoke')!.style, glossary: '' },
      signal,
      () => {}
    )
    const srt = toSrt(project)
    log(srt)
    if (!/país/i.test(srt)) throw new Error('La transcripción no contiene lo esperado.')
    const turns = await findSpeakers(project, null, signal, () => {})
    const voices = assignSpeakers(project, turns)
    log(`Voces distinguidas: ${voices.speakers!.length}`)

    // Con emojis hay imágenes encima del video, además de los subtítulos.
    const decorated = { ...voices, emojis: true }
    if (!decorated.cues.some((c) => emojiFor(c, decorated))) throw new Error('No se eligió ningún emoji.')
    const poster = join(dir, 'portada.jpg')
    await cover(decorated, { time: 1, title: 'Portada', style: project.style }, poster)
    log(`Portada: ${(await stat(poster)).size} bytes`)

    const out = join(dir, 'muestra-subtitulada.mp4')
    await burn(decorated, out, 'original', { signal })
    log(`Video exportado: ${(await stat(out)).size} bytes`)

    const short = join(dir, 'muestra-recortada.mp4')
    await burn(decorated, short, 'original', { signal, cuts: [{ start: 1, end: 3 }] })
    const saved = media.duration - (await probe(short)).duration
    log(`Recortado: ${saved.toFixed(2)} s menos`)
    if (Math.abs(saved - 2) > 0.2) throw new Error('El recorte no quitó lo esperado.')
    // El video de prueba no tiene caras: basta con ver que el detector arranca y lo dice.
    const found = await findFraming(project, signal, () => {}).then(
      () => 'encontró caras donde no hay',
      (e: Error) => e.message
    )
    log(`Detector de caras: ${found}`)
    if (!/ninguna cara/.test(found)) throw new Error('El detector de caras no funcionó.')

    const vertical = join(dir, 'muestra-vertical.mp4')
    const keys: [number, number][] = [[0, 0.3], [1, 0.3], [1, 0.7]]
    await burn({ ...decorated, reframe: { keys, people: [] } }, vertical, 'original', { signal, cuts: [{ start: 2, end: 3 }] })
    const size = await probe(vertical)
    log(`Vertical: ${size.width}×${size.height}`)
    if (size.width !== 1080 || size.height !== 1920) throw new Error('El vertical no salió con las medidas esperadas.')
    log('AUTOPRUEBA CORRECTA')
  } catch (error) {
    code = 1
    log(`AUTOPRUEBA FALLIDA: ${error instanceof Error ? error.stack : error}`)
  }
  await writeFile(join(dir, 'resultado.txt'), lines.join('\n'))
  app.exit(code)
}
