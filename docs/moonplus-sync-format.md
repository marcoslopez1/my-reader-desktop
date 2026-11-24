# Formato de sincronización de Moon+ Reader (Dropbox)

Notas obtenidas analizando ficheros reales (22/11/2026). No es documentación oficial:
Moon+ Reader podría cambiar el formato en una actualización.

## Ubicación en Dropbox

```
/Apps/Books/                 ← biblioteca de libros (epub, mobi, ...)
/Apps/Books/.Moon+/
├── Backup/                  ← copias .mrpro (base de datos completa)
├── Cache/                   ← un .po por libro leído y un .an por libro con anotaciones
│   ├── <nombre de fichero del libro en minúsculas>.po
│   └── <nombre de fichero del libro en minúsculas>.an
├── Cover/                   ← portadas en miniatura
├── books.id                 ← ID del dispositivo (texto plano, p. ej. 1700000000001)
├── books.sorts              ← orden/estanterías (sin analizar)
├── books.sync               ← metadatos de la biblioteca (zlib + JSON)
└── covers.id                ← sin analizar
```

El nombre de los ficheros de `Cache/` es el nombre de fichero del libro en minúsculas más la
extensión (`la huerta del molino.epub.po`). Funciona igual con MOBI (`... .mobi.po`, `... .mobi.an`).

## `.po`: posición de lectura (texto plano, una línea)

```
1700000000001*3@0#78323:47.6%
```

| Campo | Valor | Significado |
|---|---|---|
| antes de `*` | `1700000000001` | ID del dispositivo que escribió la posición |
| `*` … `@` | `3` | capítulo = **entrada del índice** (NCX/nav), no el spine: ver "Capítulos y offsets" |
| `@` … `#` | `0` | subdivisión del capítulo (Moon+ parte capítulos largos) |
| `#` … `:` | `78323` | offset en caracteres desde el ancla de esa entrada del índice |
| después de `:` | `47.6%` | porcentaje del libro |

La fecha de la posición no está dentro del fichero: se usa la fecha de modificación del
fichero en Dropbox (`server_modified`) para saber qué dispositivo leyó más recientemente.

Detalles observados:

- Una sola línea, **sin** salto de línea final, en ASCII.
- El porcentaje va con un decimal y punto (`47.6`), no con coma, aunque el móvil esté en español.
- **Suposición sin verificar:** para 0, 100 y valores enteros Moon+ escribe también un decimal
  (`0.0%`, `100.0%`, `50.0%`). `serializePo` escribe siempre `toFixed(1)`, salvo que el `.po`
  leído tuviera otro formato (`50%`, `47,6%`) y el valor no haya cambiado: entonces conserva el
  texto original (`percentText`), para que el round-trip sea exacto.
- `parsePo` acepta espacios o salto de línea alrededor y exige enteros sin ceros a la izquierda.

## `books.id`

ID del dispositivo: 13 dígitos (parece una marca de tiempo en ms), sin salto de línea final.

## `.an`: highlights, notas y bookmarks (zlib + texto)

Los primeros bytes `78 9C` son la cabecera zlib. Descomprimido es texto UTF-8:

```
176999            ← tamaño en bytes del fichero del libro (comprobado con un EPUB y un MOBI)
indent:false      ← ajustes de Moon+ que afectan al conteo de caracteres
trim:false
#
<registro>
#
<registro>
...
```

Los registros van separados por una línea `#`. Cada registro tiene 16 líneas:

| # | Ejemplo | Significado |
|---|---|---|
| 0 | `1775` | ID de la anotación |
| 1 | `La huerta del molino` | título del libro (a veces el nombre de fichero) |
| 2 | `/sdcard/Books/MoonReader/Cloud/...epub` | ruta en el dispositivo |
| 3 | `/sdcard/books/moonreader/cloud/...epub` | la misma ruta en minúsculas |
| 4 | `3` | índice del capítulo |
| 5 | `0` | subdivisión del capítulo |
| 6 | `449` | offset de inicio (caracteres dentro del capítulo) |
| 7 | `134` | longitud del texto subrayado |
| 8 | `-28160` | color ARGB con signo (`-28160` = `0xFFFF9200`, naranja) |
| 9 | `1794417490301` | fecha de creación (ms desde epoch) |
| 10 | *(vacío)* | probablemente marca de bookmark (pendiente de confirmar) |
| 11 | *(vacío)* | probablemente texto de la nota (pendiente de confirmar) |
| 12 | `como os he recordado...` | texto exacto subrayado (`<BR>` para saltos de línea) |
| 13–15 | `0` `0` `0` | flags (¿subrayado, tachado...?) |

