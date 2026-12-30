const statuses = ['CONCILIADO', 'DIVERGENCIA_VALOR', 'SEM_LIQUIDACAO', 'SEM_PEDIDO', 'DUPLICADO'];

function group(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.reference)) groups.set(entry.reference, []);
    groups.get(entry.reference).push(entry);
  }
  return groups;
}

function classify(orders, settlements) {
  if (orders.length > 1 || settlements.length > 1) return 'DUPLICADO';
  if (!orders.length) return 'SEM_PEDIDO';
  if (!settlements.length) return 'SEM_LIQUIDACAO';
  return orders[0].cents === settlements[0].cents ? 'CONCILIADO' : 'DIVERGENCIA_VALOR';
}

export function reconcile(orders, settlements) {
  const byOrder = group(orders);
  const bySettlement = group(settlements);
  const references = [...new Set([...byOrder.keys(), ...bySettlement.keys()])].sort();
  const contagem = Object.fromEntries(statuses.map((status) => [status, 0]));
  let deltaPareadoCentavos = 0;
  const registros = references.map((referencia) => {
    const expected = byOrder.get(referencia) ?? [];
    const paid = bySettlement.get(referencia) ?? [];
    const status = classify(expected, paid);
    const previstoCentavos = expected.length === 1 ? expected[0].cents : null;
    const liquidadoCentavos = paid.length === 1 ? paid[0].cents : null;
    const deltaCentavos = previstoCentavos !== null && liquidadoCentavos !== null
      ? liquidadoCentavos - previstoCentavos : null;
    contagem[status] += 1;
    deltaPareadoCentavos += deltaCentavos ?? 0;
    return {
      referencia, status, previstoCentavos, liquidadoCentavos, deltaCentavos,
      linhasPedidos: expected.map(({ line }) => line),
      linhasLiquidacoes: paid.map(({ line }) => line),
    };
  });

  return {
    resumo: {
      referencias: references.length,
      pendencias: references.length - contagem.CONCILIADO,
      linhasPedidos: orders.length,
      linhasLiquidacoes: settlements.length,
      totalPrevistoCentavos: orders.reduce((total, entry) => total + entry.cents, 0),
      totalLiquidadoCentavos: settlements.reduce((total, entry) => total + entry.cents, 0),
      deltaPareadoCentavos,
      contagem,
    },
    registros,
  };
}

export function toCsv({ registros }) {
  const lines = ['referencia;status;previsto_centavos;liquidado_centavos;delta_centavos;linhas_pedidos;linhas_liquidacoes'];
  for (const row of registros) {
    lines.push([
      row.referencia, row.status, row.previstoCentavos, row.liquidadoCentavos, row.deltaCentavos,
      row.linhasPedidos.join('|'), row.linhasLiquidacoes.join('|'),
    ].join(';'));
  }
  return `${lines.join('\r\n')}\r\n`;
}
