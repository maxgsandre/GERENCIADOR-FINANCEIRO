import { Divida } from '../App';

/**
 * Quando uma dívida parcelada é quitada antecipadamente, as parcelas seguintes
 * precisam ser inativadas. Elas continuam no banco, mas somem das telas e não
 * entram em nenhum total.
 *
 * O agrupamento natural é o `debtId`. Só que na prática existem parcelas da
 * mesma dívida gravadas com um `debtId` diferente — resto de migração ou de
 * relançamento. Elas escapavam da inativação e reapareciam como cobrança
 * fantasma meses depois.
 */

/** Identificador do grupo de parcelas: o debtId, ou o id sem o sufixo da parcela. */
export const baseDaDivida = (d: Divida): string =>
  d.debtId || (d.id.includes('-') ? d.id.substring(0, d.id.lastIndexOf('-')) : d.id);

/** Mesma dívida pelas características, para quando o debtId não bate. */
const pareceAMesmaDivida = (a: Divida, b: Divida): boolean =>
  a.descricao.trim().toLowerCase() === b.descricao.trim().toLowerCase() &&
  Math.round((a.valorParcela || 0) * 100) === Math.round((b.valorParcela || 0) * 100) &&
  a.parcelas === b.parcelas;

/**
 * Parcelas que deveriam estar inativas e ainda não estão.
 *
 * Para cada dívida quitada antecipadamente, pega as parcelas posteriores à
 * quitação. Além do mesmo `debtId`, aceita um grupo diferente que aparente ser
 * a mesma dívida — mas **só** se esse grupo não tiver nenhuma parcela ativa em
 * índice anterior ao da quitação. Um grupo que começa do início é uma dívida
 * paralela de verdade e não pode ser desligado; um grupo que só existe à frente
 * é um fragmento da dívida que acabou de ser quitada.
 */
export const parcelasParaInativar = (dividas: Divida[]): Divida[] => {
  const quitadas = dividas.filter(
    d => d.quitadaEm && d.tipo === 'parcelada' && d.parcelas > 1 && d.parcelaIndex
  );
  if (quitadas.length === 0) return [];

  const aInativar = new Map<string, Divida>();

  quitadas.forEach(quitada => {
    const baseQuitada = baseDaDivida(quitada);
    const indiceQuitacao = quitada.parcelaIndex as number;

    /** O grupo tem parcela ativa antes da quitação? Então é outra dívida. */
    const grupoEhParalelo = (base: string) =>
      dividas.some(
        d =>
          baseDaDivida(d) === base &&
          !d.inativa &&
          d.parcelaIndex !== undefined &&
          d.parcelaIndex <= indiceQuitacao
      );

    dividas.forEach(d => {
      if (d.inativa || d.parcelaIndex === undefined) return;
      if (d.parcelaIndex <= indiceQuitacao) return;
      // Uma parcela que registra uma quitação é histórico: inativá-la apagaria
      // o registro de que a dívida foi liquidada ali.
      if (d.quitadaEm) return;

      const base = baseDaDivida(d);
      const mesmoGrupo = base === baseQuitada;

      if (!mesmoGrupo) {
        if (!pareceAMesmaDivida(d, quitada)) return;
        if (grupoEhParalelo(base)) return;
      }

      aInativar.set(d.id, d);
    });
  });

  return Array.from(aInativar.values());
};

/**
 * Remove parcelas duplicadas de um mês, mantendo a de maior índice.
 *
 * Só agrupa pelo `debtId`: dois documentos com o mesmo debtId na mesma
 * competência são de fato a mesma parcela gravada duas vezes.
 *
 * O agrupamento por descrição e valor que existia antes era lesivo: dois
 * almoços de R$ 9,00 no mesmo mês viram um só lançamento, e o gasto some da
 * tela sem deixar rastro. Lançamentos sem `debtId` passam intactos.
 */
export const deduplicarParcelas = <T extends Divida>(dividas: T[]): T[] => {
  const porGrupo = new Map<string, T[]>();
  const soltas: T[] = [];

  dividas.forEach(d => {
    if (!d.debtId) {
      soltas.push(d);
      return;
    }
    const chave = `${d.debtId}-${d.periodo || 'sem-periodo'}`;
    porGrupo.set(chave, [...(porGrupo.get(chave) || []), d]);
  });

  const escolhidas: T[] = [];
  porGrupo.forEach(grupo => {
    if (grupo.length === 1) {
      escolhidas.push(grupo[0]);
      return;
    }
    const ordenado = [...grupo].sort((a, b) => {
      const ia = a.parcelaIndex ?? -Infinity;
      const ib = b.parcelaIndex ?? -Infinity;
      if (ia !== ib) return ib - ia;
      return b.dataVencimento.localeCompare(a.dataVencimento);
    });
    escolhidas.push(ordenado[0]);
  });

  // Preserva a ordem de entrada, para a tela não embaralhar.
  const mantidos = new Set([...escolhidas, ...soltas].map(d => d.id));
  return dividas.filter(d => mantidos.has(d.id));
};
