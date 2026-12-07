import { describe, expect, it } from 'vitest';

import type { Caixa, Transacao } from '../App';
import {
  arquivadoNoMes,
  arquivarCaixa,
  caixasArquivados,
  caixasDoMes,
  caixasParaLancar,
  primeiroCaixaAtivoId,
  reativarCaixa,
} from './caixasArquivados';

const ativo = { id: 'neon', nome: 'Neon', saldo: 0, tipo: 'conta_corrente' } as Caixa;
const nubank = arquivarCaixa(
  { id: 'nubank', nome: 'Nubank', saldo: 1.58, tipo: 'conta_corrente' } as Caixa,
  '2026-12',
);
const caixas = [nubank, ativo];

const tx = (caixaId: string, data: string) =>
  ({
    id: `${caixaId}-${data}`,
    caixaId,
    tipo: 'saida',
    valor: 10,
    descricao: 'x',
    data,
    hora: '10:00',
  }) as Transacao;

describe('arquivadoNoMes', () => {
  it('vale do mês do arquivamento em diante', () => {
    expect(arquivadoNoMes(nubank, '2026-11')).toBe(false);
    expect(arquivadoNoMes(nubank, '2026-12')).toBe(true);
    expect(arquivadoNoMes(nubank, '2027-03')).toBe(true);
  });

  it('caixa ativo nunca está arquivado', () => {
    expect(arquivadoNoMes(ativo, '2026-12')).toBe(false);
  });
});

describe('caixasDoMes', () => {
  it('meses anteriores ao arquivamento continuam mostrando o caixa', () => {
    expect(caixasDoMes(caixas, '2026-11', []).map((c) => c.id)).toEqual(['nubank', 'neon']);
  });

  it('do mês do arquivamento em diante o caixa some', () => {
    expect(caixasDoMes(caixas, '2026-12', []).map((c) => c.id)).toEqual(['neon']);
    expect(caixasDoMes(caixas, '2027-01', []).map((c) => c.id)).toEqual(['neon']);
  });

  it('se ainda houver lançamento no mês, o caixa aparece para nada ficar escondido', () => {
    expect(caixasDoMes(caixas, '2026-12', [tx('nubank', '2026-12-03')]).map((c) => c.id)).toEqual([
      'nubank',
      'neon',
    ]);
    expect(caixasDoMes(caixas, '2027-01', [tx('nubank', '2026-12-03')]).map((c) => c.id)).toEqual([
      'neon',
    ]);
  });
});

describe('caixasParaLancar', () => {
  it('lançamento novo só em caixa ativo', () => {
    expect(caixasParaLancar(caixas).map((c) => c.id)).toEqual(['neon']);
  });

  it('ao editar um lançamento antigo, o caixa arquivado dele continua na lista', () => {
    expect(caixasParaLancar(caixas, 'nubank').map((c) => c.id)).toEqual(['nubank', 'neon']);
  });

  it('o caixa sugerido é o primeiro ativo', () => {
    expect(primeiroCaixaAtivoId(caixas)).toBe('neon');
    expect(primeiroCaixaAtivoId([nubank])).toBeNull();
    expect(primeiroCaixaAtivoId(undefined)).toBeNull();
  });
});

describe('arquivar e reativar', () => {
  it('arquivar só acrescenta as duas marcações', () => {
    expect(nubank).toEqual({
      id: 'nubank',
      nome: 'Nubank',
      saldo: 1.58,
      tipo: 'conta_corrente',
      arquivado: true,
      arquivadoDesdeMes: '2026-12',
    });
    expect(caixasArquivados(caixas).map((c) => c.id)).toEqual(['nubank']);
  });

  it('reativar devolve o caixa como era, sem campos undefined', () => {
    const volta = reativarCaixa(nubank);
    expect(volta).toEqual({ id: 'nubank', nome: 'Nubank', saldo: 1.58, tipo: 'conta_corrente' });
    expect('arquivado' in volta).toBe(false);
    expect('arquivadoDesdeMes' in volta).toBe(false);
  });
});
