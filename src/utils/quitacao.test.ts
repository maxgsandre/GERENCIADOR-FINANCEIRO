import { describe, expect, it } from 'vitest';

import { Divida } from '../App';
import { baseDaDivida, deduplicarParcelas, parcelasParaInativar } from './quitacao';

const parcela = (over: Partial<Divida> & { parcelaIndex: number }): Divida => ({
  id: `${over.debtId ?? 'divida'}-${over.parcelaIndex}`,
  descricao: 'Financiamento Carro',
  valorTotal: 23036.16,
  valorPago: 0,
  parcelas: 48,
  parcelasPagas: 0,
  valorParcela: 479.92,
  dataVencimento: '2026-09-20',
  tipo: 'parcelada',
  debtId: 'divida',
  ...over,
});

const ids = (ds: Divida[]) => ds.map(d => d.id).sort();

describe('baseDaDivida', () => {
  it('usa o debtId quando existe', () => {
    expect(baseDaDivida(parcela({ parcelaIndex: 3, debtId: 'abc' }))).toBe('abc');
  });

  it('cai para o id sem o sufixo da parcela', () => {
    const d = parcela({ parcelaIndex: 3 });
    expect(baseDaDivida({ ...d, id: 'abc-3', debtId: undefined })).toBe('abc');
  });
});

describe('parcelasParaInativar', () => {
  it('devolve vazio quando nada foi quitado', () => {
    expect(parcelasParaInativar([parcela({ parcelaIndex: 1 }), parcela({ parcelaIndex: 2 })])).toEqual([]);
  });

  it('pega as parcelas posteriores a quitacao', () => {
    const dividas = [
      parcela({ parcelaIndex: 33 }),
      parcela({ parcelaIndex: 34, quitadaEm: '2026-09' }),
      parcela({ parcelaIndex: 35 }),
      parcela({ parcelaIndex: 36 }),
    ];

    expect(ids(parcelasParaInativar(dividas))).toEqual(['divida-35', 'divida-36']);
  });

  it('nao mexe em parcelas anteriores nem na propria quitada', () => {
    const dividas = [parcela({ parcelaIndex: 33 }), parcela({ parcelaIndex: 34, quitadaEm: '2026-09' })];

    expect(parcelasParaInativar(dividas)).toEqual([]);
  });

  it('ignora o que ja esta inativo', () => {
    const dividas = [
      parcela({ parcelaIndex: 34, quitadaEm: '2026-09' }),
      parcela({ parcelaIndex: 35, inativa: true }),
    ];

    expect(parcelasParaInativar(dividas)).toEqual([]);
  });

  it('alcanca parcelas orfas, com debtId diferente', () => {
    // O caso real: a quitação inativou de 35 a 46 sob o debtId original, mas as
    // parcelas 45 e 46 existiam de novo sob outro debtId e sobreviveram.
    const dividas = [
      parcela({ parcelaIndex: 34, quitadaEm: '2026-09' }),
      parcela({ parcelaIndex: 45, inativa: true }),
      parcela({ parcelaIndex: 45, debtId: 'orfa' }),
      parcela({ parcelaIndex: 46, debtId: 'orfa' }),
    ];

    expect(ids(parcelasParaInativar(dividas))).toEqual(['orfa-45', 'orfa-46']);
  });

  it('nao desliga uma divida paralela que comecou do inicio', () => {
    // Mesma descrição e mesmo valor, mas com parcelas ativas desde o começo:
    // é outro financiamento, não um fragmento do que foi quitado.
    const dividas = [
      parcela({ parcelaIndex: 34, quitadaEm: '2026-09' }),
      parcela({ parcelaIndex: 2, debtId: 'outra' }),
      parcela({ parcelaIndex: 40, debtId: 'outra' }),
    ];

    expect(parcelasParaInativar(dividas)).toEqual([]);
  });

  it('nao alcanca outra divida so porque o indice e maior', () => {
    const dividas = [
      parcela({ parcelaIndex: 34, quitadaEm: '2026-09' }),
      parcela({ parcelaIndex: 40, debtId: 'outra', descricao: 'Empréstimo Pessoal' }),
    ];

    expect(parcelasParaInativar(dividas)).toEqual([]);
  });

  it('nao alcanca parcela de mesmo nome com valor diferente', () => {
    const dividas = [
      parcela({ parcelaIndex: 34, quitadaEm: '2026-09' }),
      parcela({ parcelaIndex: 40, debtId: 'outra', valorParcela: 123.45 }),
    ];

    expect(parcelasParaInativar(dividas)).toEqual([]);
  });

  it('preserva a parcela que registra uma quitacao', () => {
    // Inativar a parcela 34 apagaria o registro de que a dívida foi liquidada
    // ali. Ela é histórico, não cobrança futura.
    const dividas = [
      parcela({ parcelaIndex: 30, quitadaEm: '2026-05' }),
      parcela({ parcelaIndex: 34, quitadaEm: '2026-09' }),
      parcela({ parcelaIndex: 35 }),
    ];

    expect(ids(parcelasParaInativar(dividas))).toEqual(['divida-35']);
  });

  it('nao repete a mesma parcela quando duas quitacoes a alcancam', () => {
    const dividas = [
      parcela({ parcelaIndex: 30, quitadaEm: '2026-05' }),
      parcela({ parcelaIndex: 32, quitadaEm: '2026-07' }),
      parcela({ parcelaIndex: 35 }),
    ];

    expect(ids(parcelasParaInativar(dividas))).toEqual(['divida-35']);
  });
});

