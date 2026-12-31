# SubSub

Subtitulador de videos en español e inglés para Windows y Mac. Transcribe, marca lo dudoso,
traduce, permite editar y exporta el video ya subtitulado.

## Instalar

Ve a **[Releases](https://github.com/plonf/SubSub/releases)** y descarga:

- **Windows:** `SubSub-Windows.exe`. Ábrelo con doble clic. Si aparece "Windows protegió su PC",
  pulsa **Más información → Ejecutar de todas formas**.
- **Mac (chip M1 o posterior):** `SubSub-Mac.dmg`. Ábrelo y arrastra SubSub a Aplicaciones.
  La primera vez macOS lo bloqueará: ve a **Ajustes del Sistema → Privacidad y seguridad**
  y pulsa **Abrir igualmente**.

Esos avisos aparecen porque la app no tiene un certificado de pago.

## Usar

La primera vez se abre una guía corta; puedes volver a verla con **Ayuda**.

1. Arrastra un video a la ventana.
2. Indica el idioma que se habla (**Español**, **Inglés** o mezclado), elige el estilo y pulsa **Subtitular**.
3. Revisa las líneas marcadas con **Revisar**. Corrige el texto o pulsa **Está bien**.
4. Ajusta fuente, tamaño, colores, posición y transición en el panel derecho.
5. En la línea de tiempo puedes arrastrar cada subtítulo o sus bordes.
6. Pulsa **Exportar**: video MP4 con los subtítulos grabados, subtítulos SRT, VTT o ASS, o texto
   con o sin tiempos.

La primera transcripción en cada idioma descarga su modelo de voz: unos 920 MB para español,
480 MB para inglés y 490 MB para mezclado (español y mezclado comparten parte).
Los proyectos se guardan solos y aparecen en **Recientes**, donde también puedes eliminarlos. Si
mueves o renombras un video, al abrir su proyecto podrás buscarlo.

## Claves opcionales (de pago por uso)

Transcribir en tu computadora es gratis y nada sale de ella. Estas funciones usan servicios
externos y se configuran en **Ajustes**:

| Función | Servicio | Qué se envía | Dónde crear la clave |
|---|---|---|---|
| Corregir y traducir | Claude (Anthropic) | El texto | [console.anthropic.com](https://console.anthropic.com) |
| Transcripción alternativa | ElevenLabs Scribe | El audio | [elevenlabs.io](https://elevenlabs.io) |

La suscripción de claude.ai no incluye el uso de la API: se paga aparte.

## Límites de esta versión

- La marca **Revisar** no detecta todos los errores. Conviene una lectura antes de publicar.
- Con música fuerte o varias personas hablando a la vez, la transcripción empeora.
- Los videos HDR (algunos iPhone) pueden exportarse con colores apagados.
- En Mac, solo chips M1 o posteriores.

## Lo que viene

- Animaciones palabra por palabra, palabras clave y emojis, plantillas de marca.
- Color por hablante.
- Conversión de horizontal a vertical siguiendo a quien habla.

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

FFmpeg (GPL), libass vía [JASSUB](https://github.com/ThaUnknown/jassub),
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0),
NVIDIA Parakeet TDT 0.6B v2 y v3 y FastConformer en español (CC-BY-4.0), Silero VAD (MIT) y las fuentes Poppins, Montserrat,
Lato, Anton y Bebas Neue (SIL OFL, licencias en `resources/fonts`).
