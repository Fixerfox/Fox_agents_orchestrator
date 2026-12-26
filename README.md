<div align="center">

<img src="apps/desktop/build/icon.png" alt="Orquestador" width="140" />

# Orquestador

**Diseña equipos de agentes de IA como un diagrama y míralos trabajar en tiempo real.**

[![Última versión](https://img.shields.io/github/v/release/Fixerfox/Fox_agents_orchestrator?label=versi%C3%B3n&color=f5a623)](https://github.com/Fixerfox/Fox_agents_orchestrator/releases/latest)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-2ea44f)](LICENSE)
![Windows · Linux · macOS](https://img.shields.io/badge/Windows%20%C2%B7%20Linux%20%C2%B7%20macOS-1f2328)
![Codex](https://img.shields.io/badge/motor-Codex-107565)
![Claude Code](https://img.shields.io/badge/motor-Claude%20Code-d97757)
[![check](https://github.com/Fixerfox/Fox_agents_orchestrator/actions/workflows/check.yml/badge.svg)](https://github.com/Fixerfox/Fox_agents_orchestrator/actions/workflows/check.yml)

</div>

---

**[Abrir la wiki de uso e ingeniería](docs/wiki.html)** · Desde el repositorio local, abre `docs/wiki.html` en el navegador. En GitHub descarga el archivo y ábrelo sin conexión. Incluye la guía de usuario, los esquemas técnicos, una ejecución comentada y las mejoras de experiencia de usuario del hito M24.

## ⬇️ Descargar

<div align="center">

[![Windows](https://img.shields.io/badge/Windows-x64-0078D4?style=for-the-badge&logo=windows11&logoColor=white)](https://github.com/Fixerfox/Fox_agents_orchestrator/releases/latest/download/Orquestador-Windows-x64.exe)
[![Linux](https://img.shields.io/badge/Linux-AppImage-FCC624?style=for-the-badge&logo=linux&logoColor=black)](https://github.com/Fixerfox/Fox_agents_orchestrator/releases/latest/download/Orquestador-Linux-x86_64.AppImage)
[![macOS Apple Silicon](https://img.shields.io/badge/macOS-Apple%20Silicon-000000?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/Fixerfox/Fox_agents_orchestrator/releases/latest/download/Orquestador-macOS-arm64.dmg)
[![macOS Intel](https://img.shields.io/badge/macOS-Intel-555555?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/Fixerfox/Fox_agents_orchestrator/releases/latest/download/Orquestador-macOS-x64.dmg)

</div>

La versión de desarrollo incluye los SDK de Codex y Claude. Puedes probar la app en modo simulado sin gastar cuota.

### Usar Codex

1. Abre un proyecto y en **Ajustes** elige **Codex (OpenAI)**. Selecciona la sesión local de Codex o guarda una clave de OpenAI en el almacén cifrado. Pulsa **Probar conexión**.
2. En **Agentes**, crea una ficha o instala una carpeta o ZIP con archivos `.codex/agents/*.toml`. Revisa la propuesta antes de importarla. Elige modelo, esfuerzo de razonamiento, permisos, instrucciones, skills y contextos. La disponibilidad de modelos depende de la cuenta.
3. Configura el supervisor, el verificador, el delegado y el observador en Ajustes. El asistente y las decisiones del diagrama usan el mismo motor. Si una ficha conserva un modelo del otro proveedor, se aplica el modelo por defecto sin cambiar el archivo.

Los agentes Codex pueden leer, listar y escribir texto dentro de su carpeta según sus permisos y hacer preguntas. El asistente usa las acciones de la interfaz. El adaptador no dispone de shell nativa. Puede usar herramientas de servidores MCP asignados y habilitados, según la configuración y los permisos. La terminal independiente de Claude sigue disponible. Usa límites de tokens o tiempo. El SDK de Codex no entrega un coste en dólares.

<details>
<summary><b>🪟 Windows</b></summary>

Ejecuta `Orquestador-Windows-x64.exe` y elige la carpeta. Mientras la app no esté firmada, SmartScreen avisa: pulsa **«Más información» → «Ejecutar de todas formas»**.
</details>

<details>
<summary><b>🐧 Linux</b></summary>

```bash
chmod +x Orquestador-Linux-x86_64.AppImage
./Orquestador-Linux-x86_64.AppImage
```
En Ubuntu 24.04 o posterior, si no arranca por el *sandbox* del sistema, añade `--no-sandbox`.
</details>

<details>
<summary><b>🍎 macOS</b></summary>

Abre el `.dmg` y arrastra **Orquestador** a Aplicaciones. Mientras no esté firmada por Apple, la primera vez ejecuta en la Terminal:
```bash
xattr -cr /Applications/Orquestador.app
```
</details>

---

## ✨ Qué hace

| | |
|---|---|
| 🧩 **Diagramas de agentes** | Cada nodo es un agente; cada flecha, el camino de las tareas y el contexto. Entradas, salidas, routers, bucles y subdiagramas reutilizables. |
| 👀 **En vivo** | Ves qué nodo trabaja, qué ruta se toma y la conversación de cada agente mientras ocurre. Pausa, reanuda o cancela cuando quieras. |
| 🧠 **Agentes de Codex y Claude** | Agentes, skills, contextos, modelo y servidores MCP por agente, con importación de TOML de Codex y Markdown de Claude Code. Globales o por proyecto. |
| 🔀 **En paralelo y aislados** | Varios agentes a la vez, cada uno en su espacio de trabajo, con fusión de cambios e instantánea por vuelta en los bucles. |
| 💬 **Te preguntan** | Si un agente necesita algo, su nodo queda esperando y le respondes chateando en el propio nodo. |
| 🛡️ **Con control** | Niveles de permiso, pantalla de confianza por proyecto, límite de presupuesto y un supervisor que comprueba cada paso. |
| 📜 **Todo registrado** | Qué recibe, qué hace y qué responde cada agente, con tokens y coste, y los secretos ocultos. |
| 🤖 **Asistente integrado** | Te ayuda a crear agentes, skills y flujos desde la propia app, con pestañas por tarea. |

---

## 🗺️ Cómo funciona

```mermaid
flowchart LR
    E([📥 Entrada]) --> A1[🧠 Agente<br/>analiza]
    A1 --> R{🔀 Router}
    R -->|código| A2[🛠️ Agente<br/>implementa]
    R -->|docs| A3[✍️ Agente<br/>documenta]
    A2 --> L((🔁 Bucle<br/>revisión))
    L -->|otra vuelta| A2
    L -->|aprobado| S([📤 Salida])
    A3 --> S
```

La interfaz solo escucha **eventos** (`node.started`, `tool.called`, `route.decided`, `node.finished`…) que emite el orquestador. Así el motor de agentes se puede cambiar sin tocar la interfaz.

---

## 🛠️ Desarrollo

Requiere **Node.js 22** o superior.

```bash
npm install            # dependencias
npm run start:desktop  # compila y abre la app
npm run check          # tipos + lint + tests + trazabilidad spec → test
npm run dist           # instalador del sistema actual en release/dist
```

En Windows también vale con doble clic en `iniciar.bat`.

| Pieza | Qué es |
|---|---|
| ⚡ **Stack** | TypeScript · Electron · React · React Flow · Codex SDK · Claude Agent SDK |
| 🧱 **Arquitectura** | Hexagonal: `core` (dominio y puertos), `runtime`, `claude`, `store`, `workspace`, `editor`, `ui` y `apps/desktop` |
| 📐 **Specs primero** | Cada función nace de una spec en [`specs/`](specs/README.md) con requisitos numerados que citan los tests |
| ✅ **Tests** | Vitest, más de 2.200 tests y cada requisito cubierto (`npm run spec:check`) |

📚 Documentación: [visión](docs/01-vision.md) · [arquitectura](docs/02-arquitectura.md) · [dominio](docs/03-modelo-dominio.md) · [eventos](docs/04-eventos.md) · [tests](docs/05-tests.md) · [contextos](docs/06-contextos.md) · [roadmap](docs/06-roadmap.md) · [modo prueba](docs/07-modo-prueba.md) · [reglas del proyecto](CLAUDE.md)

### 🚀 Publicar una versión

1. Sube la versión en [`apps/desktop/package.json`](apps/desktop/package.json).
2. Fusiona en `main` y crea la etiqueta: `git tag v0.10.0 && git push origin v0.10.0`.
3. El flujo [`release`](.github/workflows/release.yml) construye Windows, Linux y macOS, los prueba y publica la release. Los enlaces de arriba apuntan siempre a la última.

Las versiones definitivas solo salen de `main`. Para probar desde develop, usa una etiqueta con guion (`v0.9.0-rc.1`): se publica como *pre-release* y no cambia esos enlaces.

---

<div align="center">

**Licencia [MIT](LICENSE)** © Nicolas Corta Avila · Avisos de terceros en `THIRD_PARTY_NOTICES.txt`, junto a cada release

</div>
