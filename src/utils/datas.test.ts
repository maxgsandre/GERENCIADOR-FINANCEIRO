import { describe, expect, it } from 'vitest';

import {
  formatarDataBR,
  formatarYM,
  hojeEmBrasilia,
  horaEmBrasilia,
  parseDataLocal,
  parseYYYYMM,
  parseYYYYMMDDtoYM,
  periodoDe,
  proximoYM,
  ymToIndex,
} from './datas';

/** A suíte roda com TZ=America/Sao_Paulo (ver vitest.config.ts). */

describe('parseDataLocal', () => {
  it('mantem o dia escrito', () => {
    const d = parseDataLocal('2026-09-05');

    expect(d.getDate()).toBe(5);
    expect(d.getMonth() + 1).toBe(9);
    expect(d.getFullYear()).toBe(2026);
  });

  it('nao volta um dia no primeiro dia do mes', () => {
    // new Date('2026-09-01') daria 31/08 em UTC-3. Era a causa do bug.
    expect(parseDataLocal('2026-09-01').getDate()).toBe(1);
    expect(parseDataLocal('2026-09-01').getMonth() + 1).toBe(9);
  });

  it('nao volta um dia no primeiro dia do ano', () => {
    const d = parseDataLocal('2027-01-01');

    expect(d.getFullYear()).toBe(2027);
    expect(d.getMonth() + 1).toBe(1);
    expect(d.getDate()).toBe(1);
  });

  it('aceita uma data com hora junto, ignorando a hora', () => {
    expect(parseDataLocal('2026-09-05T18:30:00').getDate()).toBe(5);
  });
});

describe('formatarDataBR', () => {
  it('formata no padrao brasileiro', () => {
    expect(formatarDataBR('2026-09-05')).toBe('05/09/2026');
  });

  it('acerta o primeiro dia do mes', () => {
    // Regressão: a tela de receitas mostrava 31/08/2026 aqui.
    expect(formatarDataBR('2026-09-01')).toBe('01/09/2026');
  });

  it('acerta a virada do ano', () => {
    expect(formatarDataBR('2027-01-01')).toBe('01/01/2027');
    expect(formatarDataBR('2026-12-31')).toBe('31/12/2026');
  });

  it('acerta 29 de fevereiro em ano bissexto', () => {
    expect(formatarDataBR('2028-02-29')).toBe('29/02/2028');
  });

  it('devolve vazio para entrada ausente ou invalida', () => {
    expect(formatarDataBR(undefined)).toBe('');
    expect(formatarDataBR(null)).toBe('');
    expect(formatarDataBR('')).toBe('');
    expect(formatarDataBR('nao e data')).toBe('');
  });
});

describe('periodoDe', () => {
  it('extrai a competencia sem passar por Date', () => {
    expect(periodoDe('2026-09-05')).toBe('2026-09');
  });

  it('mantem o mes de uma data no dia 1', () => {
    // Regressão: a série de parcelas de uma compra feita no dia 1 começava um
    // mês antes, porque o mês vinha de new Date(dataCompra).getMonth().
    expect(periodoDe('2026-09-01')).toBe('2026-09');
  });

  it('mantem o mes de uma data no ultimo dia', () => {
    expect(periodoDe('2026-09-30')).toBe('2026-09');
  });
});

describe('aritmetica de competencia', () => {
  it('parseYYYYMM e parseYYYYMMDDtoYM leem as partes', () => {
    expect(parseYYYYMM('2026-09')).toEqual({ y: 2026, m: 9 });
    expect(parseYYYYMMDDtoYM('2026-09-05')).toEqual({ y: 2026, m: 9 });
  });

  it('ymToIndex ordena meses atravessando o ano', () => {
    expect(ymToIndex(2027, 1) - ymToIndex(2026, 12)).toBe(1);
  });

  it('proximoYM vira o ano em dezembro', () => {
    expect(proximoYM(2026, 11)).toEqual({ y: 2026, m: 12 });
    expect(proximoYM(2026, 12)).toEqual({ y: 2027, m: 1 });
  });

  it('formatarYM monta a competencia com dois digitos', () => {
    expect(formatarYM(2026, 9)).toBe('2026-09');
    expect(formatarYM(2026, 12)).toBe('2026-12');
  });
});

describe('hojeEmBrasilia', () => {
  it('a noite continua sendo hoje, e nao amanha como em UTC', () => {
    // 30/11 22:30 em Brasilia = 01/12 01:30 UTC.
    const noite = new Date('2026-12-01T01:30:00Z');
    expect(noite.toISOString().slice(0, 10)).toBe('2026-12-01');
    expect(hojeEmBrasilia(noite)).toBe('2026-11-30');
  });

  it('no ultimo dia do mes nao vira o mes seguinte', () => {
    const ultimaHora = new Date('2027-01-01T02:59:00Z'); // 31/12 23:59
    expect(hojeEmBrasilia(ultimaHora)).toBe('2026-12-31');
  });

  it('a meia-noite de Brasilia ja e o dia seguinte', () => {
    expect(hojeEmBrasilia(new Date('2026-12-01T03:00:00Z'))).toBe('2026-12-01');
  });

  it('nao depende do fuso da maquina', () => {
    // O resultado sai do Intl com fuso explicito, nao do TZ do processo.
    const instante = new Date('2026-06-15T12:00:00Z');
    expect(hojeEmBrasilia(instante)).toBe('2026-06-15');
  });
});

describe('horaEmBrasilia', () => {
  it('formata HH:MM em 24h no fuso de Brasilia', () => {
    expect(horaEmBrasilia(new Date('2026-12-01T01:30:00Z'))).toBe('22:30');
    expect(horaEmBrasilia(new Date('2026-12-01T03:05:00Z'))).toBe('00:05');
  });
});
