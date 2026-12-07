/**
 * Acha um item pelo nome dito em linguagem natural ("nubank", "combustivel"),
 * sem chutar: se mais de um item servir, devolve as opções.
 */

export class NomeAmbiguo extends Error {
  constructor(
    public readonly termo: string,
    public readonly opcoes: string[]
  ) {
    super(`"${termo}" pode ser: ${opcoes.join(', ')}. Diga qual.`);
  }
}

export class NomeNaoEncontrado extends Error {
  constructor(
    public readonly termo: string,
    public readonly disponiveis: string[]
  ) {
    super(
      disponiveis.length
        ? `Nada encontrado para "${termo}". Disponíveis: ${disponiveis.join(', ')}.`
        : `Nada encontrado para "${termo}", e não há nenhum cadastrado.`
    );
  }
}

/** Minúsculas, sem acento e sem espaços repetidos. */
export const normalizar = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Ordem de preferência: nome idêntico; nome que começa com o termo; nome que
 * contém o termo. Na primeira etapa com um único resultado, ele vence; com
 * vários, é ambiguidade.
 */
export const resolverPorNome = <T>(itens: T[], termo: string, nomeDe: (item: T) => string): T => {
  const alvo = normalizar(termo);
  const etapas: ((n: string) => boolean)[] = [
    (n) => n === alvo,
    (n) => n.startsWith(alvo),
    (n) => n.includes(alvo),
  ];

  for (const casa of etapas) {
    const achados = itens.filter((i) => casa(normalizar(nomeDe(i))));
    if (achados.length === 1) return achados[0];
    if (achados.length > 1) throw new NomeAmbiguo(termo, achados.map(nomeDe));
  }

  throw new NomeNaoEncontrado(termo, itens.map(nomeDe));
};
