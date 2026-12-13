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
import type { AporteCofrinho, Caixa, Cofrinho, Transacao } from '../App';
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

  const movimento: CofrinhoMovimento = {
    id: gerarId(),
    tipo: aporte ? 'aporte' : 'retirada',
    valor,
    data,
    hora,
    periodo: periodoDe(data),
  };
  // Sem chaves undefined: o Firestore recusa undefined dentro de arrays.
  const entrada: AporteCofrinho = {
    data,
    hora,
    valor,
    movimentoId: movimento.id,
    ...(transacao ? { transacaoId: transacao.id } : {}),
  };

  return {
    cofrinho: {
      ...cofrinho,
      saldo: (cofrinho.saldo || 0) + valor,
      aportes: [...(cofrinho.aportes || []), entrada],
    },
    movimento,
    transacao,
  };
};

export interface PlanoDesfazerAporte {
  cofrinho: Cofrinho;
  /** Transação do caixa a apagar junto, quando o movimento passou por um caixa. */
  transacao?: Transacao;
  movimentoId?: string;
}

/**
 * Desfaz um aporte ou retirada do histórico: o cofrinho volta ao que era e a
 * transação do caixa ligada a ele é apagada junto, para o dinheiro não ficar
 * nos dois lugares (ou em nenhum).
 */
export const planejarDesfazerAporte = (
  cofrinho: Cofrinho,
  indice: number,
  transacoes: Transacao[],
  caixas: Caixa[] = []
): PlanoDesfazerAporte => {
  const aportes = cofrinho.aportes || [];
  const alvo = aportes[indice];
  if (!alvo) throw new ErroDeInvestimento('Movimento não encontrado.');
  const novoSaldo = (cofrinho.saldo || 0) - alvo.valor;
  if (novoSaldo < -0.005) {
    throw new ErroDeInvestimento(`Desfazer este aporte deixaria ${cofrinho.nome} negativo.`);
  }
  const transacao = alvo.transacaoId ? transacoes.find((t) => t.id === alvo.transacaoId) : undefined;
  // Desfazer retirada tira o dinheiro do caixa de novo: ele precisa ter.
  if (transacao?.tipo === 'entrada') {
    const caixa = caixas.find((c) => c.id === transacao.caixaId);
    if (caixa) {
      const saldo = caixaSaldoNoMes(caixa, periodoDe(transacao.data), transacoes);
      if (saldo - transacao.valor < -0.005) {
        throw new ErroDeInvestimento(`Desfazer esta retirada deixaria ${caixa.nome} negativo (${brl(saldo)} no mês).`);
      }
    }
  }
  return {
    cofrinho: { ...cofrinho, saldo: novoSaldo, aportes: aportes.filter((_, i) => i !== indice) },
    transacao,
    movimentoId: alvo.movimentoId,
  };
};

/**
 * Resgate de tudo ao excluir um investimento: o valor volta para o caixa como
 * entrada fora do Dashboard (é dinheiro que só mudou de lugar).
 */
export const planejarResgateTotal = (
  pedido: { cofrinho: Cofrinho; valor: number; caixaId: string; data: string; hora: string },
  caixas: Caixa[],
  gerarId: () => string
): Transacao => {
  const { cofrinho, valor, caixaId, data, hora } = pedido;
  if (!Number.isFinite(valor) || valor <= 0) throw new ErroDeInvestimento('Não há saldo para resgatar.');
  const caixa = caixas.find((c) => c.id === caixaId);
  if (!caixa) throw new ErroDeInvestimento('Caixa não encontrado.');
  if (caixa.arquivado) throw new ErroDeInvestimento(`O caixa ${caixa.nome} está arquivado.`);
  return {
    id: gerarId(),
    caixaId,
    tipo: 'entrada',
    valor: Math.round(valor * 100) / 100,
    descricao: `Resgate investimento: ${cofrinho.nome}`,
    categoria: CATEGORIA_INVESTIMENTO,
    data,
    hora,
    ignorarDashboard: true,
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
