import { describe, expect, it } from 'vitest';

import type { Caixa, Transacao } from '../App';
import { ErroDeLancamento, executarLancamento, planejarLancamento, type PedidoLancamento } from './lancamento';
import { NomeAmbiguo, NomeNaoEncontrado, normalizar, resolverPorNome } from './resolver';

const MES = '2026-09';

const caixas = [
  { id: 'cc', nome: 'Conta Corrente', saldo: 999, tipo: 'conta_corrente', initialByMonth: { [MES]: 2000 } },
  { id: 'carteira', nome: 'Carteira', saldo: 0, tipo: 'carteira', initialByMonth: { [MES]: 150 } },
] as unknown as Caixa[];

const transacoes = [
  { id: 't1', caixaId: 'cc', tipo: 'saida', valor: 350.5, descricao: 'Mercado', data: `${MES}-08`, hora: '18:30' },
] as Transacao[];

const base: PedidoLancamento = {
  caixaId: 'cc',
  tipo: 'saida',
  valor: 80,
  descricao: 'Gasolina',
  categoria: 'Transporte',
  data: `${MES}-20`,
  hora: '19:45',
};

let seq = 0;
const gerarId = () => `id-${++seq}`;

describe('planejarLancamento', () => {
  it('saida: grava a transacao como a tela grava', () => {
    const plano = planejarLancamento(base, { caixas, transacoes }, gerarId);
    expect(plano.transacao).toMatchObject({
      caixaId: 'cc',
      tipo: 'saida',
      valor: 80,
      descricao: 'Gasolina',
      categoria: 'Transporte',
      data: `${MES}-20`,
      hora: '19:45',
      ignorarDashboard: false,
    });
  });

  it('saida: cria a divida esporadica ja paga, como a tela faz por padrao', () => {
    const plano = planejarLancamento(base, { caixas, transacoes }, gerarId);
    expect(plano.divida).toMatchObject({
      descricao: 'Gasolina',
      valorTotal: 80,
      valorPago: 80,
      parcelas: 1,
      parcelasPagas: 1,
      tipo: 'total',
      dataVencimento: `${MES}-20`,
      categoria: 'Transporte',
      criadaViaTransacao: true,
      pago: true,
    });
  });

  it('o saldo legado do caixa vira o saldo do mes depois do lancamento, nao o campo antigo', () => {
    const plano = planejarLancamento(base, { caixas, transacoes }, gerarId);
    // 2000 inicial - 350,50 do mercado - 80 agora. O campo antigo (999) e ignorado.
    expect(plano.saldoDepois).toBeCloseTo(1569.5, 2);
    expect(plano.caixa.saldo).toBeCloseTo(1569.5, 2);
  });

  it('entrada: soma ao saldo e nao cria divida', () => {
    const plano = planejarLancamento({ ...base, tipo: 'entrada', valor: 100 }, { caixas, transacoes }, gerarId);
    expect(plano.divida).toBeUndefined();
    expect(plano.saldoDepois).toBeCloseTo(1749.5, 2);
  });

  it('saida sem a lista de dividas, quando pedido', () => {
    const plano = planejarLancamento({ ...base, adicionarDivida: false }, { caixas, transacoes }, gerarId);
    expect(plano.divida).toBeUndefined();
  });

  it('fora do Dashboard marca ignorarDashboard', () => {
    const plano = planejarLancamento({ ...base, incluirNoDashboard: false }, { caixas, transacoes }, gerarId);
    expect(plano.transacao.ignorarDashboard).toBe(true);
  });

  it('bloqueia saldo negativo, com o mesmo calculo da tela', () => {
    expect(() =>
      planejarLancamento({ ...base, caixaId: 'carteira', valor: 150.01 }, { caixas, transacoes }, gerarId)
    ).toThrow(/Saldo insuficiente em Carteira/);
  });

  it('aceita zerar o caixa exatamente', () => {
    const plano = planejarLancamento({ ...base, caixaId: 'carteira', valor: 150 }, { caixas, transacoes }, gerarId);
    expect(plano.saldoDepois).toBe(0);
  });

  it.each([
    [{ valor: 0 }, /maior que zero/],
    [{ valor: Number.NaN }, /maior que zero/],
    [{ descricao: '  ' }, /descrição/],
    [{ data: '20/09/2026' }, /AAAA-MM-DD/],
    [{ hora: '7h' }, /HH:MM/],
    [{ caixaId: 'nao-existe' }, /Caixa não encontrado/],
  ])('rejeita pedido invalido %o', (mudanca, erro) => {
    expect(() => planejarLancamento({ ...base, ...mudanca }, { caixas, transacoes }, gerarId)).toThrow(erro);
  });

  it('recusa lancar em caixa arquivado', () => {
    const comArquivado = [...caixas, { ...caixas[1], id: 'velho', nome: 'Velho', arquivado: true, arquivadoDesdeMes: MES }];
    expect(() =>
      planejarLancamento({ ...base, caixaId: 'velho', tipo: 'entrada' }, { caixas: comArquivado, transacoes }, gerarId)
    ).toThrow(/Velho está arquivado/);
  });

  it('erros sao ErroDeLancamento, para quem chama distinguir de falha de banco', () => {
    expect(() => planejarLancamento({ ...base, valor: -1 }, { caixas, transacoes }, gerarId)).toThrow(
      ErroDeLancamento
    );
  });
});

describe('executarLancamento', () => {
  it('grava caixa, transacao e divida, nessa ordem', async () => {
    const ordem: string[] = [];
    const plano = planejarLancamento(base, { caixas, transacoes }, gerarId);
    await executarLancamento(plano, {
      saveCaixa: async () => void ordem.push('caixa'),
      saveTransacao: async () => void ordem.push('transacao'),
      saveDivida: async () => void ordem.push('divida'),
    });
    expect(ordem).toEqual(['caixa', 'transacao', 'divida']);
  });
});

describe('resolverPorNome', () => {
  const nomes = ['Conta Corrente', 'Carteira', 'Nubank', 'Nubank Reserva'];
  const r = (termo: string) => resolverPorNome(nomes, termo, (n) => n);

  it('ignora maiusculas, acentos e espacos', () => {
    expect(normalizar('  Combustível  ')).toBe('combustivel');
    expect(r('CARTEIRA')).toBe('Carteira');
  });

  it('nome identico vence mesmo havendo outro que comeca igual', () => {
    expect(r('nubank')).toBe('Nubank');
  });

  it('um unico que comeca com o termo', () => {
    expect(r('conta')).toBe('Conta Corrente');
  });

  it('um unico que contem o termo', () => {
    expect(r('reserva')).toBe('Nubank Reserva');
  });

  it('ambiguo devolve as opcoes em vez de chutar', () => {
    try {
      r('c');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(NomeAmbiguo);
      expect((e as NomeAmbiguo).opcoes).toEqual(['Conta Corrente', 'Carteira']);
    }
  });

  it('nao encontrado lista o que existe', () => {
    expect(() => r('itau')).toThrow(NomeNaoEncontrado);
    expect(() => r('itau')).toThrow(/Disponíveis: Conta Corrente, Carteira, Nubank, Nubank Reserva/);
  });
});
