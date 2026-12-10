import type { PermissionResult } from './sdk-types';

/**
 * Windows corta los comandos a unos 8.191 caracteres, contando lo que añade quien los lanza: medido, uno de 7.397
 * llega entero y uno de 8.306 no [R107.14].
 */
export const MAX_WINDOWS_COMMAND = 7500;

export const longCommandText = (length: number) =>
  `Este comando mide ${length} caracteres y en Windows llegaría cortado a partir de unos 8.000: no se ha ejecutado nada. Escribe los archivos con Write (uno por llamada) o guarda el script con Write y ejecútalo después.`;

/** Regla para las instrucciones del agente; vacía fuera de Windows [R107.14]. */
export const commandLimitRule = (platform: NodeJS.Platform = process.platform): string =>
  platform === 'win32' ? 'Crea y cambia los archivos con Write y Edit, no con «cat <<EOF» ni con scripts largos dentro de un comando: en Windows, un comando de más de 7.500 caracteres no se ejecuta.' : '';

type Policy = (tool: string, input: Record<string, unknown>, id?: string) => Promise<PermissionResult>;

/** Rechaza un comando que llegaría cortado, antes de preguntar por él y de ejecutar la mitad [R107.14]. */
export const withCommandLimit =
  (policy: Policy, platform: NodeJS.Platform = process.platform): Policy =>
  async (tool, input, id) => {
    const command = tool === 'Bash' && typeof input['command'] === 'string' ? input['command'] : '';
    if (platform === 'win32' && command.length > MAX_WINDOWS_COMMAND) return { behavior: 'deny', message: longCommandText(command.length) };
    return policy(tool, input, id);
  };
