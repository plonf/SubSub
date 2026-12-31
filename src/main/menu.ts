import { Menu, type MenuItemConstructorOptions } from 'electron'
import type { Command } from '../shared/types'

/**
 * El menú del sistema, en español. En Windows no se ve (la barra de título es de la app),
 * y los atajos los atiende la ventana: aquí solo se muestran.
 */
export function setMenu(editing: boolean, send: (command: Command) => void, recents: { id: string; name: string }[]): void {
  const mac = process.platform === 'darwin'

  const item = (label: string, command: Command, accelerator?: string, always = false): MenuItemConstructorOptions => ({
    label,
    accelerator,
    registerAccelerator: false,
    enabled: always || editing,
    click: () => send(command)
  })
  const separator: MenuItemConstructorOptions = { type: 'separator' }

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Archivo',
      submenu: [
        item('Abrir video…', 'open', 'CmdOrCtrl+O', true),
        {
          label: 'Abrir reciente',
          enabled: recents.length > 0,
          // Un & solo se tomaría como marca de atajo en Windows.
          submenu: recents.map((p) => item(p.name.replaceAll('&', '&&'), `recent:${p.id}`, undefined, true))
        },
        item('Volver a Inicio', 'home'),
        separator,
        item('Importar subtítulos…', 'import'),
        separator,
        item('Exportar…', 'export', 'CmdOrCtrl+Shift+E'),
        item('Exportar como la última vez', 'quick-export', 'CmdOrCtrl+E'),
        ...(mac ? [] : [separator, item('Ajustes…', 'settings', 'Ctrl+,', true), { role: 'quit' as const, label: 'Salir' }])
      ]
    },
    {
      label: 'Edición',
      submenu: [
        item('Deshacer', 'undo', 'CmdOrCtrl+Z'),
        item('Rehacer', 'redo', mac ? 'Cmd+Shift+Z' : 'Ctrl+Y'),
        separator,
        { role: 'cut', label: 'Cortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Pegar' },
        { role: 'selectAll', label: 'Seleccionar todo' },
        separator,
        item('Buscar y reemplazar', 'find', 'CmdOrCtrl+F')
      ]
    },
    {
      label: 'Subtítulo',
      submenu: [
        item('Está bien, pasar a la siguiente', 'confirm', 'CmdOrCtrl+Return'),
        item('Oír la línea', 'listen', mac ? 'Alt+Space' : 'Ctrl+Space'),
        item('Línea anterior', 'previous'),
        item('Línea siguiente', 'next'),
        separator,
        item('Inicio aquí  (I)', 'start-here'),
        item('Fin aquí  (O)', 'end-here'),
        item('Dividir', 'split'),
        item('Unir con la siguiente', 'merge'),
        separator,
        item('Eliminar la línea', 'delete')
      ]
    },
    {
      label: 'Herramientas',
      submenu: [
        item('Traducir al inglés…', 'translate:en'),
        item('Traducir al español…', 'translate:es'),
        separator,
        item('Recortar silencios y muletillas', 'tool:cuts'),
        item('Aplicar un guion', 'tool:script'),
        item('Vertical automático', 'tool:vertical'),
        item('Color por persona', 'tool:speakers'),
        item('Logo del canal', 'tool:logo'),
        separator,
        item('Sacar clips', 'tool:clips'),
        item('Portada con título', 'tool:cover'),
        item('Textos para publicar', 'tool:publish')
      ]
    },
    {
      label: 'Visualización',
      submenu: [
        item('Mostrar u ocultar las líneas', 'toggle-lines', 'CmdOrCtrl+1'),
        item('Mostrar u ocultar el estilo', 'toggle-style', 'CmdOrCtrl+2'),
        separator,
        { role: 'togglefullscreen', label: 'Pantalla completa' }
      ]
    },
    ...(mac
      ? [
          {
            label: 'Ventana',
            submenu: [
              { role: 'minimize' as const, label: 'Minimizar' },
              { role: 'zoom' as const, label: 'Zoom' },
              { role: 'close' as const, label: 'Cerrar ventana' }
            ]
          }
        ]
      : []),
    {
      label: 'Ayuda',
      role: 'help',
      submenu: [item('Cómo usar SubSub', 'help', undefined, true), item('Buscar actualizaciones', 'update', undefined, true)]
    }
  ]

  if (mac) {
    template.unshift({
      label: 'SubSub',
      submenu: [
        { role: 'about', label: 'Acerca de SubSub' },
        item('Buscar actualizaciones', 'update', undefined, true),
        separator,
        item('Ajustes…', 'settings', 'Cmd+,', true),
        separator,
        { role: 'hide', label: 'Ocultar SubSub' },
        { role: 'hideOthers', label: 'Ocultar otros' },
        { role: 'unhide', label: 'Mostrar todo' },
        separator,
        { role: 'quit', label: 'Salir de SubSub' }
      ]
    })
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