describe('deduplicarParcelas', () => {
  const esporadica = (id: string, descricao: string, valor: number): Divida => ({
    id,
    descricao,
    valorTotal: valor,
    valorPago: valor,
    parcelas: 1,
    parcelasPagas: 1,
    valorParcela: valor,
    dataVencimento: '2026-09-10',
    tipo: 'total',
    periodo: '2026-09',
  });

  it('nao mexe quando nao ha duplicata', () => {
    const ds = [parcela({ parcelaIndex: 1 }), parcela({ parcelaIndex: 2, debtId: 'outra' })];

    expect(deduplicarParcelas(ds)).toHaveLength(2);
  });

  it('colapsa dois documentos do mesmo debtId e competencia', () => {
    const ds = [
      parcela({ parcelaIndex: 3, periodo: '2026-09' }),
      { ...parcela({ parcelaIndex: 4, periodo: '2026-09' }), id: 'divida-4' },
    ];

    const r = deduplicarParcelas(ds);

    expect(r).toHaveLength(1);
    expect(r[0].parcelaIndex).toBe(4); // mantém o maior índice
  });

  it('nao colapsa o mesmo debtId em competencias diferentes', () => {
    const ds = [
      parcela({ parcelaIndex: 3, periodo: '2026-09' }),
      parcela({ parcelaIndex: 4, periodo: '2026-10' }),
    ];

    expect(deduplicarParcelas(ds)).toHaveLength(2);
  });

  it('preserva gastos iguais sem debtId', () => {
    // Dois almoços de R$ 9,00 no mesmo mês são dois gastos de verdade. A regra
    // antiga os agrupava e escondia um deles da tela.
    const ds = [esporadica('a1', 'Almoço', 9), esporadica('a2', 'Almoço', 9)];

    expect(deduplicarParcelas(ds)).toHaveLength(2);
  });

  it('mantem a ordem de entrada', () => {
    const ds = [
      esporadica('a1', 'Almoço', 9),
      parcela({ parcelaIndex: 3, periodo: '2026-09' }),
      esporadica('a2', 'Mercado', 50),
    ];

    expect(deduplicarParcelas(ds).map(d => d.id)).toEqual(['a1', 'divida-3', 'a2']);
  });
});
