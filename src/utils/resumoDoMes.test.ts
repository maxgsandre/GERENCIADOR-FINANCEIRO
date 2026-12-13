import { describe, expect, it } from 'vitest';

import type { Caixa, Divida, GastoFixo, ReceitaPrevista, Transacao } from '../App';
import { calcularResumoDoMes, type DadosFinanceiros } from './resumoDoMes';

/**
 * Mesmo cenário de scripts/seed-emulator.mjs. Os valores esperados são os que
 * e2e/tests/dashboard.spec.ts confirma na tela: se este teste e o E2E batem com
 * os mesmos números, o resumo e o Dashboard estão dizendo a mesma coisa.
 */
const MES = '2026-09';
const OUTUBRO = '2026-10';

const caixas = [
  { id: 'caixa-corrente', nome: 'Conta Corrente', saldo: 0, tipo: 'conta_corrente', initialByMonth: { [MES]: 2000 } },
  { id: 'caixa-carteira', nome: 'Carteira', saldo: 0, tipo: 'carteira', initialByMonth: { [MES]: 150 } },
] as unknown as Caixa[];

const transacoes = [
  { id: 'tx-salario', caixaId: 'caixa-corrente', tipo: 'entrada', valor: 5000, descricao: 'Salário', categoria: 'Salário', data: `${MES}-05`, hora: '09:00' },
  { id: 'tx-mercado', caixaId: 'caixa-corrente', tipo: 'saida', valor: 350.5, descricao: 'Mercado', categoria: 'Feira', data: `${MES}-08`, hora: '18:30' },
] as Transacao[];

const gastosFixos = [
  { id: 'gf-aluguel', descricao: 'Aluguel', valor: 1200, categoria: 'Moradia', diaVencimento: 10, pago: false, periodo: MES },
  { id: 'gf-internet', descricao: 'Internet', valor: 99.9, categoria: 'Utilidades', diaVencimento: 15, pago: true, valorPago: 99.9, periodo: MES },
] as unknown as GastoFixo[];

const receitasPrevistas = [
  { id: 'rc-salario', descricao: 'Salário', valor: 5000, recebido: true, dataVencimento: `${MES}-05`, periodo: MES, diaVencimento: 5, caixaId: 'caixa-corrente' },
] as unknown as ReceitaPrevista[];

const parcelas = Array.from({ length: 6 }, (_, i) => {
  const mes = 9 + i;
  const ano = 2026 + Math.floor((mes - 1) / 12);
  const periodo = `${ano}-${String(((mes - 1) % 12) + 1).padStart(2, '0')}`;
  return {
    id: `divida-carro-${i + 1}`,
    debtId: 'divida-carro',
    descricao: 'Financiamento Carro',
    valorTotal: 3000,
    valorPago: i === 0 ? 500 : 0,
    parcelas: 6,
    parcelasPagas: i === 0 ? 1 : 0,
    parcelaIndex: i + 1,
    parcelaTotal: 6,
    valorParcela: 500,
    dataVencimento: `${periodo}-20`,
    tipo: 'parcelada',
    categoria: 'Transporte',
    periodo,
    ...(i > 0 ? { inativa: true } : {}),
  };
}) as unknown as Divida[];

const esporadica = {
  id: 'divida-mercadinho',
  descricao: 'Mercadinho',
  valorTotal: 80,
  valorPago: 80,
  parcelas: 1,
  parcelasPagas: 1,
  valorParcela: 80,
  dataVencimento: `${MES}-03`,
  tipo: 'total',
  categoria: 'Lazer/Saídas',
  pago: true,
  periodo: MES,
} as unknown as Divida;

const dados: DadosFinanceiros = {
  caixas,
  transacoes,
  receitasPrevistas,
  gastosFixos,
  dividas: [...parcelas, esporadica],
  comprasCartao: [],
  cartoes: [],
  cofrinhos: [],
};

