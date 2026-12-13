import { describe, expect, it } from 'vitest';

import type { CompraCartao, Divida } from '../App';
import { totaisDasDividas } from './totaisDividas';

/** Parcela i de uma dívida distribuída de n x valor. */
const parcela = (i: number, n: number, valor: number, over: Partial<Divida> = {}): Divida =>
  ({
    id: `carro-${i}`,
    debtId: 'carro',
    descricao: 'Carro',
    valorTotal: valor * n,
    valorParcela: valor,
    valorPago: 0,
    parcelas: n,
    parcelasPagas: 0,
    parcelaIndex: i,
    parcelaTotal: n,
    tipo: 'parcelada',
    categoria: 'Transporte',
    dataVencimento: '2026-09-20',
    pago: false,
    ...over,
  }) as Divida;

const confereSoma = (t: { total: number; pago: number; restante: number }) =>
  expect(t.total).toBeCloseTo(t.pago + t.restante, 2);

describe('totaisDasDividas', () => {
  it('parcelada em dia: pago soma as parcelas pagas, nao uma so', () => {
    const dividas = [1, 2, 3, 4].map((i) => parcela(i, 4, 250, i <= 2 ? { valorPago: 250 } : {}));
    const t = totaisDasDividas(dividas);
    expect(t).toEqual({ total: 1000, pago: 500, restante: 500 });
  });

  it('o restante nao depende de qual parcela vem primeiro na lista', () => {
    const dividas = [1, 2, 3, 4].map((i) => parcela(i, 4, 250, i <= 2 ? { valorPago: 250 } : {}));
    expect(totaisDasDividas([...dividas].reverse())).toEqual(totaisDasDividas(dividas));
  });

  it('quitacao antecipada: parcelas inativas saem, a quitacao vale o que foi pago', () => {
    const dividas = [
      parcela(1, 6, 500, { valorPago: 500 }),
      parcela(2, 6, 500, { valorPago: 1800, quitadaEm: '2026-10' }),
      ...[3, 4, 5, 6].map((i) => parcela(i, 6, 500, { inativa: true })),
    ];
    const t = totaisDasDividas(dividas);
    expect(t).toEqual({ total: 2300, pago: 2300, restante: 0 });
  });

  it('cenario do seed: parcela 1 paga, demais inativas', () => {
    const dividas = [parcela(1, 6, 500, { valorPago: 500 }), ...[2, 3, 4, 5, 6].map((i) => parcela(i, 6, 500, { inativa: true }))];
    const avulsa = {
      id: 'mercadinho',
      descricao: 'Mercadinho',
      valorTotal: 80,
      valorPago: 80,
      parcelas: 1,
      tipo: 'total',
    } as Divida;
    const t = totaisDasDividas([...dividas, avulsa]);
    expect(t).toEqual({ total: 580, pago: 580, restante: 0 });
  });

  it('cadastrada em andamento: parcelas antes da primeira gravada ja estavam pagas', () => {
    const dividas = [3, 4, 5, 6].map((i) => parcela(i, 6, 100));
    expect(totaisDasDividas(dividas)).toEqual({ total: 600, pago: 200, restante: 400 });
  });

  it('centavo do arredondamento na ultima parcela', () => {
    const dividas = [1, 2, 3].map((i) => parcela(i, 3, 33.33, { valorTotal: 100, valorPago: 0 }));
    expect(totaisDasDividas(dividas).total).toBe(100);
  });

  it('cartao: pagamento da fatura nao conta duas vezes', () => {
    const compra: CompraCartao = {
      id: 'c',
      cardId: 'k',
      descricao: 'Tênis',
      valorTotal: 300,
      parcelas: 3,
      valorParcela: 100,
      startMonth: '2026-09',
      dataCompra: '2026-08-30',
      parcelasPagas: 1,
      valorPago: 100,
    };
    const t = totaisDasDividas([], [compra]);
    expect(t).toEqual({ total: 300, pago: 100, restante: 200 });
    confereSoma(t);
  });

  it('pago a mais numa avulsa nao passa do total', () => {
    const avulsa = { id: 'a', descricao: 'A', valorTotal: 50, valorPago: 70, parcelas: 1, tipo: 'total' } as Divida;
    expect(totaisDasDividas([avulsa])).toEqual({ total: 50, pago: 50, restante: 0 });
  });
});
