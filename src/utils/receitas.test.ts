import { describe, expect, it } from 'vitest';
import { descricaoDoRecebimento, ehRecebimentoDa, receitaFoiRecebida } from './receitas';

const ecosus = { id: 'r1', descricao: 'Ecosus' };

describe('ehRecebimentoDa', () => {
  it('reconhece pelo receitaId, mesmo depois de renomear a receita', () => {
    const t = { tipo: 'entrada' as const, descricao: 'Receita recebida: Ecosus', receitaId: 'r1' };
    expect(ehRecebimentoDa({ id: 'r1', descricao: 'Sistema - Ecosus' }, t)).toBe(true);
  });

  it('nao confunde receitas de mesmo nome quando a transacao tem receitaId', () => {
    const t = { tipo: 'entrada' as const, descricao: 'Receita recebida: Ecosus', receitaId: 'outra' };
    expect(ehRecebimentoDa(ecosus, t)).toBe(false);
  });

  it('transacao antiga, sem receitaId, e reconhecida pela descricao', () => {
    const t = { tipo: 'entrada' as const, descricao: descricaoDoRecebimento(ecosus) };
    expect(ehRecebimentoDa(ecosus, t)).toBe(true);
  });

  it('transacao antiga de saida com o mesmo texto nao conta', () => {
    const t = { tipo: 'saida' as const, descricao: descricaoDoRecebimento(ecosus) };
    expect(ehRecebimentoDa(ecosus, t)).toBe(false);
  });
});

describe('receitaFoiRecebida', () => {
  it('procura em todas as transacoes', () => {
    const ts = [
      { tipo: 'saida' as const, descricao: 'Uber' },
      { tipo: 'entrada' as const, descricao: 'qualquer', receitaId: 'r1' },
    ];
    expect(receitaFoiRecebida(ecosus, ts)).toBe(true);
    expect(receitaFoiRecebida({ id: 'r2', descricao: 'Cartorio' }, ts)).toBe(false);
  });
});
