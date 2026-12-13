/**
 * Aporte e retirada de um investimento (cofrinho), movendo o dinheiro de um caixa.
 *
 * Antes o aporte só aumentava o investimento, e a saída do caixa tinha de ser
 * lançada à parte. Agora o movimento sai de (ou volta para) um caixa como uma
 * transferência: a transação fica fora do Dashboard, porque o dinheiro não foi
 * gasto nem ganho, só mudou de lugar.
 *
 * Sem caixa, o movimento só altera o investimento — para dinheiro que já estava
 * aplicado antes de entrar no sistema.
 *
 * O plano é calculado por uma função pura e gravado depois, como em `lancamento.ts`.
 */
import type { Caixa, Cofrinho, Transacao } from '../App';
import type { CofrinhoMovimento } from '../services/firebaseService';
import { caixaSaldoNoMes } from '../utils/cofrinhoCalculations';
import { periodoDe } from '../utils/datas';

export const CATEGORIA_INVESTIMENTO = 'Investimentos';

export interface PedidoMovimentoInvestimento {
  cofrinho: Cofrinho;
  /** Positivo = aporte; negativo = retirada. */
  valor: number;
  /** 'YYYY-MM-DD'. */
  data: string;
  /** 'HH:MM'. */
  hora: string;
  /** Caixa de onde o aporte sai ou para onde a retirada volta. */
  caixaId?: string | null;
}

export interface PlanoMovimentoInvestimento {
  cofrinho: Cofrinho;
  movimento: CofrinhoMovimento;
  transacao?: Transacao;
}

export class ErroDeInvestimento extends Error {}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const planejarMovimentoInvestimento = (
  pedido: PedidoMovimentoInvestimento,
  contexto: { caixas: Caixa[]; transacoes: Transacao[] },
  gerarId: () => string
): PlanoMovimentoInvestimento => {
  const { cofrinho, valor, data, hora, caixaId } = pedido;
  if (!Number.isFinite(valor) || valor === 0) throw new ErroDeInvestimento('Informe um valor diferente de zero.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new ErroDeInvestimento('Data inválida.');

  const aporte = valor > 0;
  const absoluto = Math.abs(valor);

  if (!aporte && absoluto > (cofrinho.saldo || 0) + 0.005) {
    throw new ErroDeInvestimento(`A retirada de ${brl(absoluto)} é maior que o saldo de ${cofrinho.nome}.`);
  }

  let transacao: Transacao | undefined;
  if (caixaId) {
    const caixa = contexto.caixas.find((c) => c.id === caixaId);
    if (!caixa) throw new ErroDeInvestimento('Caixa não encontrado.');
    if (caixa.arquivado) throw new ErroDeInvestimento(`O caixa ${caixa.nome} está arquivado.`);
    if (aporte) {
      const saldo = caixaSaldoNoMes(caixa, periodoDe(data), contexto.transacoes);
      if (saldo - absoluto < -0.005) {
        throw new ErroDeInvestimento(`Saldo insuficiente em ${caixa.nome}: ${brl(saldo)} no mês.`);
      }
    }
    transacao = {
      id: gerarId(),
      caixaId,
      tipo: aporte ? 'saida' : 'entrada',
      valor: absoluto,
      descricao: aporte ? `Aporte investimento: ${cofrinho.nome}` : `Retirada investimento: ${cofrinho.nome}`,
      categoria: CATEGORIA_INVESTIMENTO,
      data,
      hora,
      ignorarDashboard: true,
    };
  }

  return {
    cofrinho: {
      ...cofrinho,
      saldo: (cofrinho.saldo || 0) + valor,
      aportes: [...(cofrinho.aportes || []), { data, hora, valor }],
    },
    movimento: {
      id: gerarId(),
      tipo: aporte ? 'aporte' : 'retirada',
      valor,
      data,
      hora,
      periodo: periodoDe(data),
    },
    transacao,
  };
};

export interface GravadorDeInvestimento {
  saveCofrinho: (c: Cofrinho) => Promise<void>;
  saveCofrinhoMovimento: (cofrinhoId: string, m: CofrinhoMovimento) => Promise<void>;
  saveTransacao: (t: Transacao) => Promise<void>;
}

/** Grava a transação do caixa primeiro: se falhar, o investimento não muda. */
export const executarMovimentoInvestimento = async (
  plano: PlanoMovimentoInvestimento,
  gravar: GravadorDeInvestimento
) => {
  if (plano.transacao) await gravar.saveTransacao(plano.transacao);
  await gravar.saveCofrinho(plano.cofrinho);
  await gravar.saveCofrinhoMovimento(plano.cofrinho.id, plano.movimento);
};
