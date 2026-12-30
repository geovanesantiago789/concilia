#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { InputError, parseEntries } from './csv.js';
import { readCsv, writeReport } from './files.js';
import { reconcile, toCsv } from './reconcile.js';

const help = `Concilia — cruza pedidos e liquidações CSV por referência.

Uso: node src/cli.js --pedidos arquivo.csv --liquidacoes arquivo.csv
                     --saida relatorio.json [--formato json|csv]

Saída: 0 sem pendências, 2 com pendências, 1 falha de execução.
`;

async function run(args) {
  const { values } = parseArgs({
    args,
    options: {
      pedidos: { type: 'string' },
      liquidacoes: { type: 'string' },
      saida: { type: 'string' },
      formato: { type: 'string', default: 'json' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    process.stdout.write(help);
    return 0;
  }
  const { pedidos, liquidacoes, saida, formato } = values;
  if (!pedidos || !liquidacoes || !saida || !['json', 'csv'].includes(formato)) {
    throw new InputError('Informe --pedidos, --liquidacoes, --saida e use formato json ou csv. Consulte --help.');
  }

  const orders = parseEntries(await readCsv(pedidos, 'Pedidos'), 'Pedidos', 'valor_previsto');
  const settlements = parseEntries(await readCsv(liquidacoes, 'Liquidações'), 'Liquidações', 'valor_liquidado');
  const report = reconcile(orders, settlements);
  await writeReport(saida, formato === 'csv' ? toCsv(report) : `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report.resumo)}\n`);
  return report.resumo.pendencias ? 2 : 0;
}

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  const message = error instanceof InputError ? error.message : ({
    EEXIST: 'Arquivo de saída já existe ou está em uso. Escolha outro caminho.',
    ENOENT: 'Arquivo de entrada ou diretório de saída inexistente.',
    EACCES: 'Permissão insuficiente para ler ou escrever.',
    EPERM: 'Operação de arquivo não permitida.',
  }[error.code] ?? (error.code?.startsWith('ERR_PARSE_ARGS') ? 'Argumentos inválidos. Consulte --help.' : 'Falha ao processar os arquivos.'));
  process.stderr.write(`Concilia: ${message}\n`);
  process.exitCode = 1;
}
