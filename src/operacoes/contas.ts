/**
 * Pagar gasto fixo, receber receita prevista e pagar fatura de cartão, com as
 * mesmas gravações das telas. Existem para o comando `fin` fazer pelo chat o
 * que antes só a tela fazia.
 *
 * Como em `lancamento.ts`, cada operação é planejada por uma função pura (que
 * valida e monta os documentos) e gravada depois.
 */
import type { Caixa, CartaoCredito, GastoFixo, Pagamento, ReceitaPrevista, Transacao } from '../App';
import { caixaSaldoNoMes } from '../utils/cofrinhoCalculations';
import { periodoDe } from '../utils/datas';
import { descricaoDoRecebimento } from '../utils/receitas';

export class ErroDeConta extends Error {}

interface Contexto {
  caixas: Caixa[];
  transacoes: Transacao[];
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;
const CENTAVO = 0.005;
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const validarQuando = (data: string, hora: string) => {
  if (!DATA_ISO.test(data)) throw new ErroDeConta(`Data inválida: "${data}". Use AAAA-MM-DD.`);
  if (!HORA.test(hora)) throw new ErroDeConta(`Hora inválida: "${hora}". Use HH:MM.`);
};

const caixaAtivo = (ctx: Contexto, caixaId: string): Caixa => {
  const caixa = ctx.caixas.find((c) => c.id === caixaId);
  if (!caixa) throw new ErroDeConta(`Caixa não encontrado: ${caixaId}.`);
  if (caixa.arquivado) throw new ErroDeConta(`O caixa ${caixa.nome} está arquivado.`);
  return caixa;
};

const exigirSaldo = (ctx: Contexto, caixa: Caixa, data: string, valor: number) => {
  const saldo = caixaSaldoNoMes(caixa, periodoDe(data), ctx.transacoes);
  if (saldo - valor < -CENTAVO) {
    throw new ErroDeConta(`Saldo insuficiente em ${caixa.nome}: ${brl(saldo)} no mês, pagamento de ${brl(valor)}.`);
  }
  return saldo - valor;
};

// ---------------------------------------------------------------------------
// Gasto fixo

export interface PedidoPagamentoFixo {
  gasto: GastoFixo;
  caixaId: string;
  data: string;
  hora: string;
  /** Padrão: o que falta pagar. */
  valor?: number;
}

export interface PlanoPagamentoFixo {
  gasto: GastoFixo;
  transacao: Transacao;
  saldoDepois: number;
}

/** Como "Marcar como pago" em Gastos Fixos: registra o pagamento e lança a saída. */
export const planejarPagamentoFixo = (
  pedido: PedidoPagamentoFixo,
  ctx: Contexto,
  gerarId: () => string
): PlanoPagamentoFixo => {
  const { gasto, caixaId, data, hora } = pedido;
  validarQuando(data, hora);
  const jaPago = gasto.valorPago ?? 0;
  const falta = gasto.valor - jaPago;
  if (gasto.pago || falta <= CENTAVO) throw new ErroDeConta(`${gasto.descricao} já está pago.`);
  const valor = pedido.valor ?? falta;
  if (!Number.isFinite(valor) || valor <= 0) throw new ErroDeConta('O valor precisa ser maior que zero.');
  if (valor - falta > CENTAVO) {
    throw new ErroDeConta(`O pagamento de ${brl(valor)} passa do que falta em ${gasto.descricao} (${brl(falta)}).`);
  }

  const caixa = caixaAtivo(ctx, caixaId);
  const saldoDepois = exigirSaldo(ctx, caixa, data, valor);

  const transacaoId = gerarId();
  const pagamento: Pagamento = { id: gerarId(), valor, data, hora, descricao: 'Pagamento manual', transacaoId };
  const valorPago = jaPago + valor;
  return {
    gasto: {
      ...gasto,
      pagamentos: [...(gasto.pagamentos || []), pagamento],
      valorPago,
      pago: valorPago >= gasto.valor - CENTAVO,
    },
    transacao: {
      id: transacaoId,
      caixaId,
      tipo: 'saida',
      valor,
      descricao: `Gasto Fixo: ${gasto.descricao}`,
      categoria: gasto.categoria,
      data,
      hora,
    },
    saldoDepois,
  };
};

// ---------------------------------------------------------------------------
// Receita prevista

export interface PedidoRecebimento {
  receita: ReceitaPrevista;
  caixaId: string;
  data: string;
  hora: string;
}

export interface PlanoRecebimento {
  receita: ReceitaPrevista;
  transacao: Transacao;
}

/** Como "Marcar como recebida" em Caixas: lança a entrada, ligada à receita pelo id. */
export const planejarRecebimento = (
  pedido: PedidoRecebimento,
  ctx: Contexto,
  gerarId: () => string
): PlanoRecebimento => {
  const { receita, caixaId, data, hora } = pedido;
  validarQuando(data, hora);
  if (receita.recebido) throw new ErroDeConta(`${receita.descricao} já foi recebida.`);
  caixaAtivo(ctx, caixaId);
  return {
    receita: { ...receita, recebido: true, caixaId },
    transacao: {
      id: gerarId(),
      caixaId,
      tipo: 'entrada',
      valor: receita.valor,
      descricao: descricaoDoRecebimento(receita),
      categoria: 'Receitas',
      data,
      hora,
      receitaId: receita.id,
    },
  };
};

// ---------------------------------------------------------------------------
// Fatura de cartão

export interface PedidoPagamentoFatura {
  cartao: CartaoCredito;
  /** Competência da fatura, 'YYYY-MM'. */
  periodo: string;
  valor: number;
  caixaId: string;
  data: string;
  hora: string;
}

/**
 * Como "Pagar fatura" em Dívidas: a saída leva o cartão e a competência, e é
 * ela que marca a fatura como paga (os itens da fatura não são alterados).
 */
export const planejarPagamentoFatura = (
  pedido: PedidoPagamentoFatura,
  ctx: Contexto,
  gerarId: () => string
): { transacao: Transacao; saldoDepois: number } => {
  const { cartao, periodo, valor, caixaId, data, hora } = pedido;
  validarQuando(data, hora);
  if (!/^\d{4}-\d{2}$/.test(periodo)) throw new ErroDeConta(`Competência inválida: "${periodo}".`);
  if (!Number.isFinite(valor) || valor <= 0) throw new ErroDeConta('O valor precisa ser maior que zero.');
  const caixa = caixaAtivo(ctx, caixaId);
  const saldoDepois = exigirSaldo(ctx, caixa, data, valor);
  return {
    transacao: {
      id: gerarId(),
      caixaId,
      tipo: 'saida',
      valor,
      descricao: `Pagamento fatura: Fatura ${cartao.nome}`,
      categoria: 'Cartão de Crédito',
      referenceCardId: cartao.id,
      referencePeriod: periodo,
      data,
      hora,
    },
    saldoDepois,
  };
};
