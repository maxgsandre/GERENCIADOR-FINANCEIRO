/**
 * Números do mês, na mesma composição do Dashboard.
 *
 * Função pura: recebe os dados já carregados e devolve os totais. Existe para
 * que quem não é a tela (o comando de scripts/fin, e depois o servidor MCP)
 * informe exatamente os números que o Dashboard mostra.
 */
import type {
  Caixa,
  CartaoCredito,
  Cofrinho,
  CompraCartao,
  Divida,
  GastoFixo,
  ReceitaPrevista,
  Transacao,
} from '../App';
import { caixasDoMes } from './caixasArquivados';
import { CDI_ANUAL_PADRAO, caixaSaldoNoMes, computeCdiSaldoLiquido } from './cofrinhoCalculations';
import { parseDataLocal, periodoDe } from './datas';
import { gastosEsporadicosDoMes } from './esporadicos';
import { getDividasDoMes, getMonthlyDue, mapPurchasesAsDividas } from './monthlyCalculations';

export interface DadosFinanceiros {
  caixas: Caixa[];
  transacoes: Transacao[];
  receitasPrevistas: ReceitaPrevista[];
  gastosFixos: GastoFixo[];
  dividas: Divida[];
  comprasCartao: CompraCartao[];
  cartoes: CartaoCredito[];
  cofrinhos: Cofrinho[];
  /** CDI anual informado pelo usuário; sem ele, CDI_ANUAL_PADRAO. */
  cdiAnual?: number;
}

export interface ResumoDoMes {
  mes: string;
  /** Card "Total em Caixas": só caixas, sem cofrinhos. */
  totalEmCaixas: number;
  caixas: { id: string; nome: string; saldo: number }[];
  /** Cards "Entradas do Mês" e "Saídas do Mês": sem as marcadas para ignorar. */
  entradas: number;
  saidas: number;
  receitasPrevistas: { total: number; recebido: number; aReceber: number };
  gastosFixos: { total: number; pago: number; aPagar: number };
  /** Card "Dívidas Parceladas do Mês": parcelas de dívidas e de cartão. */
  dividasParceladas: number;
  parcelasCartao: number;
  /** Card "Gastos Esporádicos do Mês": saídas não previstas + dívidas "total" cadastradas à mão. */
  dividasEsporadicas: number;
  /** Fixos + parceladas + esporádicas. */
  totalGastos: number;
  /** Receitas previstas menos o total de gastos. */
  previsao: number;
  investimentos: number;
  /** Gráfico "Gastos do Mês por Categoria", do maior para o menor. */
  gastosPorCategoria: { categoria: string; valor: number }[];
}

const arredondar = (v: number) => Math.round(v * 100) / 100;

const doMes = (iso: string | undefined, mes: string): boolean => {
  if (!iso) return false;
  const d = parseDataLocal(iso);
  if (isNaN(d.getTime())) return false;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === mes;
};

