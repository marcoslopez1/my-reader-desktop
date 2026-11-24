# Pruebas manuales con Moon+ Reader

Se hacen siempre sobre un **libro de prueba**, nunca sobre un libro que se esté leyendo de verdad.
Antes de cada sesión: copia de seguridad de `/Apps/Books/.Moon+/` (la app la hace sola cuando
se activa la escritura; comprobar que existe en `%APPDATA%\my-reader-desktop\backups`).

En Moon+: Ajustes → Sincronización → Dropbox activado, "Sincronizar posición" y
"Sincronizar anotaciones" activados. Tras cada acción en el móvil, salir del libro para que
Moon+ suba los cambios (o forzar la sincronización).

## Posición (fase 3 y 5)

| ID | Pasos | Resultado esperado |
|---|---|---|
| P1 | Móvil: leer hasta el capítulo 3, salir. Windows: abrir el libro. | Abre en la misma página (± 1 pantalla) y avisa "Continuar donde lo dejaste en el móvil". |
| P2 | Windows: avanzar dos capítulos, cerrar. Móvil: abrir el libro. | Moon+ abre en la página dejada en Windows. |
| P3 | Windows con la escritura desactivada: avanzar y cerrar. | El `.po` de Dropbox no cambia (comprobar fecha de modificación). |
| P4 | Leer en Windows sin conexión, cerrar, reconectar. | La posición se sube al recuperar la conexión. |
| P5 | Libro MOBI/AZW3 del móvil. | P1 y P2 funcionan igual. |
| P6 | Capítulo muy largo (Moon+ usa subdivisión `@1`, `@2`…). | P1 y P2 caen en el sitio correcto. |

## Anotaciones (fase 6)

| ID | Pasos | Resultado esperado |
|---|---|---|
| A1 | Móvil: subrayar en naranja. Windows: abrir. | El subrayado aparece en el mismo texto y color. |
| A2 | Windows: subrayar y añadir nota. Móvil: abrir. | Subrayado y nota visibles en Moon+. |
| A3 | Móvil: borrar un subrayado hecho en Windows. Windows: abrir. | Desaparece en Windows. |
| A4 | Windows: borrar un subrayado hecho en el móvil. Móvil: abrir. | Desaparece en Moon+. |
| A5 | Sin sincronizar entre medias: subrayar en el móvil Y en Windows. | Aparecen los dos en ambos sitios; ninguno se pierde. |
| A6 | Marcador en Windows y en el móvil. | Ambos visibles en los dos. |
| A7 | Editar la nota del mismo subrayado en los dos lados sin sincronizar. | Gana la del móvil y la app avisa del conflicto. |

## Biblioteca (fase 3 y 7)

| ID | Pasos | Resultado esperado |
|---|---|---|
| B1 | Añadir un libro a `/Apps/Books` desde el PC. | Aparece al refrescar la biblioteca. |
| B2 | Marcar favorito / categoría en Moon+. | El filtro de la app lo refleja. |
| B3 | Libro con acentos y espacios en el nombre. | Se abre y sincroniza sin problemas. |

## Registro

Anotar en cada sesión: fecha, versión de la app, versión de Moon+, IDs superados y fallos
(con el fichero de `%APPDATA%\my-reader-desktop\logs\sync.log`, revisado para que no
contenga datos personales antes de compartirlo).
