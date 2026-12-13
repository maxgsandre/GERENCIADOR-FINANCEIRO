import React, { useState, useEffect } from 'react';
import { ThemeProvider } from 'next-themes';
import logoPng from './assets/logo.png';
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger } from './components/ui/sidebar';
import { Sheet, SheetContent, SheetTrigger } from './components/ui/sheet';
import { Button } from './components/ui/button';
import { useIsMobile } from './components/ui/use-mobile';
import { useTheme } from 'next-themes';
import { Home, Wallet, ArrowUpDown, CreditCard, TrendingDown, Menu } from 'lucide-react';
import Dashboard from './components/Dashboard';
import CaixasManager from './components/CaixasManager';
import TransacoesManager from './components/TransacoesManager';
import GastosFixosManager from './components/GastosFixosManager';
import DividasManager from './components/DividasManager';
import UserMenu from './components/UserMenu';
import AuthWrapper from './components/Auth/AuthWrapper';
import LoadingSpinner from './components/LoadingSpinner';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Toaster } from './components/ui/sonner';
import { ConfirmProvider } from './contexts/ConfirmContext';
import { CDI_ANUAL_PADRAO } from './utils/cofrinhoCalculations';
import { hojeEmBrasilia } from './utils/datas';
import * as firebaseService from './services/firebaseService';

// Types para os dados financeiros
export interface Caixa {
  id: string;
  nome: string;
  /**
   * Legado: saldo que as telas antigas atualizavam à mão. Não é mais lido nem
   * gravado; o saldo do caixa vem só de `initialByMonth` + transações
   * (`caixaSaldoNoMes`). Fica opcional porque documentos antigos ainda o têm.
   */
  saldo?: number;
  tipo: 'conta_corrente' | 'poupanca' | 'carteira' | 'investimento';
  // Valor inicial por mês (YYYY-MM -> valor inicial). Usado para calcular saldo final do mês.
  initialByMonth?: Record<string, number>;
  /** Arquivado: some das listas a partir de `arquivadoDesdeMes`; o histórico fica. */
  arquivado?: boolean;
  /** 'YYYY-MM' a partir do qual o caixa arquivado deixa de aparecer. */
  arquivadoDesdeMes?: string;
}

export interface Transacao {
  id: string;
  caixaId: string;
  tipo: 'entrada' | 'saida';
  valor: number;
  descricao: string;
  categoria?: string; // opcional para transferências/ajustes
  data: string;
  hora: string;
  ignorarDashboard?: boolean; // quando true, não entra nos totais de entradas/saídas do Dashboard
  periodo?: string; // YYYY-MM para armazenamento por mês
  transferenciaId?: string;
  caixaTransferenciaId?: string;
  transferenciaDirecao?: 'origem' | 'destino';
  /** Cartão cuja fatura esta transação paga, e a competência da fatura. */
  referenceCardId?: string;
  referencePeriod?: string;
  /** Receita prevista que esta transação recebeu (desde dez/2026). */
  receitaId?: string;
}

export interface GastoFixo {
  id: string;
  descricao: string;
  valor: number;
  categoria: string;
  diaVencimento: number;
  pago: boolean;
  valorPago?: number;
  // Novos campos para gastos fracionados (opcionais para compatibilidade)
  pagamentos?: Pagamento[];
  fracionado?: boolean;
  // Novo: período de competência (YYYY-MM)
  periodo?: string;
}

export interface Pagamento {
  id: string;
  valor: number;
  data: string;
  hora?: string;
  descricao?: string;
  /** Saída que pagou (desde dez/2026). Excluir um apaga o outro. */
  transacaoId?: string;
}

/** Aporte (valor positivo) ou retirada (negativo) de um cofrinho. */
export interface AporteCofrinho {
  data: string;
  hora?: string;
  valor: number;
  /** Transação no caixa, quando o movimento passou por um caixa. */
  transacaoId?: string;
  /** Documento em cofrinhos/{id}/movimentos. */
  movimentoId?: string;
}

