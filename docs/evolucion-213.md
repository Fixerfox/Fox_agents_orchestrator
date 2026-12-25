# Comparativa de coordinación · SPEC-207 y SPEC-213

Cada fila recoge tres intentos. Tiempo, tokens, llamadas y tandas son medianas independientes. Aciertos y cierres se suman. La caché ya está incluida en los tokens brutos. El tiempo excluye abrir Electron y puntuar la entrega.

[Detalle anterior](comparativa-207.html) · [Detalle actual](comparativa-213.html)

## Descomposición

| Versión | Modo | s | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Aciertos | Cierres |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 207 | Codex solo | 4,31 | 5063 | 3840 | 1254 | 1 | 0 | 3/3 | 3/3 |
| 207 | Chat | 5,62 | 7155 | 3840 | 3315 | 1 | 0 | 3/3 | 3/3 |
| 213 | Codex solo | 4,86 | 5070 | 0 | 5058 | 1 | 0 | 3/3 | 3/3 |
| 213 | Chat | 5,62 | 5883 | 0 | 5874 | 1 | 0 | 3/3 | 3/3 |

## Incidencia

| Versión | Modo | s | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Aciertos | Cierres |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 207 | Codex solo | 12,4 | 7082 | 3840 | 3350 | 1 | 0 | 32/132 | 3/3 |
| 207 | Chat | 19,88 | 9795 | 3840 | 5955 | 1 | 0 | 47/132 | 3/3 |
| 213 | Codex solo | 18,27 | 7372 | 3840 | 3532 | 1 | 0 | 51/132 | 3/3 |
| 213 | Chat | 25,61 | 8930 | 0 | 8838 | 1 | 0 | 75/132 | 3/3 |

## Mudanza

| Versión | Modo | s | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Aciertos | Cierres |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 207 | Codex solo | 21,3 | 7655 | 3840 | 3815 | 1 | 0 | 78/120 | 3/3 |
| 207 | Chat | 30,71 | 10.513 | 3840 | 6673 | 1 | 0 | 16/120 | 1/3 |
| 213 | Codex solo | 14,56 | 7139 | 0 | 7139 | 1 | 0 | 67/120 | 3/3 |
| 213 | Chat | 19,84 | 8497 | 3840 | 4657 | 1 | 0 | 72/120 | 3/3 |

## Diagnóstico con esquema y contraste

| Versión | Modo | s | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Aciertos | Cierres |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 207 | Codex solo | 26,03 | 8237 | 3840 | 4397 | 1 | 0 | 122/132 | 3/3 |
| 207 | Chat | 109,2 | 77.355 | 28.098 | 49.257 | 7 | 2 | 120/132 | 3/3 |
| 213 | Codex solo | 20,29 | 7822 | 0 | 7790 | 1 | 0 | 123/132 | 3/3 |
| 213 | Chat | 100,57 | 52.789 | 22.991 | 29.798 | 5 | 2 | 123/132 | 3/3 |

## Totales sin el diagnóstico

| Serie | Modo | s acumulados | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Cierres |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 207 | Codex solo | 109,03 | 58.984 | 23.040 | 35.944 | 9 | 0 | 9/9 |
| 207 | Chat | 271,41 | 152.186 | 54.696 | 97.490 | 15 | 2 | 7/9 |
| 213 | Codex solo | 113,23 | 58.941 | 19.200 | 39.741 | 9 | 0 | 9/9 |
| 213 | Chat | 161,62 | 70.220 | 19.200 | 51.020 | 9 | 0 | 9/9 |
