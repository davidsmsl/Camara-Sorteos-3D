# Cámara de Sorteos 3D

Aplicación de escritorio que simula con física 3D las máquinas neumáticas de ColorLoto, Baloto, Baloto Revancha y MiLoto. Además analiza el histórico real, guarda los casos simulados que coinciden con sorteos pasados y calcula modelos probabilísticos. Incluye un agente de IA, en la nube o local, que investiga y ajusta la simulación.

## Novedades de la versión 1.6.1 (13-dic-2026)

**Medición del video cuadro a cuadro.** Se midió el video oficial del sorteo 218 de ColorLoto (14-sep-2026): 5 cuadros por segundo durante los 25 s de aire; se usaron los 82 cuadros limpios. En cada cuadro se contaron los píxeles visibles de las balotas de color dentro de la cámara y se repartieron por altura.

- **La nube es baja y compacta.** La altura media es el 15,5 % de la altura interior y la mitad de las balotas queda por debajo del 13 %. El 90 % está por debajo del 30 % y casi ninguna pasa del 44 %.
- **Tiempos.** La primera balota sale 1,7 s después de encender el aire; las siguientes, cada 4,3 s en promedio.
- **Geometría.** La cámara mide unas 8,75 balotas de diámetro y 16 de alto, y el tubo baja hasta el 30 % de la altura.

**Física nueva: arrastre en suspensión densa** (`voidage`, Di Felice 1994). Entre muchas balotas el aire pasa más rápido por los huecos y empuja más que sobre una balota sola. Por eso el lecho se levanta con menos aire, y una balota que se escapa hacia arriba, ya sola, pierde ese empuje extra y vuelve a caer. Con el mismo soplador, encenderla sube la nube; lo que la vuelve compacta es combinarla con un soplador más suave. Viene apagada por defecto, así que las situaciones guardadas se reproducen igual.

**Calibración → Perfil de alturas.** La simulación se dibuja como la ve la cámara: de frente, con 12° de elevación y las balotas de adelante tapando a las de atrás. Así se compara directamente con el video. **Ajustar al video** busca el soplador, la turbulencia, la recirculación, el giro y los tiempos que más se acercan, con la geometría medida, y al final corrige la mezcla previa y la pausa para que los tiempos de extracción coincidan. **Ver la calibración de referencia** muestra la que ya se calculó contra este video, lista para aplicar.

Resultado de la calibración de referencia (8 sorteos simulados con semillas que no se usaron al ajustar; distancia 0 = idéntico al video):

| Medida | Video | Parámetros anteriores | Mejor ajuste sin suspensión densa | Calibración de referencia |
|---|---|---|---|---|
| Distancia al video | 0 | 1,40 | 0,54 | 0,40 |
| Altura media | 15,5 % | 27 % | 13 % | 15 % |
| 90 % de las balotas por debajo de | 30 % | 82 % | 25 % | 27 % |
| 98 % por debajo de | 44 % | el techo | 51 % | 47 % |
| Primera extracción | 1,7 s | 2,0 s | 2,1 s | 1,7 s |
| Entre extracciones | 4,3 s | 3,8 s | 4,4 s | 4,3 s |

La mayor parte de la mejora viene de la geometría medida y de un soplador más suave; la suspensión densa baja la distancia de 0,54 a 0,40. Con la calibración de referencia, la prueba de memoria de la mezcla (40 sorteos por tiempo de mezcla, de 0,5 a 4 s) no encuentra relación entre el orden de carga y el orden de salida (|z| < 1,5 en todos los tiempos).

## Novedades de la versión 1.6 (13-dic-2026)

**Datos verificados.** La app trae el histórico oficial completo leído de los listados de baloto.com, con colores de ColorLoto incluidos y comprobado con sumas de control:

| Juego | Sorteos | Rango |
|---|---|---|
| Baloto | 667 | 2081–2747 (may-2021 a dic-2026) |
| Baloto Revancha | 667 | 2081–2747 |
| MiLoto | 657 | 1–657 (oct-2023 a dic-2026) |
| ColorLoto | 243 | 1–243 (ago-2024 a dic-2026) |

Al abrirla por primera vez, la app compara tu histórico con el oficial, corrige lo que no coincide y guarda un respaldo de lo anterior. Además, vuelve a calificar las situaciones, los casos y los avisos contra el sorteo correcto. En **Histórico → Calidad de los datos** se ve qué se corrigió. Lo que se encontró al revisar los datos de la versión 1.5:

- **ColorLoto:** en 32 de los 50 sorteos del Excel los colores estaban asignados «uno de cada color» (los números sí estaban bien). Otro sorteo tenía el número cambiado.
- **MiLoto:** 24 sorteos del Excel no existen en la fuente oficial (junio y agosto de 2026), y 50 tenían el número de sorteo corrido en 7.
- **Baloto y Revancha:** el descargador leía «SORTEO 2.728» como el número de la primera balota. Así quedaron 13 sorteos con el número mal, 2 duplicados y el Baloto 2728 sin descargar.

