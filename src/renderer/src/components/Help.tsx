import { useState } from 'react'
import { Actions, Dialog, MAC, MOD } from '../ui'
import { ChooseLanguage, ChooseStyle, ChooseVideo, Export, ReviewLines } from './Illustrations'

const STEPS = [
  {
    picture: ChooseVideo,
    title: 'Elige tu video',
    text: 'Arrástralo a la ventana o haz clic en el recuadro; si eliges varios, se procesan en cola. El original no se toca.'
  },
  {
    picture: ChooseLanguage,
    title: 'Di qué idioma se habla',
    text: 'Elige Español, Inglés o los dos mezclados. Con un solo idioma hay menos errores. Pulsa Subtitular y espera: la primera vez se descarga el modelo de voz.'
  },
  {
    picture: ReviewLines,
    title: 'Revisa lo dudoso',
    text: 'Pulsa "Revisar" para recorrer solo las líneas dudosas: cada una se oye sola. Intro la da por buena, espacio la repite.'
  },
  {
    picture: ChooseStyle,
    title: 'Dale tu estilo',
    text: 'A la derecha eliges un estilo ya hecho o cambias letra, tamaño, colores, posición y animación. Lo que ves es lo que se exporta.'
  },
  {
    picture: Export,
    title: 'Exporta',
    text: 'Con "Exportar" guardas el video ya subtitulado, o los subtítulos como SRT, VTT o texto con tiempos.'
  }
]

const FEATURES: [string, [string, string][]][] = [
  [
    'Texto y tiempos',
    [
      ['Editar', 'Haz clic en una línea y escribe. Se guarda solo.'],
      ['Mover en el tiempo', 'Arrastra el bloque en la línea de tiempo, o sus bordes para alargarlo y acortarlo.'],
      ['Inicio aquí / Fin aquí', 'Ajusta la línea al punto en que está el video.'],
      ['Dividir / Unir', 'Divide donde tengas el cursor del texto, o une con la línea siguiente.'],
      ['+ Línea', 'Agrega un subtítulo en un hueco.'],
      ['▶ Oír', 'Reproduce solo esa línea. Puedes bajar la velocidad junto a la barra del video.'],
      ['Partirlas', 'Si cambias a una letra grande, divide de una vez las líneas que no caben.'],
      ['Sugerencias', 'En una línea dudosa, un botón cambia la palabra por la otra lectura posible.'],
      ['Deshacer / Rehacer', 'Vuelve atrás sin miedo.'],
      ['Con dudas', 'Sobre la lista, muestra solo las líneas que conviene revisar.'],
      ['Importar subtítulos', 'En Herramientas: cambia las líneas por las de un SRT o VTT.'],
      ['Paneles', 'Arrastra sus bordes para cambiar el ancho, u ocúltalos con los botones de arriba.']
    ]
  ],
  [
    'Estilo',
    [
      ['Animación', 'Resalta, pinta o hace aparecer cada palabra cuando se dice.'],
      ['Mayúsculas', 'En Estilos: pone todos los subtítulos en mayúsculas sin cambiar lo que escribiste.'],
      ['Palabras clave', 'Se muestran siempre en el color de resaltado.'],
      ['Palabras por subtítulo', 'Reparte todo el texto en líneas de 1, 3, 5 palabras o frases.'],
      ['Guardar mi estilo', 'Pon un nombre y úsalo en otros videos.'],
      ['Zonas seguras', 'Junto a la barra del video: muestra lo que taparía TikTok, Reels o Shorts.'],
      ['Destino', 'Redes, YouTube o Curso cambian de una vez estilo, líneas, zonas y formatos.'],
      ['Arrastrar', 'Mueve el subtítulo sobre el video; puedes dejar el cambio en todas las líneas o solo en una.'],
      ['Emojis', 'Aparecen según las palabras. En cada línea puedes cambiarlo o quitarlo.']
    ]
  ],
  [
    'Herramientas',
    [
      ['Buscar y reemplazar', `Corrige una palabra en todo el video (${MOD}F). Puede recordarla para otros.`],
      ['Recortar', 'Quita pausas largas y muletillas. La vista previa las salta.'],
      ['Aplicar un guion', 'Pega lo que se dijo y los subtítulos toman ese texto.'],
      ['Sacar clips', 'Exporta tramos sueltos; con tu clave, Claude propone los mejores.'],
      ['Textos para publicar', 'Títulos, descripción, hashtags y capítulos con Claude.'],
      ['Vertical automático', 'Convierte un video horizontal en vertical siguiendo a quien habla. Cada línea admite otro encuadre.'],
      ['Color por persona', 'Distingue las voces y da un color a cada una. Revisa el resultado.'],
      ['Logo del canal', 'Pon tu imagen en una esquina, en este video o en todos los próximos.'],
      ['Portada con título', 'Elige un momento del video, escribe el título y guarda la imagen.']
    ]
  ],
  [
    'Traducción',
    [
      ['Traducir', 'Necesita tu clave de Anthropic (en Ajustes) y se paga por uso.'],
      ['Mostrar', 'Original, traducción o las dos a la vez (bilingüe).'],
      ['Actualizaciones', 'La app avisa cuando hay una versión nueva y se instala sola.']
    ]
  ],
  [
    'Teclado',
    [
      ['Barra espaciadora', 'Reproducir o pausar.'],
      ['Enter', 'Pasa a la línea siguiente; con Mayús escribe un salto de línea.'],
      [`${MOD}Z / ${MOD}Mayús+Z`, 'Deshacer y rehacer.'],
      [`${MOD}E`, 'Exportar como la última vez.']
    ]
  ],
  [
    'Atajos de teclado',
    [
      ['Espacio', 'Reproducir o pausar.'],
      ['↑ / ↓', 'Línea anterior o siguiente.'],
      ['I / O', 'La línea empieza o termina en este punto.'],
      [`${MOD}Intro`, 'Está bien: pasa a la siguiente dudosa.'],
      [MAC ? '⌥Espacio' : 'Ctrl+Espacio', 'Oír la línea.'],
      [`${MOD}O`, 'Abrir un video.'],
      [`${MOD}E`, 'Exportar como la última vez.'],
      [`${MOD}1 / ${MOD}2`, 'Mostrar u ocultar los paneles de los lados.'],
      [`${MOD},`, 'Ajustes.']
    ]
  ]
]

