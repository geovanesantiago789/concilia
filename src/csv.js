export class InputError extends Error {}

const MAX_ROWS = 25_000;
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MONEY = /^[0-9]{1,7},[0-9]{2}$/;

function* records(text, source) {
  let fields = [];
  let field = '';
  let state = 'start';
  let line = 1;
  let rowStart = 1;
  const invalid = (message) => new InputError(`${source}, linha ${line}: ${message}.`);

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const newline = char === '\r' || char === '\n';
    if (newline && char === '\r' && text[index + 1] === '\n') index += 1;

    if (state === 'quoted') {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        state = 'closed';
      } else if (newline) {
        field += '\n';
        line += 1;
      } else {
        field += char;
      }
    } else if (char === ';' || newline) {
      const blank = fields.length === 0 && state === 'start';
      fields.push(field);
      field = '';
      state = 'start';
      if (newline) {
        if (!blank) yield { fields, line: rowStart };
        fields = [];
        line += 1;
        rowStart = line;
      } else if (fields.length >= 2) {
        throw invalid('eram esperadas duas colunas');
      }
    } else if (state === 'closed') {
      throw invalid('caractere após fechamento de aspas');
    } else if (char === '"') {
      if (state !== 'start') throw invalid('aspas fora do início do campo');
      state = 'quoted';
    } else {
      field += char;
      state = 'bare';
    }
    if (field.length > 100) throw invalid('campo acima de 100 caracteres');
  }

  if (state === 'quoted') throw invalid('campo entre aspas sem fechamento');
  if (fields.length || field || state !== 'start') yield { fields: [...fields, field], line: rowStart };
}

export function parseEntries(text, source, valueColumn) {
  const rows = records(text, source);
  const header = rows.next().value;
  if (!header || header.fields.length !== 2 || header.fields[0] !== 'referencia' || header.fields[1] !== valueColumn) {
    throw new InputError(`${source}: cabeçalho esperado referencia;${valueColumn}.`);
  }
  const entries = [];
  for (const { fields, line } of rows) {
    if (entries.length === MAX_ROWS) throw new InputError(`${source}: limite de ${MAX_ROWS} registros.`);
    const [reference, amount] = fields;
    if (fields.length !== 2 || !REFERENCE.test(reference) || !MONEY.test(amount)) {
      throw new InputError(`${source}, linha ${line}: referência ou valor com formato inválido.`);
    }
    const [real, cents] = amount.split(',');
    entries.push({ reference, cents: Number(real) * 100 + Number(cents), line });
  }
  return entries;
}
