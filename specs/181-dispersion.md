# SPEC-181 · Comparación estadística de ejecuciones

## Requisitos y aceptación

**R181.1** [M23] Ampliar la comparación con mediana y desviación absoluta mediana, volumen sin caché más salida y desglose por función. Comparar solo ejecuciones del mismo escenario con contabilidad íntegra.

**R181.2** [M23] Distinguir ejecución individual de muestra histórica, informar calidad por separado y no promover ahorros ante fallos. Reproducir estrategias con trazas previas sin gastar tokens del proveedor.

## Validación

Pruebas positivas y de descarte sin proveedor. Comparación de Logística y Oficio con SPEC-178 y una serie histórica de referencia. Los resultados de versiones distintas no son repeticiones de una misma versión.

## Referencias de diseño

- [Patrones de Anthropic](https://www.anthropic.com/research/building-effective-agents) para separar validaciones programáticas y decisiones del modelo.
- [Filtros de entrega del SDK de agentes de OpenAI](https://openai.github.io/openai-agents-python/handoffs/) y [selección de contexto en LangChain](https://docs.langchain.com/oss/python/langchain/multi-agent) para acotar la información recibida.
- [Evaluación continua de OpenAI](https://developers.openai.com/api/docs/guides/evaluation-best-practices) para conservar escenarios de regresión y evaluar la calidad junto con el coste.

## Reproducción local

Ejecutar `node scripts/compare-runs.mjs base1.json base2.json -- nueva.json` por escenario y `node scripts/replay-contracts.mjs chat1.json chat2.json` con las capturas completas de Oficio. La repetición de contratos usa caracteres de JSON y comprueba la igualdad de salidas y dictámenes. No estima tokens ni realiza llamadas al proveedor. La desviación absoluta mediana se deja sin valor con una sola ejecución.

## Resultados de la prueba MCP con Codex

Una ejecución por escenario y versión. Tiempo de los encargos principales, sin las consultas posteriores. La última columna mide entrada sin caché más salida, sin ponderación económica.

| Escenario | Versión | Segundos | Tokens | Supervisor | Sin caché + salida |
| --- | --- | ---: | ---: | ---: | ---: |
| Logística | 178 | 101,094 | 89.355 | 42.567 | 55.685 |
| Logística | 182 | 109,763 | 88.939 | 42.223 | 55.249 |
| Oficio | 178 | 252,669 | 184.940 | 60.404 | 103.738 |
| Oficio | 182 | 291,395 | 165.113 | 61.958 | 104.110 |

- En ambos escenarios se aprobaron tres tandas y se revisaron cuatro entregas sin intervención. Logística pasó los cálculos externos (77.216 y 64.716 céntimos), pero incumplió el criterio estricto por un aviso leve sobre una cifra repetida. Tras la medición se corrigió el falso positivo de PIN en shipping y se ajustó la instrucción del resumen. Validación local posterior, sin repetir la llamada real.
- Oficio pasó 144 casos en dos anchos, teclado y reinicio. El integrador pasó de cuatro a dos turnos y de 49.426 a 24.505 tokens. La memoria recuperó los cuatro archivos y conservó la reserva de la auditoría sobre pruebas dinámicas. El veredicto citado estaba truncado. Los controles externos se ejecutaron aparte.
- Con memoria, 290.766 frente a 270.651 tokens y 164.374 frente a 164.438 sin caché más salida. Cinco operaciones locales siguieron sin invocar al modelo. El consumo bruto bajó, pero el tiempo aumentó y no hay evidencia de ahorro económico.
- Para 169, 172, 175 y 178 la mediana de tokens y su desviación absoluta mediana fueron 89.316,5 y 329,5 en Logística y 183.156,5 y 3.190 en Oficio. En las ocho entregas reproducidas los contratos pasaron de 19.683 a 19.071 caracteres con idénticas salidas y dictámenes.