export function Help({ firstTime, onClose }: { firstTime: boolean; onClose: () => void }) {
  const [step, setStep] = useState(0)
  const [all, setAll] = useState(false)
  const current = STEPS[step]
  const last = step === STEPS.length - 1

  return (
    <Dialog title="Ayuda" onClose={onClose} className="help" hideTitle>
        {all ? (
          <>
            <h2>Todas las funciones</h2>
            {FEATURES.map(([group, items]) => (
              <section key={group}>
                <h3>{group}</h3>
                <dl>
                  {items.map(([name, what]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{what}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            <Actions
              main={
                <button className="primary" onClick={onClose}>
                  Cerrar
                </button>
              }
              cancel={<button onClick={() => setAll(false)}>Ver la guía</button>}
            />
          </>
        ) : (
          <>
            <p className="muted">{firstTime ? 'Bienvenido a SubSub' : 'Cómo usar SubSub'}</p>
            <div className="step" key={step}>
              <current.picture />
              <h2>
                {step + 1}. {current.title}
              </h2>
              <p>{current.text}</p>
            </div>
            <div className="dots">
              {STEPS.map((s, i) => (
                <button key={s.title} className={i === step ? 'on' : ''} aria-label={`Paso ${i + 1}`} onClick={() => setStep(i)} />
              ))}
            </div>
            <button className="link" onClick={() => setAll(true)}>
              Ver todas las funciones
            </button>
            <Actions
              main={
                <button className="primary" autoFocus onClick={() => (last ? onClose() : setStep(step + 1))}>
                  {last ? 'Empezar' : 'Siguiente'}
                </button>
              }
              cancel={step > 0 ? <button onClick={() => setStep(step - 1)}>Anterior</button> : <button onClick={onClose}>Saltar</button>}
            />
          </>
        )}
    </Dialog>
  )
}
