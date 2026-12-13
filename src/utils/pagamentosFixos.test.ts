import { describe, expect, it } from 'vitest';
import type { GastoFixo, Transacao } from '../App';
import {
  comPagamentoAtualizado,
  pagamentoDaTransacao,
  semPagamento,
  totaisDosGastosFixos,
  transacaoDoPagamento,
} from './pagamentosFixos';

const MES = '2026-12';
const saida = (over: Partial<Transacao>): Transacao => ({
  id: 't',
  caixaId: 'neon',
  tipo: 'saida',
  valor: 146.69,
  descricao: 'Gasto Fixo: Energia',
  data: `${MES}-07`,
  hora: '22:14',
  ...over,
});
const energia = (over: Partial<GastoFixo> = {}): GastoFixo => ({
  id: 'gf',
  descricao: 'Energia',
  valor: 146.69,
  categoria: 'Moradia',
  diaVencimento: 29,
  pago: true,
  valorPago: 146.69,
  periodo: MES,
  pagamentos: [{ id: 'p1', valor: 146.69, data: `${MES}-07`, hora: '22:14', transacaoId: 't1' }],
  ...over,
});

describe('pagamentos de gasto fixo', () => {
  it('acha o pagamento pelo vinculo, mesmo com descricao diferente', () => {
    const t = saida({ id: 't1', descricao: 'Luz renomeada' });
    expect(pagamentoDaTransacao([energia()], t)?.pagamento.id).toBe('p1');
  });

  it('pagamento antigo: acha pela descricao, valor, data e hora', () => {
    const antigo = energia({ pagamentos: [{ id: 'p0', valor: 146.69, data: `${MES}-07`, hora: '22:14' }] });
    expect(pagamentoDaTransacao([antigo], saida({ id: 'x' }))?.pagamento.id).toBe('p0');
    expect(pagamentoDaTransacao([antigo], saida({ id: 'x', descricao: 'Gasto Fixo: Energia - parcial' }))?.pagamento.id).toBe('p0');
    // Outro valor ou outro gasto nao bate.
    expect(pagamentoDaTransacao([antigo], saida({ id: 'x', valor: 10 }))).toBeUndefined();
    expect(pagamentoDaTransacao([antigo], saida({ id: 'x', descricao: 'Gasto Fixo: Energia Solar' }))).toBeUndefined();
  });

  it('com vinculo, nao cai no reconhecimento pelo nome', () => {
    // O pagamento aponta para t1; uma saida t2 identica nao e dele.
    expect(pagamentoDaTransacao([energia()], saida({ id: 't2' }))).toBeUndefined();
  });

  it('entrada nunca e pagamento', () => {
    expect(pagamentoDaTransacao([energia()], saida({ id: 't1', tipo: 'entrada' }))).toBeUndefined();
  });

  it('sem o pagamento, o gasto volta a ficar em aberto', () => {
    expect(semPagamento(energia(), 'p1')).toMatchObject({ pago: false, valorPago: 0, pagamentos: [] });
  });

  it('o pagamento acompanha a transacao editada', () => {
    const g = comPagamentoAtualizado(energia(), 'p1', saida({ id: 't1', valor: 100, hora: '08:00' }));
    expect(g.pagamentos?.[0]).toMatchObject({ valor: 100, hora: '08:00', transacaoId: 't1' });
    expect(g).toMatchObject({ valorPago: 100, pago: false });
  });

  it('acha a transacao de um pagamento', () => {
    const t1 = saida({ id: 't1' });
    expect(transacaoDoPagamento(energia(), energia().pagamentos![0], [saida({ id: 'outra' }), t1])).toBe(t1);
  });
});

describe('totais dos gastos fixos', () => {
  it('conta que veio maior vale o que foi pago', () => {
    const luz = energia({ valor: 100, valorPago: 300, pago: true });
    const agua = energia({ id: 'agua', valor: 80, valorPago: 30, pago: false, pagamentos: [] });
    expect(totaisDosGastosFixos([luz, agua])).toEqual({ total: 380, pago: 330, aPagar: 50 });
  });

  it('marcado como pago sem valor informado vale o previsto', () => {
    expect(totaisDosGastosFixos([energia({ valor: 99.9, valorPago: undefined, pago: true })])).toEqual({
      total: 99.9,
      pago: 99.9,
      aPagar: 0,
    });
  });
});