export interface Divida {
  id: string;
  descricao: string;
  valorTotal: number;
  valorPago: number;
  parcelas: number;
  parcelasPagas: number;
  valorParcela: number;
  dataVencimento: string;
  tipo: 'parcelada' | 'total';
  categoria?: string;
  criadaViaTransacao?: boolean; // Flag para identificar dívidas criadas automaticamente via transação
  pago?: boolean; // Status de pagamento da dívida
  periodo?: string; // YYYY-MM para armazenamento por mês
  parcelaIndex?: number; // Para parceladas: índice da parcela (1, 2, 3...)
  parcelaTotal?: number; // Para parceladas: total de parcelas
  debtId?: string; // Chave de agrupamento para identificar todas as parcelas da mesma dívida (NOVO)
  quitadaEm?: string; // YYYY-MM se a dívida foi quitada antecipadamente
  inativa?: boolean; // Flag para soft delete de parcelas futuras após quitação
  /**
   * Instrução de gravação, não um dado da dívida: pede ao serviço para
   * atualizar apenas o documento desta competência, sem propagar para as
   * outras parcelas.
   */
  atualizarSomenteEsteMes?: boolean;
}

export interface Cofrinho {
  id: string;
  nome: string;
  saldo: number; // saldo armazenado; para CDI podemos exibir saldo líquido calculado dinamicamente
  tipo?: 'cdi' | 'manual';
  dataAplicacao?: string; // YYYY-MM-DD
  valorAplicado?: number; // aporte inicial
  aportes?: AporteCofrinho[]; // aportes adicionais
  /** Saída do caixa que fez a aplicação inicial, quando houve. */
  transacaoAplicacaoId?: string;
  percentualCDI?: number; // somente quando tipo = 'cdi'
  rendimentoMensal?: number; // legado; manter para compatibilidade visual
  dataCriacao: string;
  cor: string;
}

export interface Categoria {
  id: string;
  nome: string;
}

export interface ReceitaPrevista {
  id: string;
  descricao: string;
  valor: number;
  recebido: boolean;
  dataVencimento: string;
  caixaId?: string; // ID do caixa onde foi recebida
  periodo: string; // YYYY-MM - mês/ano ao qual esta receita pertence
  diaVencimento: number; // Dia do mês (1-31) para facilitar replicação
}

// Cartão de crédito
export interface CartaoCredito {
  id: string;
  nome: string;
  observacao?: string;
  limite?: number;
  diaVencimento?: number;
  /** Se true, não entra em “nova compra” e some da lista no mês atual quando não há fatura/parcela neste mês. */
  arquivado?: boolean;
  /** YYYY-MM: a partir deste mês (inclusive) aplica a regra de ocultar quando não há movimento. Meses anteriores continuam mostrando o cartão. */
  arquivadoDesdeMes?: string;
}

export interface CompraCartao {
  id: string;
  cardId: string;
  descricao: string;
  valorTotal: number;
  parcelas: number; // 1 para à vista
  valorParcela: number;
  startMonth: string; // YYYY-MM primeira competência
  dataCompra: string; // YYYY-MM-DD
  parcelasPagas: number;
  valorPago?: number; // Valor total pago (distribuído proporcionalmente ao pagar fatura)
  startDay?: number;
}

/** Configurações do usuário, em users/{uid}/configuracoes/geral. */
export interface Configuracoes {
  /** CDI anual (% a.a.) usado no rendimento dos cofrinhos CDI. */
  cdiAnual?: number;
  /** Quando o CDI foi informado (YYYY-MM-DD). */
  cdiAtualizadoEm?: string;
}

