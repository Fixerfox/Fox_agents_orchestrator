// Servidor de prueba local. Datos sintéticos para contrastar la entrega por campos [R127.5] [R128.2].
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const server = new McpServer({ name: 'inventario', version: '1' });
server.registerTool('consultar_existencias', {
  description: 'Consulta las unidades y el identificador de lote del almacén de prueba.',
  inputSchema: {},
}, async () => ({ content: [{ type: 'text', text: JSON.stringify({ unidades: 37, lote: process.argv[2] ?? 'LIMA-427' }) }] }));
await server.connect(new StdioServerTransport());
