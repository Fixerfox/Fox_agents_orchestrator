/** Recorta un texto largo guardando el principio y el final: lo importante de una entrega suele ir al final [R63.2]. */
export function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const marker = (n: number) => `\n[… ${n} caracteres omitidos …]\n`;
  const room = Math.max(0, max - marker(text.length).length);
  const head = Math.floor(room * 0.4);
  const tail = room - head;
  return `${text.slice(0, head)}${marker(text.length - head - tail)}${tail > 0 ? text.slice(text.length - tail) : ''}`;
}

/** Neutraliza cualquier cierre de `tag` (`</datos>`, `</ DATOS >`…) para que un texto no salga de su bloque [R63.10]. */
export function neutralizeTag(text: string, tag: string): string {
  return text.replace(new RegExp(`<\\s*/\\s*${tag}\\s*>`, 'gi'), `</${tag}\u200b>`);
}

/** Un título de Markdown o la firma de un tipo o función, también como línea de un diff [R107.9][R107.10]. */
const OUTLINE = /^[ +]?\s*(#{1,6}\s+\S|(?:(?:export|default|public|private|protected|internal|static|abstract|sealed|partial|async|readonly)\s+)*(?:class|interface|struct|enum|record|function|def|namespace|type)\s+\w)/;

/** Títulos y firmas de un texto, uno por línea, hasta `max` caracteres. */
function outlineOf(text: string, max: number): string {
  let out = '';
  for (const line of text.split('\n')) {
    if (!OUTLINE.test(line)) continue;
    const l = `${line.trim().slice(0, 160)}\n`;
    if (out.length + l.length > max) return `${out}…\n`;
    out += l;
  }
  return out;
}

/** Como `clipMiddle`, pero dice qué títulos había en la parte omitida; nunca pasa de `max` [R107.9]. */
export function clipOutline(text: string, max: number): string {
  if (text.length <= max) return text;
  const spare = 80 + String(text.length).length;
  const titles = Math.floor(max * 0.25);
  const room = Math.max(0, max - titles - spare);
  const head = Math.floor(room * 0.4);
  const tail = room - head;
  const end = text.length - tail;
  // Desde el principio de la línea cortada, para no perder el título que cae justo en el corte.
  const outline = outlineOf(text.slice(text.lastIndexOf('\n', head) + 1, end), titles);
  if (!outline) return clipMiddle(text, max);
  return `${text.slice(0, head)}\n[… ${end - head} caracteres omitidos; contienen estos apartados:\n${outline}…]\n${tail > 0 ? text.slice(end) : ''}`;
}