// Context para dados globais
export interface FinanceiroContextType {
  caixas: Caixa[];
  setCaixas: React.Dispatch<React.SetStateAction<Caixa[]>>;
  transacoes: Transacao[];
  setTransacoes: React.Dispatch<React.SetStateAction<Transacao[]>>;
  gastosFixos: GastoFixo[];
  setGastosFixos: React.Dispatch<React.SetStateAction<GastoFixo[]>>;
  dividas: Divida[];
  setDividas: React.Dispatch<React.SetStateAction<Divida[]>>;
  cartoes: CartaoCredito[];
  setCartoes: React.Dispatch<React.SetStateAction<CartaoCredito[]>>;
  comprasCartao: CompraCartao[];
  setComprasCartao: React.Dispatch<React.SetStateAction<CompraCartao[]>>;
  cofrinhos: Cofrinho[];
  setCofrinhos: React.Dispatch<React.SetStateAction<Cofrinho[]>>;
  categorias: Categoria[];
  setCategorias: React.Dispatch<React.SetStateAction<Categoria[]>>;
  receitasPrevistas: ReceitaPrevista[];
  setReceitasPrevistas: React.Dispatch<React.SetStateAction<ReceitaPrevista[]>>;
  /** CDI anual em uso: o informado pelo usuário ou CDI_ANUAL_PADRAO. */
  cdiAnual: number;
  /** Data em que o usuário informou o CDI; ausente = ainda no valor padrão. */
  cdiAtualizadoEm?: string;
  saveCdiAnual: (valor: number) => Promise<void>;
  /** Mês exibido, compartilhado por todas as telas (YYYY-MM). */
  selectedMonth: string;
  setSelectedMonth: React.Dispatch<React.SetStateAction<string>>;
  selectedCaixaId: string | null;
  setSelectedCaixaId: React.Dispatch<React.SetStateAction<string | null>>;
  goToTab: (key: string) => void;
  currentUser: any; // User do Firebase
  // Funções para salvar no Firebase
  saveCaixa: (caixa: Caixa) => Promise<void>;
  deleteCaixa: (caixaId: string) => Promise<void>;
  saveTransacao: (transacao: Transacao) => Promise<void>;
  deleteTransacao: (transacaoId: string) => Promise<void>;
  saveGastoFixo: (gastoFixo: GastoFixo) => Promise<void>;
  deleteGastoFixo: (gastoFixoId: string, periodo?: string) => Promise<void>;
  saveDivida: (divida: Divida) => Promise<void>;
  deleteDivida: (dividaId: string, periodo?: string) => Promise<void>;
  saveCofrinho: (cofrinho: Cofrinho) => Promise<void>;
  deleteCofrinho: (cofrinhoId: string) => Promise<void>;
  saveCategoria: (categoria: Categoria) => Promise<void>;
  deleteCategoria: (categoriaId: string) => Promise<void>;
  saveReceitaPrevista: (receita: ReceitaPrevista) => Promise<void>;
  deleteReceitaPrevista: (receitaId: string, periodo?: string) => Promise<void>;
  saveCartao: (card: CartaoCredito) => Promise<void>;
  deleteCartao: (cardId: string) => Promise<void>;
  saveCompraCartao: (purchase: CompraCartao) => Promise<void>;
  deleteCompraCartao: (
    purchaseId: string,
    opts?: { cardId?: string; startMonth?: string; parcelas?: number }
  ) => Promise<void>;
}

export const FinanceiroContext = React.createContext<FinanceiroContextType | null>(null);

/**
 * Acesso ao contexto financeiro.
 *
 * Lança quando usado fora do provider, em vez de devolver null. Isso permite
 * que os componentes chamem os próprios hooks sem um `if (!context) return null`
 * antes — um retorno condicional ali muda a ordem dos hooks entre renderizações,
 * que é justamente o que as regras de hooks do React proíbem.
 */
export const useFinanceiro = (): FinanceiroContextType => {
  const context = React.useContext(FinanceiroContext);
  if (!context) {
    throw new Error('useFinanceiro precisa estar dentro de FinanceiroContext.Provider');
  }
  return context;
};

const menuItems = [
  { icon: Home, label: 'Dashboard', key: 'dashboard' },
  { icon: Wallet, label: 'Caixas', key: 'caixas' },
  { icon: ArrowUpDown, label: 'Transações', key: 'transacoes' },
  { icon: CreditCard, label: 'Gastos Fixos', key: 'gastos' },
  { icon: TrendingDown, label: 'Dívidas', key: 'dividas' },
];