**Descargador corregido.** Lee las filas de los listados (fecha, balotas y, en ColorLoto, el color desde la clase CSS de cada balota). El número de sorteo sale siempre del enlace oficial. **Verificar todo contra baloto.com** recorre todos los listados y concilia.

**Verificación prospectiva con e-valores.** Antes de cada sorteo, la app registra lo que dice cada modelo: el bayesiano, las calientes, las frías, las rezagadas y repetir el anterior. Cada registro lleva fecha y huella SHA-256. Cuando sale el sorteo, la app lo califica. El e-valor es el capital de una apuesta justa contra el azar que empezó en 1. Bajo azar casi nunca llega a 20 (desigualdad de Ville), y se puede mirar después de cada sorteo sin inflar los falsos positivos. El informe de tendencias suma el e-valor del modelo bayesiano sobre todo el histórico.

**Bucle de situaciones.** Ahora incluye una prueba formal (χ²) de la distribución de aciertos frente a la del azar y explica por qué el bucle no puede superarlo: sus variables afectan a todas las balotas por igual. También marca las situaciones que se habían comparado con un sorteo mal registrado. En las ~888 mil simulaciones de la versión 1.5, los aciertos coinciden con el azar:

| Juego | Aciertos medios | Azar | p |
|---|---|---|---|
| ColorLoto | 0,8575 | 0,8571 | 0,85 |
| MiLoto | 0,6405 | 0,6410 | 0,87 |
| Baloto | 0,578 | 0,581 | 0,11 |

**¿La máquina olvida la carga?** (en Calibración). La app mide en qué puesto entraron las balotas extraídas según el tiempo de mezcla, para saber si la máquina simulada «recuerda» el orden de carga.

**Clima real.** **Histórico → Traer clima real** toma de Open-Meteo (reanálisis ERA5) la temperatura, la humedad y la presión a la hora de cada sorteo. Reemplazan las columnas del Excel, que eran aproximadas: solo tenían 10 valores distintos de temperatura, entre 9,8 y 11,8 °C.

**El agente ya no ajusta la física para acertar el pasado.** Solo aplica cambios que vengan de una medición (video, especificaciones u observación). Los demás quedan como propuesta.

**Reproducibilidad.** Con la misma configuración, la misma semilla y la misma versión del motor (Electron 33), un sorteo guardado se reproduce exactamente. Con otra versión del motor de JavaScript, la misma semilla da otro sorteo: diferencias de redondeo de 10⁻¹⁶ bastan para cambiar el resultado. Es el caos en acción.

## Uso rápido (Windows)

1. Descomprime `CamaraSorteos3D-win32-x64.zip`.
2. Ejecuta `CamaraSorteos3D.exe`. No necesita instalación.
3. Ve a **Histórico** y pulsa **Descargar desde baloto.com**, o pega o importa los sorteos.
4. En **Análisis**, ejecuta la simulación Monte Carlo.
5. En **Predicción**, calcula los modelos.

Los datos se guardan en `%APPDATA%\Cámara de Sorteos 3D\datos`: histórico, parámetros, casos e informes. En Configuración hay un botón para abrir esa carpeta.

## Desde el código fuente

```
npm install
npm start          # abre la app
npm test           # pruebas del motor físico, estadística y modelos
```

## Qué modela la física (src/core/physics3d.js)

**Las cámaras**
| Máquina | Forma | Medidas por defecto | Boca del tubo de succión |
|---|---|---|---|
| ColorLoto, Baloto y Revancha (números), MiLoto | Cilindro | Ø 40 cm × 60 cm de alto | baja desde la tapa hasta el 67 % de la altura (rango real 60–75 %) |
| Superbalota de Baloto y Revancha | Esfera | Ø 40 cm | baja hasta el 57 % de la altura (rango real 50–65 %) |

El tubo de succión mide 10 cm de diámetro (2,5 veces la balota de 40 mm) y es un tubo de pared delgada que entra por la tapa. Por fuera, las balotas chocan con él. Por dentro, la succión las sube; si la válvula se cierra, caen de vuelta.

Los fabricantes no publican las medidas exactas. Forma, radio, altura y profundidad del tubo se ajustan por máquina en el panel **Cámara**.

**El aire**
- Esfera: recirculación de vórtice esférico de Hill.
- Cilindro: recirculación toroidal ψ = A·ρ²(1−ρ²/R²)·cos²(πy/H).
- Ambas son incompresibles y no atraviesan paredes, tapa ni fondo: el aire sube por el centro y baja por las paredes.
- Con el soplador por defecto (boca de 30 cm, 13 m/s, 40 % de turbulencia), las balotas se reparten en toda la altura del cilindro.
- Chorro del soplador inferior y giro azimutal.
- Turbulencia estocástica tipo Langevin.
- Sumidero de succión en la boca del tubo y corriente ascendente dentro de él.

