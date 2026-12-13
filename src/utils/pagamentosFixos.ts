/**
 * Ligação entre o pagamento de um gasto fixo e a saída que o pagou.
 *
 * Desde dez/2026 o pagamento guarda `transacaoId`. Os antigos são reconhecidos
 * pela saída "Gasto Fixo: <gasto>" (ou "Gasto Fixo: <gasto> - <observação>")
 * com o mesmo valor, data e hora.
 *
 * Serve aos dois lados: apagar a transação desfaz o pagamento, e apagar o
 * pagamento no histórico do gasto apaga a transação.
 */
import type { GastoFixo, Pagamento, Transacao } from '../App';

export const PREFIXO_PAGAMENTO_FIXO = 'Gasto Fixo: ';

const mesmoValor = (a: number, b: number) => Math.abs(a - b) < 0.005;

const descricaoBate = (gasto: Pick<GastoFixo, 'descricao'>, t: Pick<Transacao, 'descricao'>) => {
  const base = `${PREFIXO_PAGAMENTO_FIXO}${gasto.descricao}`;
  return t.descricao === base || (t.descricao || '').startsWith(`${base} - `);
};

/** A transação é a saída deste pagamento? */
export const ehTransacaoDoPagamento = (
  gasto: Pick<GastoFixo, 'descricao'>,
  pagamento: Pagamento,
  t: Transacao
): boolean => {
  if (pagamento.transacaoId) return pagamento.transacaoId === t.id;
  return (
    t.tipo === 'saida' &&
    descricaoBate(gasto, t) &&
    mesmoValor(t.valor, pagamento.valor) &&
    t.data === pagamento.data &&
    (!pagamento.hora || !t.hora || t.hora === pagamento.hora)
  );
};

/** Transação que pagou este pagamento, se ainda existir. */
export const transacaoDoPagamento = (
  gasto: Pick<GastoFixo, 'descricao'>,
  pagamento: Pagamento,
  transacoes: Transacao[]
): Transacao | undefined => transacoes.find((t) => ehTransacaoDoPagamento(gasto, pagamento, t));

/** Gasto fixo e pagamento que esta transação pagou, se for o pagamento de um. */
export const pagamentoDaTransacao = (
  gastos: GastoFixo[],
  t: Transacao
): { gasto: GastoFixo; pagamento: Pagamento } | undefined => {
  if (t.tipo !== 'saida') return undefined;
  // Primeiro pelo vínculo; só depois pelo nome, valor, data e hora.
  for (const gasto of gastos) {
    const pagamento = (gasto.pagamentos || []).find((p) => p.transacaoId === t.id);
    if (pagamento) return { gasto, pagamento };
  }
  if (!(t.descricao || '').startsWith(PREFIXO_PAGAMENTO_FIXO)) return undefined;
  for (const gasto of gastos) {
    const pagamento = (gasto.pagamentos || []).find((p) => !p.transacaoId && ehTransacaoDoPagamento(gasto, p, t));
    if (pagamento) return { gasto, pagamento };
  }
  return undefined;
};

/** Recalcula valor pago e status depois de mudar a lista de pagamentos. */
export const comPagamentos = (gasto: GastoFixo, pagamentos: Pagamento[]): GastoFixo => {
  const valorPago = Math.round(pagamentos.reduce((s, p) => s + p.valor, 0) * 100) / 100;
  return { ...gasto, pagamentos, valorPago, pago: valorPago >= gasto.valor - 0.005 };
};

/** O gasto sem este pagamento. */
export const semPagamento = (gasto: GastoFixo, pagamentoId: string): GastoFixo =>
  comPagamentos(
    gasto,
    (gasto.pagamentos || []).filter((p) => p.id !== pagamentoId)
  );

/** O gasto com o pagamento acompanhando a transação editada (valor, data e hora). */
export const comPagamentoAtualizado = (gasto: GastoFixo, pagamentoId: string, t: Transacao): GastoFixo =>
  comPagamentos(
    gasto,
    (gasto.pagamentos || []).map((p) =>
      p.id === pagamentoId ? { ...p, valor: t.valor, data: t.data, hora: t.hora, transacaoId: t.id } : p
    )
  );

/**
 * O valor do gasto fixo é previsão; uma conta pode vir maior. No mês vale o
 * maior entre o previsto e o que foi pago.
 */
export const valorDoGastoFixoNoMes = (g: GastoFixo): number => Math.max(g.valor || 0, g.valorPago || 0);

/** Totais do mês, iguais em Gastos Fixos, Dashboard e exportação. */
export const totaisDosGastosFixos = (gastos: GastoFixo[]): { total: number; pago: number; aPagar: number } => {
  const pago = gastos.reduce((s, g) => s + (g.pago ? valorDoGastoFixoNoMes(g) : g.valorPago || 0), 0);
  const aPagar = gastos.reduce((s, g) => s + (g.pago ? 0 : Math.max(0, (g.valor || 0) - (g.valorPago || 0))), 0);
  const arred = (v: number) => Math.round(v * 100) / 100;
  return { total: arred(pago + aPagar), pago: arred(pago), aPagar: arred(aPagar) };
};
