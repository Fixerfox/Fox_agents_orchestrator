/** Porcentajes escritos de forma explícita, sin redondeo ni inferencia de unidades. */
function percentage(expression: string): string | undefined {
  const match = /^(?:el\s+)?(\d{1,15})\s*%\s+de\s+(\d{1,15})$/iu.exec(expression);
  if (!match) return;
  const rate = BigInt(match[1]!);
  const amount = BigInt(match[2]!);
  const product = rate * amount;
  if (product % 100n) return;
  const value = product / 100n;
  if (Number.isSafeInteger(Number(value))) return rate + ' % de ' + amount + ' = ' + value;
}

/** Cada grupo tiene su propia suma de productos. No se descarta ningún símbolo desconocido. */
export function exactExpression(text: string): string | undefined {
  if (text.length > 300) return;
  const expression = text.trim().replace(/^(?:calcula|¿?cuánto es)\s+/iu, '').replace(/\?$/, '').trim();
  if (expression.includes('%')) return percentage(expression);
  const tokens = expression.match(/\d+|\S/gu) ?? [];
  let index = 0;
  let operands = 0;

  function factor(depth: number): bigint | undefined {
    const first = index === 0 || tokens[index - 1] === '(';
    const token = tokens[index++];
    if (token === '(') {
      if (depth >= 4) return;
      const value = sum(depth + 1);
      if (tokens[index++] === ')') return value;
      return;
    }
    const negative = first && token === '-';
    const digits = negative ? tokens[index++] : token;
    if (!digits || !/^\d{1,15}$/.test(digits) || ++operands > 12) return;
    return negative ? -BigInt(digits) : BigInt(digits);
  }

  function product(depth: number): bigint | undefined {
    let value = factor(depth);
    if (value === undefined) return;
    while (/^[×x*/÷]$/iu.test(tokens[index] ?? '')) {
      const op = tokens[index++];
      const right = factor(depth);
      if (right === undefined) return;
      if (op === '/' || op === '÷') {
        if (!right || value % right) return;
        value /= right;
      } else value *= right;
      if (!Number.isSafeInteger(Number(value))) return;
    }
    return value;
  }

  function sum(depth: number): bigint | undefined {
    let value = product(depth);
    if (value === undefined) return;
    while (tokens[index] === '+' || tokens[index] === '-') {
      const op = tokens[index++];
      const right = product(depth);
      if (right === undefined) return;
      value = op === '+' ? value + right : value - right;
      if (!Number.isSafeInteger(Number(value))) return;
    }
    return value;
  }

  const value = sum(0);
  if (value !== undefined && operands >= 2 && index === tokens.length) return expression + ' = ' + value;
}