**Fuerzas sobre cada balota**
- Arrastre de Clift-Gauvin según el número de Reynolds.
- Efecto Magnus con giro 3D.
- Empuje de Arquímedes y masa añadida.
- Peso con la gravedad local (latitud y altitud).
- Coriolis, marea lunar (elevación y azimut de la Luna) y gravitación entre balotas.
- Densidad del aire húmedo calculada con altitud, temperatura y humedad. Los valores por defecto son los de Bogotá.

**Choques**
- Entre balotas y contra la pared, con restitución y fricción de Coulomb, que transfieren giro.

**Carga y masas**
- Las balotas se vierten una a una por la compuerta, en orden aleatorio.
- Se registran el orden de ingreso y la posición de reposo de cada una.
- Cada balota tiene su propia masa: la nominal, más la tolerancia de fabricación, más el ajuste estimado desde el histórico.

## Datos incluidos

`src/data/oficial.json` contiene el histórico oficial completo (ver la tabla de novedades). `src/data/semilla.json` contiene lo que se importó de los Excel del usuario en octubre de 2026 y solo se usa si no se puede cargar el oficial. **Histórico → Importar Excel** acepta los mismos formatos de los libros originales y valida cada fila.

## Bucle de situaciones

**Bucle de situaciones** (menú izquierdo) tiene un botón **▶ Iniciar bucle** que trabaja solo, en paralelo con todos los núcleos menos uno. Para cada sorteo real:

1. **Fija el ambiente de ese día:** temperatura y presión (reales si se trajeron de Open-Meteo; si no, las aproximadas del Excel), y la Luna (elevación, azimut, distancia, fase) y el Sol calculados para la hora del sorteo en Bogotá. Incluye la marea lunar y solar.
2. **Prueba configuraciones de la máquina:** velocidad y boca del soplador, turbulencia, recirculación, radio y altura de la cámara, profundidad del tubo, masa de las balotas, rebote, fricción y tiempos, dentro de rangos editables.
3. **Explora y refina:** una parte de las simulaciones explora al azar y otra refina alrededor de las configuraciones que más acertaron. Cuanto mejor acertó, más fino es el ajuste.
4. **Guarda cada situación** con aciertos desde el umbral, con la configuración, el ambiente exacto del día y la semilla, lista para reproducirla en 3D.
5. **Verifica las altas** (por defecto 5/6 o 4/5) con 30 semillas nuevas. Una configuración «se repite» si sigue acertando más que el azar (p < 0,05). Es el filtro de situaciones fidedignas.

La pantalla muestra en vivo:

- las coincidencias observadas frente a las esperadas por azar en cada nivel, con el tiempo esperado para la primera;
- si refinar acierta más que explorar;
- si alguna condición del día (fase lunar, Luna sobre el horizonte, temperatura) da más aciertos.

Avisa con notificación de Windows. **Exportar reporte a Excel** crea un libro con filtros: «Situaciones», «Resumen_por_dia», «Azar_vs_observado» y «Variables». Guarda una copia en la carpeta de reportes de la app.

**Prueba con datos reales** (472 simulaciones sobre los 6 últimos sorteos de ColorLoto):

- **Aciertos:** 14 simulaciones de 3 o más contra 13,7 esperadas por azar.
- **Refinar frente a explorar:** 0,925 aciertos medios al refinar, 0,836 al explorar y 0,857 por azar, sin diferencia significativa.
- **Verificación:** la configuración que logró 4/6 promedió 0,83 aciertos con 30 semillas nuevas, igual que el azar.

## Coincidencias con sorteos reales y avisos

Cada sorteo simulado se compara con todo el histórico del juego, venga del Monte Carlo, de la búsqueda continua, de la vista 3D o del agente. Los que alcanzan el umbral se guardan en **Casos guardados** con todo lo necesario para estudiarlos y reproducirlos exactamente en 3D:

- la semilla y todos los parámetros (cámara, tubo, soplador, turbulencia, tiempos, masas);
- la temperatura y la presión del día real que se usó;
- el orden de ingreso de las balotas y su posición inicial.

Por defecto, el umbral es 5 de 6 en ColorLoto y 4 de 5 en Baloto, Revancha y MiLoto.

**Búsqueda continua** (en Casos guardados) simula en segundo plano, en lotes, rotando entre los juegos elegidos. Por defecto avisa desde 5 de 6 en ColorLoto y 5 de 5 en los demás, que son coincidencias poco frecuentes. Cada coincidencia desde ese umbral genera un aviso en la app y una notificación de Windows con el juego, los aciertos, el sorteo real, la semilla y los parámetros. Los avisos se agrupan, como máximo uno cada 45 s, y al hacer clic en la notificación se abre Casos guardados.