function AppContent() {
  const [activeTab, setActiveTab] = useState(() => {
    try {
      return sessionStorage.getItem('active_tab') || 'dashboard';
    } catch {
      return 'dashboard';
    }
  });
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const isMobile = useIsMobile();
  const { currentUser, loading } = useAuth();
  
  // Estados para dados financeiros - sempre declarar todos os hooks
  const [caixas, setCaixas] = useState<Caixa[]>([]);
  const [transacoes, setTransacoes] = useState<Transacao[]>([]);
  const [gastosFixos, setGastosFixos] = useState<GastoFixo[]>([]);
  const [dividas, setDividas] = useState<Divida[]>([]);
  const [cartoes, setCartoes] = useState<CartaoCredito[]>([]);
  const [comprasCartao, setComprasCartao] = useState<CompraCartao[]>([]);
  const [cofrinhos, setCofrinhos] = useState<Cofrinho[]>([]);
  const [configuracoes, setConfiguracoes] = useState<Configuracoes>({});
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [receitasPrevistas, setReceitasPrevistas] = useState<ReceitaPrevista[]>([]);
  // Mês exibido por Dashboard, Caixas, Dívidas e Gastos Fixos. Fica aqui para
  // que trocar o mês em uma tela valha para todas, em vez de cada uma voltar
  // ao mês corrente ao ser aberta.
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [selectedCaixaId, setSelectedCaixaId] = useState<string | null>(null);

  // Configurar listeners do Firebase ou localStorage quando o usuário logar
  useEffect(() => {
    if (!currentUser) return;

    // Configurar listeners do Firebase
    firebaseService.createUserDocument(currentUser);

    const unsubscribeCaixas = firebaseService.subscribeToCaixas(currentUser.uid, setCaixas);
    const unsubscribeTransacoes = firebaseService.subscribeToTransacoes(currentUser.uid, setTransacoes);
    const unsubscribeGastosFixos = firebaseService.subscribeToGastosFixos(currentUser.uid, setGastosFixos);
    const unsubscribeDividas = firebaseService.subscribeToDividas(currentUser.uid, setDividas);
    const unsubscribeCofrinhos = firebaseService.subscribeToCofrinhos(currentUser.uid, setCofrinhos);
    const unsubscribeConfiguracoes = firebaseService.subscribeToConfiguracoes(currentUser.uid, setConfiguracoes);
    const unsubscribeCategorias = firebaseService.subscribeToCategorias(currentUser.uid, setCategorias);
    const unsubscribeReceitasPrevistas = firebaseService.subscribeToReceitasPrevistas(currentUser.uid, setReceitasPrevistas);
    const unsubscribeCards = (firebaseService as any).subscribeToCreditCards ? (firebaseService as any).subscribeToCreditCards(currentUser.uid, setCartoes) : () => {};
    const unsubscribePurchases = (firebaseService as any).subscribeToCreditCardPurchases ? (firebaseService as any).subscribeToCreditCardPurchases(currentUser.uid, setComprasCartao) : () => {};

    // Cleanup function
    return () => {
      unsubscribeCaixas();
      unsubscribeTransacoes();
      unsubscribeGastosFixos();
      unsubscribeDividas();
      unsubscribeCofrinhos();
      unsubscribeConfiguracoes();
      unsubscribeCategorias();
      unsubscribeReceitasPrevistas();
      unsubscribeCards();
      unsubscribePurchases();
    };
  }, [currentUser]);

  // Migração pontual: mover receitas de 2025-09 para 2025-10 (executa uma vez por navegador)
  useEffect(() => {
    const flag = 'migrated-2025-09-to-2025-10';
    if (!currentUser) return;
    if (localStorage.getItem(flag)) return;
    (async () => {
      try {
        await (firebaseService as any).moveReceitasBetweenPeriods?.(currentUser.uid, '2025-09', '2025-10');
        localStorage.setItem(flag, '1');
      } catch (_e) {
        // silencioso
      }
    })();
  }, [currentUser]);

  // Migração única: mover gastosFixos flat para o mês atual
  useEffect(() => {
    if (!currentUser) return;
    const flag = 'migrated-gastos-flat-to-period';
    if (localStorage.getItem(flag)) return;
    (async () => {
      try {
        const today = new Date();
        const ym = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
        await (firebaseService as any).migrateAllGastosFlatToPeriod?.(currentUser.uid, ym);
        localStorage.setItem(flag, '1');
      } catch {}
    })();
  }, [currentUser]);

  // Funções para integração com Firebase ou localStorage
  const saveCaixa = async (caixa: Caixa) => {
    if (currentUser) {
      await firebaseService.saveCaixa(currentUser.uid, caixa);
    }
  };

  const deleteCaixa = async (caixaId: string) => {
    if (currentUser) {
      await firebaseService.deleteCaixa(currentUser.uid, caixaId);
    }
  };

  const saveTransacao = async (transacao: Transacao) => {
    if (currentUser) {
      await firebaseService.saveTransacao(currentUser.uid, transacao);
      // Um único documento por id; evita duplicar no estado se o id aparecer em mais de um período no merge
      const d = new Date(transacao.data + 'T00:00:00');
      const periodo =
        isNaN(d.getTime())
          ? `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const merged = { ...transacao, periodo: (transacao as any).periodo || periodo } as Transacao;
      setTransacoes((prev) => [...prev.filter((t) => t.id !== transacao.id), merged]);
    }
  };

  const deleteTransacao = async (transacaoId: string) => {
    if (currentUser) {
      await firebaseService.deleteTransacao(currentUser.uid, transacaoId);
      // Atualizar estado local imediatamente
      setTransacoes(prev => prev.filter(t => t.id !== transacaoId));
    }
  };

  const saveGastoFixo = async (gastoFixo: GastoFixo) => {
    if (currentUser) {
      await firebaseService.saveGastoFixo(currentUser.uid, gastoFixo);
    }
  };

  const deleteGastoFixo = async (gastoFixoId: string, periodo?: string) => {
    if (currentUser) {
      await firebaseService.deleteGastoFixo(currentUser.uid, gastoFixoId, periodo);
      // Mesmo id pode existir em vários meses; remover só o par id+período quando periodo for informado
      setGastosFixos((prev) =>
        prev.filter((g) => {
          if (g.id !== gastoFixoId) return true;
          if (periodo) return ((g as any).periodo || '') !== periodo;
          return false;
        })
      );
    }
  };

  const saveDivida = async (divida: Divida) => {
    if (currentUser) {
      await firebaseService.saveDivida(currentUser.uid, divida);
      // Para dívidas parceladas, não atualizar estado local - o listener subscribeToDividas já faz isso
      // com as parcelas corretas (cada uma com seu próprio ID). Atualizar manualmente causaria duplicação.
      if (divida.tipo !== 'parcelada' || divida.parcelas === 1) {
        // Apenas para dívidas não parceladas ou parceladas com 1 parcela
        setDividas(prev => {
          const exists = prev.some(d => d.id === divida.id);
          if (exists) {
            return prev.map(d => d.id === divida.id ? divida : d);
          }
          return [...prev, divida];
        });
      }
      // Para dívidas parceladas com múltiplas parcelas, deixar o listener atualizar
    }
  };

  const deleteDivida = async (dividaId: string, periodo?: string) => {
    if (currentUser) {
      await firebaseService.deleteDivida(currentUser.uid, dividaId, periodo);
      // Atualizar estado local imediatamente (remover dívida principal e todas as parcelas)
      setDividas(prev => prev.filter(d => {
        // Se passar periodo, remove apenas daquele período, senão remove todas as parcelas
        if (periodo) {
          return d.id !== dividaId || d.periodo !== periodo;
        }
        // Remover dívida principal e todas as parcelas (prefixo dividaId-)
        return d.id !== dividaId && !d.id?.startsWith(`${dividaId}-`);
      }));
    }
  };

  const saveCdiAnual = async (valor: number) => {
    if (!currentUser) return;
    await firebaseService.saveConfiguracoes(currentUser.uid, { cdiAnual: valor, cdiAtualizadoEm: hojeEmBrasilia() });
  };

  const saveCofrinho = async (cofrinho: Cofrinho) => {
    if (currentUser) {
      await firebaseService.saveCofrinho(currentUser.uid, cofrinho);
    }
  };

  const deleteCofrinho = async (cofrinhoId: string) => {
    if (currentUser) {
      await firebaseService.deleteCofrinho(currentUser.uid, cofrinhoId);
    }
  };

  const saveCategoria = async (categoria: Categoria) => {
    if (currentUser) {
      await firebaseService.saveCategoria(currentUser.uid, categoria);
    }
  };

  const deleteCategoria = async (categoriaId: string) => {
    if (currentUser) {
      await firebaseService.deleteCategoria(currentUser.uid, categoriaId);
    }
  };

  const saveReceitaPrevista = async (receita: ReceitaPrevista) => {
    if (currentUser) {
      await firebaseService.saveReceitaPrevista(currentUser.uid, receita);
    }
  };

  const deleteReceitaPrevista = async (receitaId: string, periodo?: string) => {
    if (currentUser) {
      // Buscar período da receita se não foi fornecido
      if (!periodo) {
        const receita = receitasPrevistas.find(r => r.id === receitaId);
        periodo = receita?.periodo;
        if (!periodo && receita?.dataVencimento) {
          const dataVenc = new Date(receita.dataVencimento + 'T00:00:00');
          periodo = `${dataVenc.getFullYear()}-${String(dataVenc.getMonth() + 1).padStart(2, '0')}`;
        }
      }
      
      if (!periodo) {
        throw new Error('Período não encontrado para deletar receita');
      }
      
      await firebaseService.deleteReceitaPrevista(currentUser.uid, receitaId, periodo);
    }
  };

  const saveCartao = async (card: CartaoCredito) => {
    if (currentUser) {
      await (firebaseService as any).saveCreditCard(currentUser.uid, card);
    }
  };

  const deleteCartao = async (cardId: string) => {
    if (currentUser) {
      await (firebaseService as any).deleteCreditCard(currentUser.uid, cardId);
    }
  };

  const saveCompraCartao = async (purchase: CompraCartao) => {
    if (currentUser) {
      await (firebaseService as any).saveCreditCardPurchase(currentUser.uid, purchase);
      // Atualizar estado local imediatamente
      setComprasCartao(prev => {
        const exists = prev.some(p => p.id === purchase.id);
        if (exists) {
          return prev.map(p => p.id === purchase.id ? purchase : p);
        }
        return [...prev, purchase];
      });
    }
  };

  const deleteCompraCartao = async (
    purchaseId: string,
    opts?: { cardId?: string; startMonth?: string; parcelas?: number }
  ) => {
    if (currentUser) {
      await (firebaseService as any).deleteCreditCardPurchase(currentUser.uid, purchaseId, opts);
      // Atualizar estado local imediatamente para melhor UX
      setComprasCartao(prev => prev.filter(p => p.id !== purchaseId));
    }
  };

  const contextValue: FinanceiroContextType = {
    caixas,
    setCaixas,
    transacoes,
    setTransacoes,
    gastosFixos,
    setGastosFixos,
    dividas,
    setDividas,
    cartoes,
    setCartoes,
    comprasCartao,
    setComprasCartao,
    cofrinhos,
    setCofrinhos,
    categorias,
    setCategorias,
    receitasPrevistas,
    setReceitasPrevistas,
    cdiAnual: configuracoes.cdiAnual ?? CDI_ANUAL_PADRAO,
    cdiAtualizadoEm: configuracoes.cdiAnual != null ? configuracoes.cdiAtualizadoEm : undefined,
    saveCdiAnual,
    selectedMonth,
    setSelectedMonth,
    selectedCaixaId,
    setSelectedCaixaId,
    goToTab: (key: string) => {
      setActiveTab(key);
      try {
        sessionStorage.setItem('active_tab', key);
      } catch {}
      setIsSheetOpen(false);
    },
    currentUser,
    saveCaixa,
    deleteCaixa,
    saveTransacao,
    deleteTransacao,
    saveGastoFixo,
    deleteGastoFixo,
    saveDivida,
    deleteDivida,
    saveCofrinho,
    deleteCofrinho,
    saveCategoria,
    deleteCategoria,
    saveReceitaPrevista,
    deleteReceitaPrevista,
    // As versões nomeadas acima também atualizam comprasCartao na hora, em vez
    // de esperar o listener do Firestore voltar. As cópias embutidas que viviam
    // aqui faziam só a gravação, e a lista demorava a refletir a mudança.
    saveCartao,
    deleteCartao,
    saveCompraCartao,
    deleteCompraCartao,
  };

  // Mostrar loading enquanto carrega
  if (loading) {
    return <LoadingSpinner message="Carregando aplicação..." />;
  }

  // Verificar se está vindo de um link de finalização de cadastro
  const urlParams = new URLSearchParams(window.location.search);
  const mode = urlParams.get('mode');
  const hasFirebaseLinkParams = urlParams.has('oobCode') || urlParams.has('apiKey') || urlParams.has('continueUrl');
  
  // Se está vindo de um link de finalização (mesmo que já esteja autenticado), mostrar tela de finalização
  if (mode === 'finalizeSignUp' || (hasFirebaseLinkParams && mode === 'finalizeSignUp')) {
    return <AuthWrapper />;
  }

  // Se não estiver logado, mostrar tela de autenticação
  if (!currentUser) {
    return <AuthWrapper />;
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <Dashboard />;
      case 'caixas':
        return <CaixasManager />;
      case 'transacoes':
        return <TransacoesManager />;
      case 'gastos':
        return <GastosFixosManager />;
      case 'dividas':
        return <DividasManager />;
      default:
        return <Dashboard />;
    }
  };

  const handleTabChange = (key: string) => {
    setActiveTab(key);
    try {
      sessionStorage.setItem('active_tab', key);
    } catch {}
    setIsSheetOpen(false);
  };

  // Layout Mobile
  if (isMobile) {
    return (
      <FinanceiroContext.Provider value={contextValue}>
        <div className="flex flex-col h-screen w-full bg-background">
          {/* Header móvel */}
          <header className="border-b bg-background px-4 py-3 flex items-center justify-between">
            <div className="flex items-center">
              {/* Removido símbolo antigo no header mobile */}
              <h1 className="text-lg font-semibold">
                {menuItems.find(item => item.key === activeTab)?.label || 'Dashboard'}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-80">
                <div className="py-4">
                  <div className="flex items-center px-4 mb-1">
                    {/* Remove ícone antigo e nome, exibe apenas a logo PNG */}
                    <img src={logoPng} alt="Logo" className="h-6" />
                  </div>
                  <nav className="space-y-2">
                    {menuItems.map((item) => (
                      <button
                        key={item.key}
                        onClick={() => {
                          if (item.key === 'transacoes') {
                            setSelectedCaixaId(null);
                          }
                          handleTabChange(item.key);
                        }}
                        className={`w-full flex items-center px-4 py-3 rounded-lg transition-colors ${
                          activeTab === item.key
                            ? 'bg-primary text-primary-foreground'
                            : 'hover:bg-accent text-foreground'
                        }`}
                      >
                        <item.icon className="h-5 w-5 mr-3" />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </nav>
                </div>
                </SheetContent>
              </Sheet>
              <UserMenu />
            </div>
          </header>
          
          
          {/* Conteúdo principal */}
          <main className="flex-1 overflow-auto p-4">
            {renderContent()}
          </main>
          
          {/* Navegação inferior */}
          <nav className="border-t bg-background px-2 py-2">
            <div className="flex justify-around">
              {menuItems.slice(0, 5).map((item) => (
                <button
                  key={item.key}
                  onClick={() => {
                    if (item.key === 'transacoes') {
                      setSelectedCaixaId(null);
                    }
                    handleTabChange(item.key);
                  }}
                  className={`flex flex-col items-center px-3 py-2 rounded-lg transition-colors ${
                    activeTab === item.key
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <item.icon className="h-5 w-5 mb-1" />
                  <span className="text-xs">{item.label}</span>
                </button>
              ))}
            </div>
          </nav>
        </div>
      </FinanceiroContext.Provider>
    );
  }

  // Layout Desktop
  return (
    <FinanceiroContext.Provider value={contextValue}>
      <SidebarProvider>
        <div className="flex h-screen w-full">
          <Sidebar>
            <SidebarContent>
              <SidebarGroup>
                <div className="px-4 py-0">
                  <img src={logoPng} alt="Logo" className="h-6" />
                </div>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {menuItems.map((item) => (
                      <SidebarMenuItem key={item.key}>
                        <SidebarMenuButton
                          onClick={() => {
                            if (item.key === 'transacoes') {
                              setSelectedCaixaId(null);
                            }
                            setActiveTab(item.key);
                          }}
                          isActive={activeTab === item.key}
                        >
                          <item.icon className="h-4 w-4" />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          
          <main className="flex-1 flex flex-col">
            <header className="border-b bg-background px-6 py-3 flex items-center justify-between">
              <div className="flex items-center">
                <SidebarTrigger />
                <h1 className="ml-4 font-medium">
                  {menuItems.find(item => item.key === activeTab)?.label || 'Dashboard'}
                </h1>
              </div>
              <UserMenu />
            </header>
            
            <div className="flex-1 overflow-auto p-6">
              {renderContent()}
            </div>
          </main>
        </div>
      </SidebarProvider>
    </FinanceiroContext.Provider>
  );
}

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={true} storageKey="theme">
      <AuthProvider>
        <ConfirmProvider>
          <AppContent />
          <Toaster />
        </ConfirmProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
