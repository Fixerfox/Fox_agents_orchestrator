/** Lista explícita de enteros. Una coma sin espacio podría ser decimal. */
export function exactAggregate(goal: string) {
  const match = /^(suma|media|mínimo|máximo|cuenta|mediana|rango)\s+(-?\d{1,9}(?:,\s+-?\d{1,9}){1,49})$/i.exec(goal.trim());
  if (!match) return;
  const values = match[2]!.split(',').map(Number).sort((a,b) => a - b);
  const operation = match[1]!.toLowerCase();
  const count = values.length;
  const middle = Math.floor(count / 2);
  const total = values.reduce((sum,n) => sum + n, 0);
  // Con 50 términos de nueve dígitos todas las sumas intermedias son enteros seguros.
  const results: Record<string, number> = {
    suma: total, media: total / count, mínimo: values[0]!, máximo: values[count - 1]!, cuenta: count,
    mediana: (values[middle]! + values[Math.floor((count - 1) / 2)]!) / 2,
    rango: values[count - 1]! - values[0]!,
  };
  const value = results[operation]!;
  if (Number.isSafeInteger(value)) return { value, detail: operation + ' de ' + count + ' enteros = ' + value };
}
