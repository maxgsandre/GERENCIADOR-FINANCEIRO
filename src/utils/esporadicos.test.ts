import { describe, expect, it } from 'vitest';
import type { Divida, Transacao } from '../App';
import { ehDividaEsporadica, ehGastoEsporadico, gastosEsporadicosDoMes } from './esporadicos';

const MES = '2026-12';
const tx = (over: Partial<Transacao>): Transacao => ({
  id: Math.random().toString(36).slice(2),
  caixaId: 'neon',
  tipo: 'saida',
  valor: 10,
  descricao: 'Uber',
  categoria: 'Transporte',
  data: `${MES}-10`,
  hora: '08:43',
  ...over,
});

describe('ehGastoEsporadico', () => {
  it('saida comum e esporadica', () => {
    expect(ehGastoEsporadico(tx({}))).toBe(true);
  });

  it('entrada nao e gasto', () => {
    expect(ehGastoEsporadico(tx({ tipo: 'entrada' }))).toBe(false);
  });

  it('o que esta fora do Dashboard nao conta (investimento, ajuste)', () => {
    expect(ehGastoEsporadico(tx({ ignorarDashboard: true }))).toBe(false);
  });

  it('transferencia entre caixas nao conta', () => {
    expect(ehGastoEsporadico(tx({ transferenciaId: 'x' }))).toBe(false);
  });

  it('pagamento de fatura nao conta, nem pelo vinculo ao cartao', () => {
    expect(ehGastoEsporadico(tx({ descricao: 'Pagamento fatura: Fatura Neon', categoria: 'Cartão de Crédito' }))).toBe(false);
    expect(ehGastoEsporadico(tx({ descricao: 'Qualquer', referenceCardId: 'c1' }))).toBe(false);
  });

  it.each([
    'Gasto Fixo: Aluguel',
    'Gasto Fixo: Energia - parcial',
    'Gasto fixo pago: Internet',
    'Pagamento dívida: Nubank',
    'Pagamento cartão: Cama Alice',
    'Aporte investimento: Casa',
  ])('pagamento de algo previsto nao conta: %s', (descricao) => {
    expect(ehGastoEsporadico(tx({ descricao }))).toBe(false);
  });
});

describe('ehDividaEsporadica', () => {
  const d = (over: Partial<Divida>) => ({ tipo: 'total', ...over }) as Divida;
  it('divida total cadastrada a mao conta', () => {
    expect(ehDividaEsporadica(d({}))).toBe(true);
  });
  it('a gemea criada pela transacao nao conta, a transacao ja conta', () => {
    expect(ehDividaEsporadica(d({ criadaViaTransacao: true }))).toBe(false);
  });
  it('parcelada nao e esporadica', () => {
    expect(ehDividaEsporadica(d({ tipo: 'parcelada' }))).toBe(false);
  });
});

describe('gastosEsporadicosDoMes', () => {
  it('soma transacoes e dividas manuais por categoria, sem contar a gemea', () => {
    const uber = tx({ valor: 12.98 });
    const almoco = tx({ valor: 20, descricao: 'Alimentação Débora', categoria: 'Alimentação Ext Débora' });
    const semCategoria = tx({ valor: 5, categoria: undefined });
    const fixo = tx({ valor: 800, descricao: 'Gasto Fixo: Aluguel', categoria: 'Moradia' });
    const gemea = {
      id: 'g',
      descricao: 'Uber',
      tipo: 'total',
      valorTotal: 12.98,
      valorPago: 12.98,
      periodo: MES,
      criadaViaTransacao: true,
      categoria: 'Transporte',
    } as Divida;
    const manual = {
      id: 'm',
      descricao: 'Presente',
      tipo: 'total',
      valorTotal: 100,
      valorPago: 0,
      periodo: MES,
      categoria: 'Presentes',
    } as Divida;

    const r = gastosEsporadicosDoMes([uber, almoco, semCategoria, fixo], [gemea, manual], MES);

    expect(r.transacoes).toEqual([uber, almoco, semCategoria]);
    expect(r.dividas).toEqual([manual]);
    expect(r.porCategoria).toEqual({
      Transporte: 12.98,
      'Alimentação Ext Débora': 20,
      Esporádicos: 5,
      Presentes: 100,
    });
    expect(r.total).toBeCloseTo(137.98, 2);
  });
});
