export type ImportedDelivery = {
  customerName: string;
  address: string;
  city: string;
  phone: string | null;
  notes: string | null;
  routeOrder: number;
  sourceIndex: number;
};

function firstRecord(text: string): string {
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '"') {
      if (quoted && text[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (text[index] === '\n' || text[index] === '\r')) {
      return text.slice(0, index);
    }
  }
  return text;
}

function detectDelimiter(text: string): string {
  const firstLine = firstRecord(text);
  let commas = 0;
  let semicolons = 0;
  let quoted = false;

  for (let index = 0; index < firstLine.length; index += 1) {
    const character = firstLine[index];
    if (character === '"') {
      if (quoted && firstLine[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && character === ',') {
      commas += 1;
    } else if (!quoted && character === ';') {
      semicolons += 1;
    }
  }

  return semicolons > commas ? ';' : ',';
}

function parseRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === delimiter) {
      record.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      record.push(field);
      if (record.some((value) => value.trim().length > 0)) records.push(record);
      record = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (quoted) {
    throw new Error('O CSV tem aspas sem fechamento.');
  }
  record.push(field);
  if (record.some((value) => value.trim().length > 0)) records.push(record);
  return records;
}

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');
}

export function parseDeliveryCsv(text: string): ImportedDelivery[] {
  const records = parseRecords(text, detectDelimiter(text));
  if (records.length < 2) {
    throw new Error('O CSV precisa ter uma linha de cabeçalho e pelo menos uma entrega.');
  }

  const headers = records[0].map(normalizeHeader);
  const column = (...names: string[]) => headers.findIndex((header) => names.includes(header));
  const customerColumn = column('cliente', 'customer', 'nome_cliente');
  const addressColumn = column('endereco', 'address', 'logradouro', 'rua');
  const cityColumn = column('cidade', 'city');
  const phoneColumn = column('telefone', 'phone', 'celular');
  const notesColumn = column('observacoes', 'notes', 'complemento');
  const orderColumn = column('ordem', 'order', 'parada', 'stop');

  if (customerColumn < 0 || addressColumn < 0 || cityColumn < 0) {
    throw new Error(
      'Cabeçalhos obrigatórios não encontrados. Use: cliente, endereco, cidade. Telefone, observacoes e ordem são opcionais.',
    );
  }

  const deliveries = records.slice(1).map((record, index) => {
    const value = (columnIndex: number) =>
      columnIndex < 0 ? '' : (record[columnIndex] ?? '').trim();
    const customerName = value(customerColumn);
    const address = value(addressColumn);
    const city = value(cityColumn);

    if (!customerName || !address || !city) {
      throw new Error(`A linha ${index + 2} precisa ter cliente, endereço e cidade.`);
    }

    const rawOrder = orderColumn < 0 ? '' : value(orderColumn);
    const routeOrder = rawOrder ? Number(rawOrder) : index + 1;
    if (!Number.isInteger(routeOrder) || routeOrder < 1) {
      throw new Error(`A ordem da parada na linha ${index + 2} precisa ser um inteiro positivo.`);
    }

    return {
      customerName,
      address,
      city,
      phone: value(phoneColumn) || null,
      notes: value(notesColumn) || null,
      routeOrder,
      sourceIndex: index,
    };
  });

  return deliveries.sort(
    (first, second) =>
      first.routeOrder - second.routeOrder || first.sourceIndex - second.sourceIndex,
  );
}
