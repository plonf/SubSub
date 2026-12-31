# SubSub

Subtitulador de videos en español e inglés para Windows y Mac. Transcribe, marca lo dudoso,
traduce, permite editar y exporta el video ya subtitulado.

## Instalar

Ve a **[Releases](https://github.com/plonf/SubSub/releases/latest)** y descarga:

- **Windows:** `SubSub-Windows.exe`. Ábrelo con doble clic. Si aparece "Windows protegió su PC",
  pulsa **Más información → Ejecutar de todas formas**.
- **Mac (chip M1 o posterior):** `SubSub-Mac.dmg`. Ábrelo y arrastra SubSub a Aplicaciones.
  La primera vez macOS lo bloqueará: ve a **Ajustes del Sistema → Privacidad y seguridad**
  y pulsa **Abrir igualmente**.

Esos avisos aparecen porque la app no tiene un certificado de pago.

Solo se instala una vez: cuando hay una versión nueva, la app lo avisa y se actualiza sola con
**Actualizar ahora**. Tus proyectos y ajustes se conservan.

## Usar

La primera vez se abre una guía corta; puedes volver a verla con **Ayuda**.

1. Arrastra un video (o varios, para procesarlos en cola).
2. Indica el idioma que se habla (**Español**, **Inglés** o mezclado), di para dónde es el video
   (**Redes**, **YouTube**, **Curso** o **Personalizado**) y pulsa **Subtitular**.
3. Pulsa **Revisar** para recorrer solo lo dudoso: cada línea se oye sola, **Intro** la da por buena y
   **Espacio** la repite.
4. Elige estilo y animación en el panel derecho. Arrastra el subtítulo sobre el video para moverlo,
   todas las líneas o solo una.
5. En la línea de tiempo arrastra cada subtítulo o sus bordes.
6. Pulsa **Exportar**: video MP4, SRT, VTT, ASS o texto, varios a la vez y en cada idioma. El botón
   del rayo (Ctrl+E o ⌘E) repite la última exportación en la misma carpeta.

Para pasar un video horizontal a vertical: **Herramientas → Vertical automático**. La cámara sigue a
quien mueve la boca y, en la duda, a la cara más grande; en cada línea puedes forzar izquierda, centro
o derecha.

Los paneles de los lados se pueden ensanchar u ocultar, y sobre la lista puedes ver solo las líneas
con dudas. Si ya tienes un SRT o VTT, **Herramientas → Importar subtítulos** cambia las líneas por las
del archivo.

La exportación avanza en una esquina y mientras tanto puedes seguir trabajando. Los atajos están en
**Ayuda** (Espacio, flechas, I / O, Ctrl o ⌘ con Intro, O, E y coma) y en Mac también en la barra de
menús.

En **Herramientas**: buscar y reemplazar, recortar silencios y muletillas, aplicar un guion, sacar
clips, escribir los textos para publicar, dar un color a cada persona, poner el logo de tu canal y
crear la portada con título. También puedes importar un SRT o VTT ya hecho, y activar los **emojis**
según las palabras.

La primera transcripción en cada idioma descarga su modelo de voz: unos 920 MB para español,
480 MB para inglés y 490 MB para mezclado (español y mezclado comparten parte). Separar voces
descarga otros 37 MB la primera vez.
Los proyectos se guardan solos y aparecen en **Recientes**, donde también puedes eliminarlos. Si
mueves o renombras un video, al abrir su proyecto podrás buscarlo.

## Claves opcionales (de pago por uso)

Transcribir en tu computadora es gratis y nada sale de ella. Estas funciones usan servicios
externos y se configuran en **Ajustes**:

| Función | Servicio | Qué se envía | Dónde crear la clave |
|---|---|---|---|
| Corregir, traducir, textos para publicar y proponer clips | Claude (Anthropic) | El texto | [console.anthropic.com](https://console.anthropic.com) |
| Transcripción alternativa | ElevenLabs Scribe | El audio | [elevenlabs.io](https://elevenlabs.io) |

La suscripción de claude.ai no incluye el uso de la API: se paga aparte.

## Límites de esta versión

- La marca **Revisar** no detecta todos los errores. Conviene una lectura antes de publicar.
- Con música fuerte o varias personas hablando a la vez, la transcripción empeora.
- Los videos HDR (algunos iPhone) pueden exportarse con colores apagados.
- En Mac, solo chips M1 o posteriores.
- Las zonas seguras de Reels, TikTok y Shorts son medidas aproximadas.
- Distinguir quién habla es una estimación, tanto en los colores como en el vertical automático:
  conviene revisar el resultado.
- El vertical automático recorta una franja del video: pierde los lados y, desde 1080p, se amplía.

## Para desarrollo

```bash
npm ci
npm run ffmpeg   # descarga FFmpeg para tu plataforma
npm run dev
npm test && npm run typecheck
```

- `src/shared`: segmentación, revisiones y formatos de subtítulos (sin Electron).
- `src/main`: FFmpeg, transcripción, Claude y almacenamiento de proyectos.
- `src/renderer`: interfaz en React; la vista previa usa libass, igual que la exportación.

Cada cambio en `main` compila los instaladores, los prueba y los publica
(`.github/workflows/build.yml`).

## Componentes de terceros

[FFmpeg](https://ffmpeg.org) (GPL; binarios de
[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static), con su código fuente), libass vía [JASSUB](https://github.com/ThaUnknown/jassub),
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0),
NVIDIA Parakeet TDT 0.6B v2 y v3 y FastConformer en español (CC-BY-4.0), Silero VAD (MIT) y las fuentes Poppins, Montserrat,
Lato, Anton y Bebas Neue (SIL OFL, licencias en `resources/fonts`). Para separar voces,
pyannote segmentation 3.0 (MIT) y CAM++ de 3D-Speaker (Apache-2.0). Para el vertical automático,
[Ultra-Light-Fast-Generic-Face-Detector](https://github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB) (MIT)
sobre ONNX Runtime (MIT). Los emojis son imágenes de
[Noto Emoji](https://github.com/googlefonts/noto-emoji) (Apache-2.0).
