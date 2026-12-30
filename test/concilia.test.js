import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseEntries } from '../src/csv.js';
import { writeReport } from '../src/files.js';
import { reconcile } from '../src/reconcile.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const parseOrders = (csv) => parseEntries(csv, 'Pedidos', 'valor_previsto');

async function scratch(t) {
  const base = join(root, 'out');
  await mkdir(base, { recursive: true });
  const path = await mkdtemp(join(base, 'test-'));
  t.after(() => rm(path, { recursive: true }));
  return path;
}

function run(orders, settlements, output, format = 'json') {
  return spawnSync(process.execPath, ['src/cli.js', '--pedidos', orders, '--liquidacoes', settlements,
    '--saida', output, '--formato', format], { cwd: root, encoding: 'utf8' });
}

test('CSV com aspas, CRLF, lacuna de linha e valores precisos', () => {
  const rows = parseOrders('"referencia";"valor_previsto"\r\n\r\n"AB-01";"0,10"\r\nAB-02;0,20');
  assert.deepEqual(rows, [
    { reference: 'AB-01', cents: 10, line: 3 }, { reference: 'AB-02', cents: 20, line: 4 },
  ]);
  assert.equal(reconcile(rows, []).resumo.totalPrevistoCentavos, 30);
});

test('CSV rejeita referência perigosa, decimal fora do padrão e aspas inválidas', () => {
  const header = 'referencia;valor_previsto\n';
  for (const row of ['=1+1;1,00', 'A;1.00', 'A;-1,00', 'A;1,00;B', '"A"x;1,00', '"A;1,00', '"A\nB";1,00', '""']) {
    assert.throws(() => parseOrders(`${header}${row}\n`), /Pedidos, linha/);
  }
  assert.throws(() => parseOrders('""\nreferencia;valor_previsto'), /cabeçalho/);
  assert.throws(() => parseOrders('referencia;outro'), /cabeçalho/);
  assert.throws(() => parseOrders(`${header}${'A;1,00\n'.repeat(25_001)}`), /25000 registros/);
});

test('reconciliação separa cinco estados e preserva as linhas de duplicidade', async () => {
  const orders = parseOrders(await readFile(join(root, 'examples', 'pedidos.csv'), 'utf8'));
  const settlements = parseEntries(await readFile(join(root, 'examples', 'liquidacoes.csv'), 'utf8'),
    'Liquidações', 'valor_liquidado');
  const { resumo, registros } = reconcile(orders, settlements);
  assert.deepEqual(Object.values(resumo.contagem), [1, 1, 1, 1, 1]);
  assert.equal(resumo.deltaPareadoCentavos, -1);
  assert.equal(registros[1].deltaCentavos, -1);
  assert.equal(registros[3].deltaCentavos, null);
  assert.deepEqual(registros[3].linhasLiquidacoes, [4, 5]);
});

test('CLI gera JSON auditável e retorna 2 quando há pendências', async (t) => {
  const output = join(await scratch(t), 'resultado.json');
  const execution = run('examples/pedidos.csv', 'examples/liquidacoes.csv', output);
  assert.equal(execution.status, 2, execution.stderr);
  const report = JSON.parse(await readFile(output, 'utf8'));
  assert.deepEqual(JSON.parse(execution.stdout), report.resumo);
  assert.equal(report.resumo.pendencias, 4);
});

test('CLI aceita BOM, gera CSV sem pendências e preserva arquivo existente', async (t) => {
  const path = await scratch(t);
  const orders = join(path, 'pedidos.csv');
  const settlements = join(path, 'liquidacoes.csv');
  const output = join(path, 'relatorio.csv');
  await writeFile(orders, '\ufeffreferencia;valor_previsto\nA-1;1,00\n');
  await writeFile(settlements, 'referencia;valor_liquidado\nA-1;1,00\n');
  const success = run(orders, settlements, output, 'csv');
  assert.equal(success.status, 0, success.stderr);
  const saved = await readFile(output, 'utf8');
  assert.match(saved, /A-1;CONCILIADO;100;100;0;2;2\r\n/);
  const refused = run(orders, settlements, output, 'csv');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /já existe/);
  assert.equal(await readFile(output, 'utf8'), saved);
  assert.deepEqual((await readdir(path)).sort(), ['liquidacoes.csv', 'pedidos.csv', 'relatorio.csv']);
});

test('CLI rejeita codificação inválida e arquivo grande antes de publicar', async (t) => {
  const path = await scratch(t);
  const orders = join(path, 'pedidos.csv');
  const output = join(path, 'relatorio.json');
  await writeFile(orders, Buffer.from([0xc3, 0x28]));
  const invalid = run(orders, 'examples/liquidacoes.csv', output);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /UTF-8/);
  await writeFile(orders, Buffer.alloc(2 * 1024 * 1024 + 1));
  const oversized = run(orders, 'examples/liquidacoes.csv', output);
  assert.equal(oversized.status, 1);
  assert.match(oversized.stderr, /2 MiB/);
  assert.deepEqual(await readdir(path), ['pedidos.csv']);
});

test('publicações concorrentes escolhem uma única saída completa', async (t) => {
  const path = await scratch(t);
  const output = join(path, 'unico.json');
  const payloads = ['{"valor":1}', '{"valor":2}'];
  const attempts = await Promise.allSettled(payloads.map((payload) => writeReport(output, payload)));
  const winner = attempts.findIndex(({ status }) => status === 'fulfilled');
  assert.notEqual(winner, -1);
  assert.equal(attempts[1 - winner].reason.code, 'EEXIST');
  assert.equal(await readFile(output, 'utf8'), payloads[winner]);
  assert.deepEqual(await readdir(path), ['unico.json']);
});
