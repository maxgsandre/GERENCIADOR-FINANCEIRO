/**
 * Ligação entre uma receita prevista e a transação que a recebeu.
 *
 * Desde dez/2026 a transação de recebimento guarda `receitaId`. As antigas só
 * têm a descrição "Receita recebida: <nome da receita>", então continuam sendo
 * reconhecidas pelo nome, mas só quando não apontam para outra receita.
 */
import type { ReceitaPrevista, Transacao } from '../App';

export const PREFIXO_RECEITA_RECEBIDA = 'Receita recebida: ';

export const descricaoDoRecebimento = (receita: Pick<ReceitaPrevista, 'descricao'>): string =>
  `${PREFIXO_RECEITA_RECEBIDA}${receita.descricao}`;

/** A transação é o recebimento desta receita? */
export const ehRecebimentoDa = (
  receita: Pick<ReceitaPrevista, 'id' | 'descricao'>,
  t: Pick<Transacao, 'tipo' | 'descricao' | 'receitaId'>
): boolean => {
  if (t.receitaId) return t.receitaId === receita.id;
  return t.tipo === 'entrada' && t.descricao === descricaoDoRecebimento(receita);
};

/** Alguma das transações recebeu esta receita? */
export const receitaFoiRecebida = (
  receita: Pick<ReceitaPrevista, 'id' | 'descricao'>,
  transacoes: Pick<Transacao, 'tipo' | 'descricao' | 'receitaId'>[]
): boolean => transacoes.some((t) => ehRecebimentoDa(receita, t));
