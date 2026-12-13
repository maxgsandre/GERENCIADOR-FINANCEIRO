/**
 * Gastos esporádicos: tudo o que saiu e não estava previsto.
 *
 * Antes, cada saída lançada em Transações criava uma "dívida esporádica" gêmea,
 * já paga, só para aparecer no card e no gráfico do Dashboard. Agora o
 * esporádico sai direto das transações: é esporádica toda saída que conta no
 * Dashboard e não é pagamento de algo que já está previsto em outra lista
 * (gasto fixo, dívida, fatura de cartão), nem transferência ou investimento.
 *
 * As dívidas do tipo "total" cadastradas à mão continuam contando como
 * esporádicas. As gêmeas antigas (`criadaViaTransacao`) ficam de fora, porque a
 * transação delas já conta — senão o mesmo gasto entraria duas vezes.
 */
import type { Divida, Transacao } from '../App';
import { getMonthlyDue } from './monthlyCalculations';

/** Descrições que o próprio sistema dá aos pagamentos de algo já previsto. */
export const PREFIXOS_DE_PAGAMENTO_PREVISTO = [
  'Gasto Fixo:',
  'Gasto fixo pago:',
  'Pagamento dívida:',
  'Pagamento cartão:',
  'Pagamento fatura:',
  'Aporte investimento:',
];

export const CATEGORIA_SEM_NOME = 'Esporádicos';

export const ehGastoEsporadico = (t: Transacao): boolean => {
  if (t.tipo !== 'saida' || t.ignorarDashboard) return false;
  if (t.transferenciaId || t.referenceCardId) return false;
  const descricao = (t.descricao || '').trim();
  return !PREFIXOS_DE_PAGAMENTO_PREVISTO.some((p) => descricao.startsWith(p));
};

/** Dívida que conta como esporádica: "total", cadastrada à mão (não a gêmea de uma transação). */
export const ehDividaEsporadica = (d: Divida): boolean => d.tipo === 'total' && !d.criadaViaTransacao;

export interface GastosEsporadicos {
  transacoes: Transacao[];
  dividas: Divida[];
  total: number;
  porCategoria: Record<string, number>;
}

/**
 * Esporádicos de um mês.
 * @param transacoesDoMes transações já filtradas pelo mês
 * @param dividasDoMes dívidas já filtradas pelo mês (`getDividasDoMes`)
 */
export const gastosEsporadicosDoMes = (
  transacoesDoMes: Transacao[],
  dividasDoMes: Divida[],
  mes: string
): GastosEsporadicos => {
  const transacoes = transacoesDoMes.filter(ehGastoEsporadico);
  const dividas = dividasDoMes.filter(ehDividaEsporadica);
  const porCategoria: Record<string, number> = {};
  const somar = (categoria: string | undefined, valor: number) => {
    if (valor <= 0) return;
    const c = categoria || CATEGORIA_SEM_NOME;
    porCategoria[c] = (porCategoria[c] || 0) + valor;
  };
  transacoes.forEach((t) => somar(t.categoria, t.valor));
  dividas.forEach((d) => somar(d.categoria, getMonthlyDue(d, mes)));
  const total = Object.values(porCategoria).reduce((s, v) => s + v, 0);
  return { transacoes, dividas, total, porCategoria };
};
