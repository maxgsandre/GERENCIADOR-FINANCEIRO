import type { CompraCartao, Divida, Transacao } from '../App';
import { pagoDasCompras } from './monthlyCalculations';
import { baseDaDivida } from './quitacao';

export interface TotaisDeDividas {
  total: number;
  pago: number;
  restante: number;
}

const centavos = (v: number) => Math.round(v * 100) / 100;

/**
 * Valor da parcela `indice` (1..n): a diferença de arredondamento vai na última,
 * como em todo o resto do sistema.
 */
const valorDaParcela = (valorParcela: number, valorTotal: number, n: number, indice: number) => {
  const delta = Math.round(valorTotal * 100) - Math.round(valorParcela * 100) * n;
  return valorParcela + (indice === n && Math.abs(delta) < n * 100 ? delta / 100 : 0);
};

/**
 * Totais da aba Dívidas, sem filtro de mês. Garante Total = Pago + Restante.
 *
 * Dívida distribuída (um documento por parcela, com `parcelaTotal`):
 * - parcela inativa (quitação antecipada) não entra em nenhum total;
 * - parcela que registra a quitação vale o que foi pago nela;
 * - parcela anterior à primeira gravada já tinha sido paga antes de a dívida
 *   entrar no sistema (cadastro "em andamento");
 * - parcela sem documento depois disso ainda está em aberto.
 *
 * Antes, o restante vinha de uma parcela qualquer do grupo e contava as parcelas
 * pelo calendário, não pelo pagamento; o pago lia só uma parcela.
 */
export const totaisDasDividas = (
  dividas: Divida[],
  comprasCartao: CompraCartao[] = [],
  transacoes: Transacao[] = []
): TotaisDeDividas => {
  let total = 0;
  let pago = 0;

  const grupos = new Map<string, Divida[]>();
  dividas.forEach((d) => {
    if (d.parcelaIndex !== undefined && d.parcelaTotal !== undefined) {
      const base = baseDaDivida(d);
      grupos.set(base, [...(grupos.get(base) || []), d]);
      return;
    }
    if (d.inativa) return;
    // Dívida de documento único.
    const n = d.parcelas || 1;
    const valorTotal = d.valorTotal || 0;
    let pagoDela = d.valorPago || 0;
    if (d.tipo === 'parcelada' && n > 1) {
      const valorParcela = d.valorParcela || valorTotal / n;
      pagoDela = Math.max(pagoDela, (d.parcelasPagas || 0) * valorParcela);
    }
    total += valorTotal;
    pago += Math.min(pagoDela, valorTotal);
  });

  grupos.forEach((parcelas) => {
    const ref = parcelas.find((p) => !p.inativa && p.valorParcela) || parcelas[0];
    const n = ref.parcelaTotal || ref.parcelas || 1;
    const valorParcela = ref.valorParcela || (ref.valorTotal || 0) / n;
    const valorTotal = ref.valorTotal && ref.valorTotal >= valorParcela * (n - 1) ? ref.valorTotal : valorParcela * n;
    const porIndice = new Map<number, Divida>();
    parcelas.forEach((p) => {
      // Duas parcelas no mesmo índice: vale a ativa.
      const atual = porIndice.get(p.parcelaIndex as number);
      if (!atual || (atual.inativa && !p.inativa)) porIndice.set(p.parcelaIndex as number, p);
    });
    const primeira = Math.min(...Array.from(porIndice.keys()));
    const quitacao = parcelas.find((p) => p.quitadaEm && !p.inativa);

    for (let i = 1; i <= n; i++) {
      const p = porIndice.get(i);
      const devidoNormal = valorDaParcela(valorParcela, valorTotal, n, i);
      if (quitacao && i > (quitacao.parcelaIndex as number)) continue;
      if (!p) {
        total += devidoNormal;
        if (i < primeira) pago += devidoNormal;
        continue;
      }
      if (p.inativa) continue;
      const pagoNela = p.valorPago || 0;
      const devido = p.quitadaEm ? Math.max(pagoNela, 0) : devidoNormal;
      total += devido;
      pago += Math.min(pagoNela, devido);
    }
  });

  // Cartão: o pago vem também dos pagamentos de fatura, que não mexem na compra.
  const pagos = pagoDasCompras(comprasCartao, transacoes);
  comprasCartao.forEach((c) => {
    total += c.valorTotal || 0;
    pago += pagos.get(c.id) || 0;
  });

  total = centavos(total);
  pago = centavos(pago);
  return { total, pago, restante: centavos(Math.max(0, total - pago)) };
};
