/**
 * Classe de cor para um valor monetário, pelo sinal.
 *
 * Use em **saldos** — números que podem ser positivos ou negativos, como o total
 * em caixas ou o balanço do mês. Um saldo negativo pintado de verde se lê como
 * dinheiro em caixa quando na verdade é o contrário.
 *
 * Não use em entradas e saídas: ali o valor é sempre positivo e a cor indica a
 * natureza do lançamento (verde para o que entra, vermelho para o que sai), não
 * o sinal do número.
 */
export const corPorSinal = (valor: number): string =>
  valor >= 0 ? 'text-green-600' : 'text-red-600';
