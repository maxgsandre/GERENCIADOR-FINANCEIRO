import { describe, expect, it } from 'vitest';
import type { Caixa, CartaoCredito, GastoFixo, ReceitaPrevista, Transacao } from '../App';
import { ErroDeConta, planejarPagamentoFatura, planejarPagamentoFixo, planejarRecebimento } from './contas';

const MES = '2026-12';
const caixas: Caixa[] = [
  { id: 'neon', nome: 'Neon', tipo: 'conta_corrente', initialByMonth: { [MES]: 1000 } },
  { id: 'velho', nome: 'Velho', tipo: 'carteira', initialByMonth: { [MES]: 0 }, arquivado: true },
];
const transacoes: Transacao[] = [
  { id: 't', caixaId: 'neon', tipo: 'saida', valor: 100, descricao: 'Uber', data: `${MES}-02`, hora: '08:00' },
];
const ctx = { caixas, transacoes };
let n = 0;
const gerarId = () => `id${++n}`;
const quando = { data: `${MES}-07`, hora: '22:14' };

const energia: GastoFixo = {
  id: 'gf',
  descricao: 'Energia',
  valor: 146.69,
  categoria: 'Moradia',
  diaVencimento: 29,
  pago: false,
  valorPago: 0,
  periodo: MES,
};

describe('planejarPagamentoFixo', () => {
  it('paga o que falta, registra o pagamento e lanca "Gasto Fixo: X"', () => {
    const p = planejarPagamentoFixo({ gasto: energia, caixaId: 'neon', ...quando }, ctx, gerarId);
    expect(p.gasto).toMatchObject({ pago: true, valorPago: 146.69 });
    expect(p.gasto.pagamentos).toHaveLength(1);
    expect(p.gasto.pagamentos?.[0]).toMatchObject({ valor: 146.69, ...quando, descricao: 'Pagamento manual' });
    expect(p.gasto.pagamentos?.[0].transacaoId).toBe(p.transacao.id);
    expect(p.transacao).toMatchObject({
      caixaId: 'neon',
      tipo: 'saida',
      valor: 146.69,
      descricao: 'Gasto Fixo: Energia',
      categoria: 'Moradia',
      ...quando,
    });
    expect(p.saldoDepois).toBeCloseTo(1000 - 100 - 146.69, 2);
  });

  it('pagamento parcial deixa o gasto em aberto', () => {
    const p = planejarPagamentoFixo({ gasto: energia, caixaId: 'neon', ...quando, valor: 50 }, ctx, gerarId);
    expect(p.gasto).toMatchObject({ pago: false, valorPago: 50 });
  });

  it('recusa gasto ja pago, valor acima do que falta e saldo insuficiente', () => {
    expect(() =>
      planejarPagamentoFixo({ gasto: { ...energia, pago: true }, caixaId: 'neon', ...quando }, ctx, gerarId)
    ).toThrow(ErroDeConta);
    expect(() => planejarPagamentoFixo({ gasto: energia, caixaId: 'neon', ...quando, valor: 200 }, ctx, gerarId)).toThrow(
      ErroDeConta
    );
    const caro = { ...energia, valor: 5000 };
    expect(() => planejarPagamentoFixo({ gasto: caro, caixaId: 'neon', ...quando }, ctx, gerarId)).toThrow(/Saldo insuficiente/);
  });

  it('recusa caixa arquivado', () => {
    expect(() => planejarPagamentoFixo({ gasto: energia, caixaId: 'velho', ...quando }, ctx, gerarId)).toThrow(/arquivado/);
  });
});

describe('planejarRecebimento', () => {
  const ecosus: ReceitaPrevista = {
    id: 'r1',
    descricao: 'Ecosus',
    valor: 8000,
    recebido: false,
    dataVencimento: `${MES}-09`,
    periodo: MES,
    diaVencimento: 9,
  };

  it('marca recebida no caixa e lanca a entrada com receitaId', () => {
    const p = planejarRecebimento({ receita: ecosus, caixaId: 'neon', ...quando }, ctx, gerarId);
    expect(p.receita).toMatchObject({ recebido: true, caixaId: 'neon' });
    expect(p.transacao).toMatchObject({
      tipo: 'entrada',
      valor: 8000,
      descricao: 'Receita recebida: Ecosus',
      categoria: 'Receitas',
      receitaId: 'r1',
    });
  });

  it('recusa receita ja recebida', () => {
    expect(() =>
      planejarRecebimento({ receita: { ...ecosus, recebido: true }, caixaId: 'neon', ...quando }, ctx, gerarId)
    ).toThrow(ErroDeConta);
  });
});

describe('planejarPagamentoFatura', () => {
  const neon = { id: 'card1', nome: 'Neon' } as CartaoCredito;

  it('lanca a saida ligada ao cartao e a competencia', () => {
    const p = planejarPagamentoFatura({ cartao: neon, periodo: MES, valor: 350.55, caixaId: 'neon', ...quando }, ctx, gerarId);
    expect(p.transacao).toMatchObject({
      tipo: 'saida',
      valor: 350.55,
      descricao: 'Pagamento fatura: Fatura Neon',
      categoria: 'Cartão de Crédito',
      referenceCardId: 'card1',
      referencePeriod: MES,
    });
  });

  it('recusa competencia invalida e saldo insuficiente', () => {
    expect(() =>
      planejarPagamentoFatura({ cartao: neon, periodo: '12/2026', valor: 10, caixaId: 'neon', ...quando }, ctx, gerarId)
    ).toThrow(ErroDeConta);
    expect(() =>
      planejarPagamentoFatura({ cartao: neon, periodo: MES, valor: 901, caixaId: 'neon', ...quando }, ctx, gerarId)
    ).toThrow(/Saldo insuficiente/);
  });
});