El texto exacto (línea 12) permite anclar el highlight buscando el texto dentro del capítulo,
aunque el motor de lectura cuente los caracteres distinto que Moon+.

**Pendiente:** conseguir un `.an` con una nota escrita y un bookmark para confirmar las
líneas 10, 11 y 13–15.

### Detalles observados en un `.an` real (39 registros)

- Fin de línea LF (ningún `\r`), y el fichero **termina en salto de línea** tras la última línea
  del último registro. **No** hay `#` después del último registro: hay exactamente una línea
  `#` por registro (la que lo precede; la primera es la que cierra los ajustes).
- Todos los registros tienen exactamente 16 líneas; las líneas 10 y 11 vacías y 13–15 = `0`.
- Los saltos de línea del texto subrayado se escriben como `<BR>`; no aparece ninguna otra
  etiqueta ni barras invertidas. Cada `<BR>` cuenta como **un** carácter en la longitud
  (línea 7): `longitud = len(texto) − 3 × nº de <BR>`.
- Todos los números son enteros canónicos (sin ceros a la izquierda). Color siempre `-28160`.
- Los registros están ordenados por ID (consecutivos), no por fecha de creación: hay IDs
  posteriores con fechas más antiguas. Los IDs parecen un contador **global** de la base de datos
  de Moon+ (no empiezan en 1 por libro), así que al crear anotaciones nuevas conviene usar un ID
  mayor que el máximo visto en todos los `.an` (`allocateAnnotationId(…, { minId })`).
- El título (línea 1) puede variar entre registros del mismo libro (dos valores distintos).
- La compresión de Moon+ (`Deflater` de Java) produce bytes distintos de los de fflate con el
  mismo nivel: el round-trip es exacto en el **texto descomprimido**, no en los bytes zlib.
  La cabecera que escribimos es la misma (`78 9C`).

### Cómo lo lee `parseAn`

- Las 13 primeras líneas de cada registro se leen por posición (aunque alguna sea `#`, p. ej. un
  subrayado de un solo `#`); las siguientes, hasta la próxima línea `#`, van a `flags` tal cual.
- Se recuerdan el fin de línea (LF o CRLF), si hay salto final, si falta el `#` tras los ajustes
  (fichero sin registros) y si sobra un `#` al final, para reescribir el texto idéntico.
- Un número no canónico (vacío, `007`, demasiado grande) no rompe la lectura: se guarda su texto
  en `rawNumeric` y se reescribe igual mientras no se cambie el valor.
- **Sin verificar:** qué escribe Moon+ en un `.an` sin anotaciones (o si borra el fichero) y qué
  significa la cabecera (resuelto después: es el tamaño en bytes del libro); `emptyAnFile()` es solo una suposición.

## Capítulos y offsets (cómo cuenta Moon+)

Deducido el 22/11/2026 con un libro real: 39 subrayados del `.an` (capítulo, offset y texto
exacto) y la posición del `.po`. La herramienta es `scripts/analyze-moon-offsets.mjs` (solo imprime
números); la verificación automática está en `tests/unit/compat/moon-locator.test.ts` y
`tests/e2e/compat-samples.spec.ts` (se omiten si no hay `samples/`).

**Capítulo.** Ni el spine ni los ficheros: **cada entrada del índice (NCX/nav), aplanada y en
orden, es un capítulo**, y el offset cuenta **desde el ancla de esa entrada** (el `#id` de su
enlace), no desde el principio del fichero. Comprobado con dos libros:

