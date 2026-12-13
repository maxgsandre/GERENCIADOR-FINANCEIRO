import { describe, expect, it } from 'vitest';
import type { Caixa, Cofrinho, Transacao } from '../App';
import { ErroDeInvestimento, executarMovimentoInvestimento, planejarMovimentoInvestimento } from './investimento';

const MES = '2026-12';
const caixas: Caixa[] = [
  { id: 'neon', nome: 'Neon', tipo: 'conta_corrente', initialByMonth: { [MES]: 12000 } },
  { id: 'velho', nome: 'Velho', tipo: 'carteira', initialByMonth: { [MES]: 500 }, arquivado: true, arquivadoDesdeMes: MES },
];
const transacoes: Transacao[] = [
  { id: 't1', caixaId: 'neon', tipo: 'saida', valor: 1000, descricao: 'Aluguel', data: `${MES}-07`, hora: '10:00' },
];
const casa: Cofrinho = {
  id: 'casa',
  nome: 'Casa',
  saldo: 10000,
  tipo: 'manual',
  valorAplicado: 10000,
  aportes: [],
  dataCriacao: `${MES}-11`,
  cor: '#000',
};
let n = 0;
const gerarId = () => `id${++n}`;
const base = { cofrinho: casa, valor: 2000, data: `${MES}-13`, hora: '09:00', caixaId: 'neon' };

describe('planejarMovimentoInvestimento', () => {
  it('aporte sai do caixa como transacao fora do Dashboard', () => {
    const p = planejarMovimentoInvestimento(base, { caixas, transacoes }, gerarId);
    expect(p.cofrinho.saldo).toBe(12000);
    expect(p.cofrinho.aportes).toEqual([{ data: `${MES}-13`, hora: '09:00', valor: 2000 }]);
    expect(p.movimento).toMatchObject({ tipo: 'aporte', valor: 2000, periodo: MES });
    expect(p.transacao).toMatchObject({
      caixaId: 'neon',
      tipo: 'saida',
      valor: 2000,
      descricao: 'Aporte investimento: Casa',
      categoria: 'Investimentos',
      ignorarDashboard: true,
    });
  });

  it('retirada volta para o caixa como entrada', () => {
    const p = planejarMovimentoInvestimento({ ...base, valor: -500 }, { caixas, transacoes }, gerarId);
    expect(p.cofrinho.saldo).toBe(9500);
    expect(p.movimento.tipo).toBe('retirada');
    expect(p.transacao).toMatchObject({ tipo: 'entrada', valor: 500, descricao: 'Retirada investimento: Casa' });
  });

  it('sem caixa, so mexe no investimento', () => {
    const p = planejarMovimentoInvestimento({ ...base, caixaId: null }, { caixas, transacoes }, gerarId);
    expect(p.transacao).toBeUndefined();
    expect(p.cofrinho.saldo).toBe(12000);
  });

  it('bloqueia aporte maior que o saldo do caixa no mes', () => {
    // 12000 - 1000 = 11000 no mes
    expect(() => planejarMovimentoInvestimento({ ...base, valor: 11000.01 }, { caixas, transacoes }, gerarId)).toThrow(
      ErroDeInvestimento
    );
    expect(() => planejarMovimentoInvestimento({ ...base, valor: 11000 }, { caixas, transacoes }, gerarId)).not.toThrow();
  });

  it('bloqueia retirada maior que o investimento', () => {
    expect(() => planejarMovimentoInvestimento({ ...base, valor: -10001 }, { caixas, transacoes }, gerarId)).toThrow(
      ErroDeInvestimento
    );
  });

  it('recusa caixa arquivado e valor zero', () => {
    expect(() => planejarMovimentoInvestimento({ ...base, caixaId: 'velho' }, { caixas, transacoes }, gerarId)).toThrow(
      ErroDeInvestimento
    );
    expect(() => planejarMovimentoInvestimento({ ...base, valor: 0 }, { caixas, transacoes }, gerarId)).toThrow(
      ErroDeInvestimento
    );
  });
});

describe('executarMovimentoInvestimento', () => {
  it('grava a transacao antes do investimento', async () => {
    const ordem: string[] = [];
    const p = planejarMovimentoInvestimento(base, { caixas, transacoes }, gerarId);
    await executarMovimentoInvestimento(p, {
      saveTransacao: async () => void ordem.push('transacao'),
      saveCofrinho: async () => void ordem.push('cofrinho'),
      saveCofrinhoMovimento: async () => void ordem.push('movimento'),
    });
    expect(ordem).toEqual(['transacao', 'cofrinho', 'movimento']);
  });
});
