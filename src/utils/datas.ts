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

/**
 * Fuso em que o sistema opera. Hoje equivale a America/Fortaleza: o Brasil não
 * tem mais horário de verão desde 2019, e os dois ficam em UTC-3 o ano todo.
 */
export const FUSO_HORARIO = 'America/Sao_Paulo';

const partesEmBrasilia = (agora: Date): Record<string, string> => {
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO_HORARIO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(agora);
  return Object.fromEntries(partes.map((p) => [p.type, p.value]));
};

/**
 * Data de hoje ('YYYY-MM-DD') no fuso de Brasília, seja qual for o fuso da
 * máquina.
 *
 * `new Date().toISOString().slice(0, 10)` devolve a data em UTC: das 21h à
 * meia-noite ela já é a de amanhã, e no último dia do mês joga o lançamento
 * para o mês seguinte. Em servidor (Vercel roda em UTC) isso vale o dia todo.
 */
export const hojeEmBrasilia = (agora: Date = new Date()): string => {
  const p = partesEmBrasilia(agora);
  return `${p.year}-${p.month}-${p.day}`;
};

/** Hora atual ('HH:MM') no fuso de Brasília. */
export const horaEmBrasilia = (agora: Date = new Date()): string => {
  const p = partesEmBrasilia(agora);
  return `${p.hour}:${p.minute}`;
};
