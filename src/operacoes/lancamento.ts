/**
 * Lançar uma entrada ou saída, com as mesmas gravações da tela de Transações.
 *
 * Reproduz `handleSubmit` de TransacoesManager:
 *   1. bloqueia se o saldo do caixa no mês ficaria negativo;
 *   2. atualiza o `saldo` legado do caixa;
 *   3. grava a transação;
 *   4. numa saída, cria a dívida esporádica já paga ("Adicionar à lista de
 *      dívidas" vem marcado por padrão na tela) — é ela que alimenta o card de
 *      Dívidas Esporádicas e o gráfico por categoria.
 *
 * O plano é calculado por uma função pura e gravado depois, para que o cálculo
 * possa ser testado sem banco.
 */
import type { Caixa, Divida, Transacao } from '../App';
import { caixaSaldoNoMes } from '../utils/cofrinhoCalculations';
import { periodoDe } from '../utils/datas';

export interface PedidoLancamento {
  caixaId: string;
  tipo: 'entrada' | 'saida';
  valor: number;
  descricao: string;
  categoria?: string;
  /** 'YYYY-MM-DD'. */
  data: string;
  /** 'HH:MM'. */
  hora: string;
  /** Padrão: true, como na tela. */
  incluirNoDashboard?: boolean;
  /** Padrão: true nas saídas, como na tela. Ignorado nas entradas. */
  adicionarDivida?: boolean;
}

export interface PlanoLancamento {
  transacao: Transacao;
  /** O caixa com o `saldo` legado já atualizado. */
  caixa: Caixa;
  /** A dívida esporádica, quando a saída entra na lista de dívidas. */
  divida?: Divida;
  /** Saldo do caixa no mês depois do lançamento. */
  saldoDepois: number;
}

export class ErroDeLancamento extends Error {}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const planejarLancamento = (
  pedido: PedidoLancamento,
  contexto: { caixas: Caixa[]; transacoes: Transacao[] },
  gerarId: () => string
): PlanoLancamento => {
  const { caixaId, tipo, valor, descricao, categoria, data, hora } = pedido;

  if (!Number.isFinite(valor) || valor <= 0) throw new ErroDeLancamento('O valor precisa ser maior que zero.');
  if (!descricao?.trim()) throw new ErroDeLancamento('A descrição é obrigatória.');
  if (!DATA_ISO.test(data)) throw new ErroDeLancamento(`Data inválida: "${data}". Use AAAA-MM-DD.`);
  if (!HORA.test(hora)) throw new ErroDeLancamento(`Hora inválida: "${hora}". Use HH:MM.`);

  const caixa = contexto.caixas.find((c) => c.id === caixaId);
  if (!caixa) throw new ErroDeLancamento(`Caixa não encontrado: ${caixaId}.`);
  if (caixa.arquivado) {
    throw new ErroDeLancamento(`O caixa ${caixa.nome} está arquivado. Reative-o antes de lançar nele.`);
  }

  const saldoAntes = caixaSaldoNoMes(caixa, periodoDe(data), contexto.transacoes);
  const saldoDepois = tipo === 'entrada' ? saldoAntes + valor : saldoAntes - valor;
  if (saldoDepois < 0) {
    throw new ErroDeLancamento(
      `Saldo insuficiente em ${caixa.nome}: ${brl(saldoAntes)} no mês, lançamento de ${brl(valor)}.`
    );
  }

  const transacao: Transacao = {
    id: gerarId(),
    caixaId,
    tipo,
    valor,
    descricao: descricao.trim(),
    categoria: categoria || undefined,
    data,
    hora,
    ignorarDashboard: !(pedido.incluirNoDashboard ?? true),
  };

  const adicionarDivida = tipo === 'saida' && (pedido.adicionarDivida ?? true);
  const divida = adicionarDivida
    ? ({
        id: gerarId(),
        descricao: transacao.descricao,
        valorTotal: valor,
        valorPago: valor,
        parcelas: 1,
        parcelasPagas: 1,
        valorParcela: valor,
        dataVencimento: data,
        tipo: 'total',
        categoria: categoria ?? '',
        criadaViaTransacao: true,
        pago: true,
      } as unknown as Divida)
    : undefined;

  return { transacao, caixa: { ...caixa, saldo: saldoDepois }, divida, saldoDepois };
};

export interface GravadorDeLancamento {
  saveCaixa: (caixa: Caixa) => Promise<void>;
  saveTransacao: (transacao: Transacao) => Promise<void>;
  saveDivida: (divida: Divida) => Promise<void>;
}

/** Grava o plano na mesma ordem da tela. */
export const executarLancamento = async (plano: PlanoLancamento, gravar: GravadorDeLancamento) => {
  await gravar.saveCaixa(plano.caixa);
  await gravar.saveTransacao(plano.transacao);
  if (plano.divida) await gravar.saveDivida(plano.divida);
};
