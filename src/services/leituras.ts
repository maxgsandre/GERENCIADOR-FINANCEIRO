/**
 * Leituras pontuais do Firestore.
 *
 * O app lê tudo por listeners (`subscribeTo*` em firebaseService), que ficam
 * abertos enquanto a tela existe. Fora do navegador — o comando de scripts/fin,
 * e depois o servidor MCP — o que se quer é ler uma vez e terminar.
 *
 * As janelas de meses são as mesmas dos listeners, para quem lê por aqui ver
 * exatamente o mesmo conjunto de dados que a tela vê.
 */
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';

import { db } from '../lib/firebase';
import type {
  Caixa,
  CartaoCredito,
  Categoria,
  Cofrinho,
  CompraCartao,
  Configuracoes,
  Divida,
  GastoFixo,
  ReceitaPrevista,
  Transacao,
} from '../App';
import type { DadosFinanceiros } from '../utils/resumoDoMes';

/** Mesmas janelas de firebaseService. */
export const JANELA_MESES = {
  transacoes: 12,
  gastosFixos: 12,
  receitasPrevistas: 12,
  dividas: 36,
} as const;

const lerColecao = async <T>(...caminho: string[]): Promise<T[]> => {
  const [raiz, ...resto] = caminho;
  const snap = await getDocs(collection(db, raiz, ...resto));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
};

/** Competências de `antes` meses atrás até `depois` meses à frente de `base`. */
export const periodosAoRedor = (base: Date, antes: number, depois: number = antes): string[] => {
  const periodos: string[] = [];
  for (let i = -antes; i <= depois; i++) {
    const d = new Date(base.getFullYear(), base.getMonth() + i, 1);
    periodos.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return periodos;
};

const lerPorPeriodos = async <T>(
  uid: string,
  colecao: string,
  sub: string,
  periodos: string[]
): Promise<T[]> => {
  const lotes = await Promise.all(periodos.map((p) => lerColecao<T>('users', uid, colecao, p, sub)));
  return lotes.flat();
};

export const lerCaixas = (uid: string) => lerColecao<Caixa>('users', uid, 'caixas');
export const lerCategorias = (uid: string) => lerColecao<Categoria>('users', uid, 'categorias');
export const lerCofrinhos = (uid: string) => lerColecao<Cofrinho>('users', uid, 'cofrinhos');
export const lerConfiguracoes = async (uid: string): Promise<Configuracoes> => {
  const snap = await getDoc(doc(db, 'users', uid, 'configuracoes', 'geral'));
  return snap.exists() ? (snap.data() as Configuracoes) : {};
};
export const lerCartoes = (uid: string) => lerColecao<CartaoCredito>('users', uid, 'creditCards');
export const lerComprasCartao = (uid: string) =>
  lerColecao<CompraCartao>('users', uid, 'creditCardPurchases');

export const lerTransacoes = (uid: string, periodos: string[]) =>
  lerPorPeriodos<Transacao>(uid, 'transacoes', 'itens', periodos);
export const lerGastosFixos = (uid: string, periodos: string[]) =>
  lerPorPeriodos<GastoFixo>(uid, 'gastosFixos', 'itens', periodos);
export const lerDividas = (uid: string, periodos: string[]) =>
  lerPorPeriodos<Divida>(uid, 'dividas', 'itens', periodos);
export const lerReceitasPrevistas = (uid: string, periodos: string[]) =>
  lerPorPeriodos<ReceitaPrevista>(uid, 'receitasPrevistas', 'receitas', periodos);

/**
 * Tudo o que o Dashboard usa, carregado com as mesmas janelas do app.
 *
 * Transações repetidas entre períodos são reduzidas a uma por id, como faz o
 * listener do app.
 */
export const carregarDadosFinanceiros = async (
  uid: string,
  agora: Date = new Date()
): Promise<DadosFinanceiros> => {
  const [caixas, cofrinhos, cartoes, comprasCartao, transacoes, gastosFixos, dividas, receitasPrevistas, configuracoes] =
    await Promise.all([
      lerCaixas(uid),
      lerCofrinhos(uid),
      lerCartoes(uid),
      lerComprasCartao(uid),
      lerTransacoes(uid, periodosAoRedor(agora, JANELA_MESES.transacoes)),
      lerGastosFixos(uid, periodosAoRedor(agora, JANELA_MESES.gastosFixos)),
      lerDividas(uid, periodosAoRedor(agora, JANELA_MESES.dividas)),
      lerReceitasPrevistas(uid, periodosAoRedor(agora, JANELA_MESES.receitasPrevistas)),
      lerConfiguracoes(uid),
    ]);

  const transacoesUnicas = Array.from(new Map(transacoes.map((t) => [t.id, t])).values());

  return {
    caixas,
    cofrinhos,
    cartoes,
    comprasCartao,
    transacoes: transacoesUnicas,
    gastosFixos,
    dividas,
    receitasPrevistas,
    ...(configuracoes.cdiAnual != null ? { cdiAnual: configuracoes.cdiAnual } : {}),
  };
};