export const calcularResumoDoMes = (dados: DadosFinanceiros, mes: string): ResumoDoMes => {
  const { caixas, transacoes, receitasPrevistas, gastosFixos, dividas, comprasCartao, cartoes, cofrinhos } =
    dados;

  // Soma sobre os valores brutos, como o Dashboard; arredonda só para exibir.
  // Caixas arquivados ficam de fora a partir do mês do arquivamento.
  const saldosBrutos = caixasDoMes(caixas, mes, transacoes).map((c) => ({ id: c.id, nome: c.nome, saldo: caixaSaldoNoMes(c, mes, transacoes) }));
  const totalEmCaixas = saldosBrutos.reduce((s, c) => s + c.saldo, 0);
  const saldos = saldosBrutos.map((c) => ({ ...c, saldo: arredondar(c.saldo) }));

  const transacoesDoMes = transacoes.filter((t) => doMes(t.data, mes));
  const entradas = transacoesDoMes
    .filter((t) => t.tipo === 'entrada' && !t.ignorarDashboard)
    .reduce((s, t) => s + t.valor, 0);
  const saidas = transacoesDoMes
    .filter((t) => t.tipo === 'saida' && !t.ignorarDashboard)
    .reduce((s, t) => s + t.valor, 0);

  // Receitas: período, ou a data de vencimento nas antigas sem período.
  const receitasDoMes = receitasPrevistas.filter((r) =>
    r.periodo ? r.periodo === mes : doMes(r.dataVencimento, mes)
  );
  const totalReceitas = receitasDoMes.reduce((s, r) => s + r.valor, 0);
  const recebido = receitasDoMes.filter((r) => r.recebido).reduce((s, r) => s + r.valor, 0);

  // Gastos fixos: período, ou a data de vencimento nos antigos sem período.
  const gastosFixosDoMes = gastosFixos.filter((g) => {
    if (g.periodo) return g.periodo === mes;
    const dataVencimento = (g as { dataVencimento?: string }).dataVencimento;
    return dataVencimento ? periodoDe(dataVencimento) === mes : false;
  });
  const totalFixos = gastosFixosDoMes.reduce((s, g) => s + g.valor, 0);
  const fixosPagos = gastosFixosDoMes.filter((g) => g.pago).reduce((s, g) => s + g.valor, 0);

  const dividasDoMes = getDividasDoMes(dividas, mes);
  const comprasDoMes = mapPurchasesAsDividas(comprasCartao, cartoes, mes);

  const parceladas = dividasDoMes.filter((d) => d.tipo === 'parcelada');
  const parcelasCartaoDoMes = comprasDoMes.filter((c) => c.tipo === 'parcelada' && getMonthlyDue(c, mes) > 0);
  const esporadicos = gastosEsporadicosDoMes(transacoesDoMes, dividasDoMes, mes);

  const parcelasCartao = parcelasCartaoDoMes.reduce((s, c) => s + getMonthlyDue(c, mes), 0);
  const dividasParceladas = parceladas.reduce((s, d) => s + getMonthlyDue(d, mes), 0) + parcelasCartao;
  const dividasEsporadicas = esporadicos.total;
  const totalGastos = totalFixos + dividasParceladas + dividasEsporadicas;

  const investimentos = cofrinhos.reduce(
    (s, c) => s + (c.tipo === 'cdi' ? computeCdiSaldoLiquido(c, dados.cdiAnual ?? CDI_ANUAL_PADRAO) : c.saldo),
    0
  );

  const porCategoria: Record<string, number> = {};
  const somar = (categoria: string, valor: number) => {
    if (valor <= 0) return;
    porCategoria[categoria] = (porCategoria[categoria] || 0) + valor;
  };
  gastosFixosDoMes.forEach((g) => somar(g.categoria || 'Sem categoria', g.valor));
  Object.entries(esporadicos.porCategoria).forEach(([categoria, valor]) => somar(categoria, valor));
  parceladas.forEach((d) => somar(d.categoria || 'Parcelados', getMonthlyDue(d, mes)));
  somar('Cartão de Crédito', parcelasCartao);

  return {
    mes,
    totalEmCaixas: arredondar(totalEmCaixas),
    caixas: saldos,
    entradas: arredondar(entradas),
    saidas: arredondar(saidas),
    receitasPrevistas: {
      total: arredondar(totalReceitas),
      recebido: arredondar(recebido),
      aReceber: arredondar(totalReceitas - recebido),
    },
    gastosFixos: {
      total: arredondar(totalFixos),
      pago: arredondar(fixosPagos),
      aPagar: arredondar(totalFixos - fixosPagos),
    },
    dividasParceladas: arredondar(dividasParceladas),
    parcelasCartao: arredondar(parcelasCartao),
    dividasEsporadicas: arredondar(dividasEsporadicas),
    totalGastos: arredondar(totalGastos),
    previsao: arredondar(totalReceitas - totalGastos),
    investimentos: arredondar(investimentos),
    gastosPorCategoria: Object.entries(porCategoria)
      .map(([categoria, valor]) => ({ categoria, valor: arredondar(valor) }))
      .sort((a, b) => b.valor - a.valor),
  };
};