describe('calcularResumoDoMes — mesmos numeros do Dashboard', () => {
  const setembro = calcularResumoDoMes(dados, MES);

  it('Total em Caixas soma o saldo do mes de cada caixa', () => {
    expect(setembro.totalEmCaixas).toBe(2150 + 5000 - 350.5);
    expect(setembro.caixas).toEqual([
      { id: 'caixa-corrente', nome: 'Conta Corrente', saldo: 6649.5 },
      { id: 'caixa-carteira', nome: 'Carteira', saldo: 150 },
    ]);
  });

  it('entradas e saidas do extrato', () => {
    expect(setembro.entradas).toBe(5000);
    expect(setembro.saidas).toBe(350.5);
  });

  it('gastos fixos com o que ja foi pago', () => {
    expect(setembro.gastosFixos).toEqual({ total: 1299.9, pago: 99.9, aPagar: 1200 });
  });

  it('dividas parceladas e esporadicas', () => {
    expect(setembro.dividasParceladas).toBe(500);
    // A dívida "Mercadinho" + a saída "Mercado", que não estava prevista.
    expect(setembro.dividasEsporadicas).toBe(80 + 350.5);
  });

  it('receitas previstas separando o que ja foi recebido', () => {
    expect(setembro.receitasPrevistas).toEqual({ total: 5000, recebido: 5000, aReceber: 0 });
  });

  it('previsao = receitas - (fixos + parceladas + esporadicas)', () => {
    expect(setembro.totalGastos).toBe(1299.9 + 500 + 430.5);
    expect(setembro.previsao).toBe(5000 - (1299.9 + 500 + 430.5));
  });

  it('gastos por categoria, do maior para o menor', () => {
    expect(setembro.gastosPorCategoria).toEqual([
      { categoria: 'Moradia', valor: 1200 },
      { categoria: 'Transporte', valor: 500 },
      { categoria: 'Feira', valor: 350.5 },
      { categoria: 'Utilidades', valor: 99.9 },
      { categoria: 'Lazer/Saídas', valor: 80 },
    ]);
  });
});

describe('calcularResumoDoMes — quitacao antecipada', () => {
  const outubro = calcularResumoDoMes(dados, OUTUBRO);

  it('a parcela inativa de outubro nao conta', () => {
    expect(outubro.dividasParceladas).toBe(0);
  });

  it('o saldo dos caixas se propaga para o mes seguinte', () => {
    expect(outubro.totalEmCaixas).toBe(6799.5);
  });

  it('outubro nao herda os gastos fixos de setembro', () => {
    expect(outubro.gastosFixos.total).toBe(0);
  });
});

describe('calcularResumoDoMes — caixa arquivado', () => {
  const arquivada = {
    ...dados,
    caixas: [caixas[0], { ...caixas[1], arquivado: true, arquivadoDesdeMes: OUTUBRO }] as Caixa[],
  };

  it('antes do arquivamento o caixa continua no total', () => {
    expect(calcularResumoDoMes(arquivada, MES).caixas.map((c) => c.id)).toEqual(['caixa-corrente', 'caixa-carteira']);
  });

  it('do mes do arquivamento em diante sai da lista e do Total em Caixas', () => {
    const outubro = calcularResumoDoMes(arquivada, OUTUBRO);
    expect(outubro.caixas.map((c) => c.id)).toEqual(['caixa-corrente']);
    expect(outubro.totalEmCaixas).toBe(6799.5 - 150);
  });
});

describe('calcularResumoDoMes — cartao', () => {
  it('compra a vista, mesmo quitada, entra nos gastos do mes', () => {
    const comCartao: DadosFinanceiros = {
      ...dados,
      cartoes: [{ id: 'k', nome: 'Cartão', limite: 3000, diaVencimento: 15 }],
      comprasCartao: [
        {
          id: 'c1',
          cardId: 'k',
          descricao: 'Farmácia',
          valorTotal: 40,
          parcelas: 1,
          valorParcela: 40,
          startMonth: MES,
          dataCompra: `${MES}-02`,
          parcelasPagas: 1,
          valorPago: 40,
        },
      ],
    };
    const r = calcularResumoDoMes(comCartao, MES);
    const semCartao = calcularResumoDoMes(dados, MES);
    expect(r.parcelasCartao).toBe(40);
    expect(r.totalGastos).toBeCloseTo(semCartao.totalGastos + 40, 2);
  });
});