La tabla **¿Las coincidencias superan al azar?** compara las coincidencias encontradas con las que daría el azar, medido con 100.000 combinaciones aleatorias contra el mismo histórico. Esa comparación dice si las coincidencias significan algo o son casualidad.

## Informe de tendencias y Excel

Cada vez que entran sorteos nuevos (descarga, Excel, texto o el agente), la app regenera el informe de tendencias. Son las mismas pruebas del análisis, con corrección por pruebas múltiples, y se guarda en la carpeta de informes (`informe-tendencias-actual.md` y una copia por fecha).

En **Análisis → Exportar a Excel** se escriben dos libros con la misma estructura de los originales: mismas hojas y columnas, fórmula de densidad y celdas de ColorLoto pintadas del color real. Cada libro trae además la hoja «Informe_Tendencias». Si eliges una carpeta y activas la actualización automática, los Excel se reescriben con cada sorteo nuevo. Exportar y volver a importar da exactamente los mismos datos.

## Calibración con video

En **Calibración con video**:

1. Abre una lista o un video de YouTube en una ventana al lado del 3D.
2. Anota lo que ves: altura máxima y media de las balotas, porcentaje en el aire, tiempo hasta la primera extracción y entre extracciones. También puedes pedirle a **Gemini** que mida un video público, indicando el tramo y los cuadros por segundo.
3. Pulsa **Medir la simulación** para comparar.
4. Pulsa **Ajustar parámetros a lo observado**. La app busca la velocidad y el ancho del soplador, la turbulencia, la recirculación, la mezcla previa y la pausa entre balotas que más se acercan a lo observado.

## Ambiente del día

Análisis prueba si las frecuencias cambian entre días fríos, templados y cálidos, o de presión baja, media y alta (χ²), y si la suma del sorteo se correlaciona con cada variable. El Monte Carlo puede usar la temperatura y la presión de cada sorteo real.

## Modelos probabilísticos (Predicción)

| Modelo | Qué usa |
|---|---|
| Previo | Histórico con prior bayesiano uniforme y efecto físico de las masas. No necesita simular. |
| Simulación | Frecuencias producidas por la física 3D. |
| Conjunto | La simulación como prior de Dirichlet (τ sorteos equivalentes), actualizada con los conteos reales. τ se elige por desempeño fuera de muestra. |

Cada modelo se califica en **bits por sorteo frente al azar**, prediciendo sorteos que no vio. Un valor cercano a 0 significa que no predice mejor que elegir al azar.

## Agente de IA

En Configuración se elige el motor:

- **Anthropic**: clave de API y modelo, por ejemplo `claude-sonnet-5-5`.
- **Google Gemini**: clave de aistudio.google.com y modelo (`gemini-3.8-flash` por defecto). Además, mide videos de YouTube.
- **DeepSeek**: clave de platform.deepseek.com y modelo (`deepseek-flash` o `deepseek-v4-pro`).
- **Compatible con OpenAI**: URL base, clave y modelo.
- **Local**: LM Studio (`http://localhost:1234/v1`), Ollama (`http://localhost:11434/v1`) o un servidor propio. Para modelos sin soporte de herramientas, marca la casilla del protocolo JSON.

Las claves se guardan cifradas con el almacén del sistema operativo.

Las herramientas del agente miden videos con Gemini, ajustan la simulación a lo observado, analizan el ambiente, descargan resultados, leen páginas, analizan el histórico, simulan, miden la sensibilidad masa→frecuencia, ajustan parámetros, hacen backtesting, calculan los modelos y guardan informes.

Los cambios de parámetros quedan como propuestas, salvo que actives la aplicación automática. Aun así, solo se aplican solos los cambios justificados con una medición (video, especificación u observación). El modo autónomo repite una tarea cada N minutos mientras la app está abierta.

## Limitaciones conocidas

- **Lectura de baloto.com:** si la página cambia de formato, el descargador intenta con el detalle de cada sorteo y luego con el motor de IA. **Verificar todo contra baloto.com** sirve para comprobar el histórico en cualquier momento.
- **El sistema es caótico:** un cambio de micrómetros en la posición inicial cambia el resultado. Por eso la simulación sirve para estudiar distribuciones y sesgos físicos, no para anticipar un sorteo concreto.
- **Una balota guardada no indica un patrón:** los sorteos oficiales están diseñados para ser aleatorios, y una coincidencia simulación↔realidad es esperable por azar con miles de simulaciones.

## Empaquetar

```
npx @electron/packager . CamaraSorteos3D --platform=win32 --arch=x64 --out=dist --ignore="^/tests"
```
