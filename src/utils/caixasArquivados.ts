/**
 * Caixas arquivados: o caixa sai de cena a partir de um mês, sem apagar nada.
 *
 * Mesma ideia do cartão arquivado. Nos meses anteriores ao arquivamento o caixa
 * continua aparecendo com saldo e lançamentos; do mês do arquivamento em diante
 * some da lista, do total e das opções para lançar — a não ser que ainda tenha
 * lançamento naquele mês, para nenhum valor ficar escondido. Reativar desfaz
 * tudo, porque nenhum dado é alterado além das duas marcações.
 */
import type { Caixa, Transacao } from '../App';
import { periodoDe } from './datas';

/** O caixa está arquivado neste mês (do mês do arquivamento em diante). */
export const arquivadoNoMes = (caixa: Caixa, mes: string): boolean =>
  !!caixa.arquivado && !!caixa.arquivadoDesdeMes && mes >= caixa.arquivadoDesdeMes;

/** Caixas que aparecem no mês: listas, totais e gráficos. */
export const caixasDoMes = (caixas: Caixa[], mes: string, transacoes: Transacao[]): Caixa[] =>
  caixas.filter(
    (c) =>
      !arquivadoNoMes(c, mes) ||
      transacoes.some((t) => t.caixaId === c.id && !!t.data && periodoDe(t.data) === mes),
  );

/**
 * Caixas que podem receber um lançamento novo. Ao editar um lançamento antigo
 * de um caixa já arquivado, passe o id dele para continuar podendo escolhê-lo.
 */
export const caixasParaLancar = (caixas: Caixa[], caixaAtualId?: string | null): Caixa[] =>
  caixas.filter((c) => !c.arquivado || c.id === caixaAtualId);

/** Caixa sugerido ao abrir um formulário: o primeiro ativo. */
export const primeiroCaixaAtivoId = (caixas: Caixa[] | undefined): string | null =>
  caixasParaLancar(caixas ?? [])[0]?.id ?? null;

/** Caixas arquivados, para a seção de onde se pode reativar. */
export const caixasArquivados = (caixas: Caixa[]): Caixa[] => caixas.filter((c) => !!c.arquivado);

/** O caixa marcado como arquivado a partir de `mes`. */
export const arquivarCaixa = (caixa: Caixa, mes: string): Caixa => ({
  ...caixa,
  arquivado: true,
  arquivadoDesdeMes: mes,
});

/** O caixa de volta ao normal, sem as marcações (o Firestore não aceita undefined). */
export const reativarCaixa = (caixa: Caixa): Caixa => {
  const { arquivado: _a, arquivadoDesdeMes: _d, ...resto } = caixa;
  return resto;
};
