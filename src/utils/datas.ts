/**
 * Conversões de data do projeto.
 *
 * As datas são guardadas como texto `YYYY-MM-DD` e o sistema opera no fuso de
 * Brasília. `new Date('2026-09-05')` é interpretado pelo JavaScript como
 * meia-noite **UTC**, o que em UTC-3 vira 04/09 — um dia a menos em toda leitura.
 *
 * Estas funções sempre tratam a data como local. Use-as em vez de construir
 * `Date` a partir de texto.
 */

/** 'YYYY-MM-DD' como meia-noite no fuso local. */
export const parseDataLocal = (iso: string): Date => new Date(`${iso.slice(0, 10)}T00:00:00`);

/** 'YYYY-MM-DD' para 'dd/mm/aaaa'. Devolve '' quando a entrada é inválida. */
export const formatarDataBR = (iso?: string | null): string => {
  if (!iso) return '';
  const data = parseDataLocal(iso);
  return isNaN(data.getTime()) ? '' : data.toLocaleDateString('pt-BR');
};

/** Competência ('YYYY-MM') de uma data 'YYYY-MM-DD', sem passar por Date. */
export const periodoDe = (iso: string): string => iso.slice(0, 7);

/** Índice absoluto de mês, para comparar e subtrair competências. */
export const ymToIndex = (ano: number, mes1a12: number): number => ano * 12 + (mes1a12 - 1);

/** 'YYYY-MM' em partes numéricas. */
export const parseYYYYMM = (s: string): { y: number; m: number } => {
  const [y, m] = s.split('-').map(Number);
  return { y, m };
};

/** Competência de uma data 'YYYY-MM-DD', em partes numéricas. */
export const parseYYYYMMDDtoYM = (s: string): { y: number; m: number } => {
  const [y, m] = s.split('-').map(Number);
  return { y, m };
};

/** Mês seguinte, virando o ano quando preciso. */
export const proximoYM = (y: number, m: number): { y: number; m: number } => ({
  y: m === 12 ? y + 1 : y,
  m: m === 12 ? 1 : m + 1,
});

/** 'YYYY-MM' a partir das partes. */
export const formatarYM = (y: number, m: number): string => `${y}-${String(m).padStart(2, '0')}`;