- EPUB: spine de 10 secciones; el índice apunta a las secciones 0, 3, 4, 5…, todas sin ancla. El
  capítulo 3 de Moon+ es la entrada 3 → sección 5 (las secciones 1 y 2 no están en el índice).
- MOBI: foliate lo divide en 55 secciones y el índice tiene 221 entradas (varias por sección, con
  anclas). Los 5 subrayados (capítulos 3, 22, 25, 35 y 44) caen a 1–10 caracteres de
  `ancla de la entrada + offset`. Con "un capítulo por fichero" caían en otro sitio.

Si un libro no tiene índice, se usa capítulo = sección del spine. Implementado en
`src/core/locator/chapters.ts` y `anchorOffset` / `goToSectionOffset` de `reader/locator.ts`.
**Offset.** Caracteres (unidades UTF-16) del texto de la sección construido así:

1. Dentro de cada nodo de texto, cada racha de espacios en blanco cuenta como un espacio.
2. Cada bloque (`p`, `div`, `h1`…) es una línea; se recortan los espacios de sus bordes, pero no
   los saltos de `<br>`. Los bloques vacíos (`<p> </p>`, `<p>&nbsp;</p>`) no cuentan.
3. Las líneas se unen con `\n` (1 carácter) y cada `<br>` es un `\n` (1 carácter), también al
   principio de un bloque.

Resultado: 25 de 39 subrayados caen exactos y los 14 restantes a 1 carácter, en tramos que
empiezan junto a algunos `<br>` (otros `<br>` idénticos en apariencia no desplazan). Sin explicar
todavía; para la posición de lectura es irrelevante. Implementado en
`src/renderer/src/reader/moonText.ts` (estrategia `MOON_TEXT` del locator).

**Porcentaje.** No sale de contar caracteres: con la regla anterior la posición del `.po` daría
~66 % y Moon+ escribe 47.6 %. Pendiente de averiguar antes de escribir `.po` (fase 5).

**Subdivisión (`@n`).** Siempre `0` en los datos vistos. Si llega otro valor, la app no se fía del
offset y abre por porcentaje.
## `books.sync`: biblioteca (zlib + JSON)

Array JSON con un objeto por libro:

```json
{
  "addTime": "1509796000000",
  "author": "…",
  "bookName": "…",
  "category": "etiqueta1\netiqueta2\n",
  "description": "…",
  "deviceId": "1700000000001",
  "downloadUrl": "[Dropbox]/Apps/Books/<fichero>.epub",
  "favorite": "",
  "filename": "<fichero>.epub",
  "groupBooks": [],
  "groupName": "",
  "rate": ""
}
```

Detalles observados (35 entradas):

- JSON **compacto**: sin espacios, sin sangría y sin salto de línea final.
- Las claves de cada objeto van en **orden alfabético** (el de arriba) en todas las entradas.
- Escapado al estilo de Gson con `htmlSafe`: `'` aparece como `\u0027` (y, por tanto, `<` `>`
  `&` `=` como `\u003c` `\u003e` `\u0026` `\u003d`); `"` y `\n` con barra; los caracteres no ASCII
  (acentos, `\u200b` (espacio de ancho cero)…) van tal cual en UTF-8. `/` no se escapa.
- Todos los valores son cadenas salvo `groupBooks` (siempre `[]` en el ejemplo; contenido sin ver).
  `rate` vale `""` o `"0"`; `addTime` son ms en cadena; `category` termina en `\n` si tiene etiquetas.
- Con ese escapado y orden, `serializeBooksSync(parseBooksSync(x))` reproduce el JSON byte a byte.
  Las claves desconocidas se guardan en `extra` y el orden original en `keyOrder`.
- Limitación conocida: números no enteros en claves desconocidas podrían formatearse distinto
  que en Java (`1.0` → `1`).

## Reglas de seguridad al escribir

- Antes de que la app escriba por primera vez, copiar `/Apps/Books/.Moon+/` a una copia de seguridad.
- Probar primero con un libro de prueba.
- Usar un ID de dispositivo propio para Windows en los `.po`.
- Al modificar un `.an`, conservar los registros existentes tal cual y añadir los nuevos.
