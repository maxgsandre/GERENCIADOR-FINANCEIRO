import { useConfirm } from '../contexts/ConfirmContext';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Badge } from './ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Progress } from './ui/progress';
import { Trash2, Plus, Edit, Calendar, CheckCircle, Circle, CreditCard, DollarSign, Wallet, Loader2, Archive } from 'lucide-react';
import { FinanceiroContext, Divida, GastoFixo, CartaoCredito, CompraCartao } from '../App';
import { calculateMonthlyTotals } from '../utils/monthlyCalculations';
import { formatarDataBR } from '../utils/datas';
import { subscribeToCreditCardInvoiceItems, markCreditCardInvoiceItemsPaid, markCreditCardInvoiceItemsRefunded, CreditCardInvoiceItem } from '../services/firebaseService';
import { toast } from 'sonner';

type DividaView = Divida & { dataVencimentoExibida?: string };

function getQuitYM(d: Divida): { y: number; m: number } | null {
  return null;
}

export default function DividasManager() {
  const confirm = useConfirm();
  const context = useContext(FinanceiroContext);
  if (!context) return null;

  const { dividas, setDividas, saveDivida, deleteDivida, caixas, saveCaixa, transacoes, saveTransacao, deleteTransacao, cartoes = [], setCartoes, comprasCartao = [], setComprasCartao, saveCartao, saveCompraCartao, categorias = [], currentUser } = context as any;

  // Fonte mensal para cartões (igual dívidas): itens da fatura do mês selecionado
  const [invoiceItemsByCard, setInvoiceItemsByCard] = useState<Record<string, CreditCardInvoiceItem[]>>({});
  
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const scrollBeforeDialogRef = useRef<number>(0);
  const isSavingRef = useRef<boolean>(false);
  const transacoesEmCriacaoRef = useRef<Set<string>>(new Set());
  const [editingDivida, setEditingDivida] = useState<Divida | null>(null);
  const [isPagamentoOpen, setIsPagamentoOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  // Detectar se é mobile
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    
    checkMobile();
    window.addEventListener('resize', checkMobile);
    
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const [dividaSelecionada, setDividaSelecionada] = useState<Divida | null>(null);
  const [compraSelecionada, setCompraSelecionada] = useState<CompraCartao | null>(null);
  const [caixaPagamento, setCaixaPagamento] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [valorPagamentoInput, setValorPagamentoInput] = useState('');
  const [isQuitandoDivida, setIsQuitandoDivida] = useState(false);
  const [modoPagamento, setModoPagamento] = useState<'pay' | 'refund'>('pay');
  const [dataPagamento, setDataPagamento] = useState('');
  const [horaPagamento, setHoraPagamento] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`; // YYYY-MM
  });

  // Assinar itens de fatura (por cartão) do mês selecionado
  useEffect(() => {
    if (!currentUser?.uid) return;
    const unsubs: Array<() => void> = [];
    const cardIds = (cartoes as CartaoCredito[]).map((c) => c.id);
    cardIds.forEach((cardId) => {
      const unsub = subscribeToCreditCardInvoiceItems(currentUser.uid, cardId, selectedMonth, (items) => {
        setInvoiceItemsByCard((prev) => ({ ...prev, [cardId]: items }));
      });
      unsubs.push(unsub);
    });
    // limpar cartões removidos
    setInvoiceItemsByCard((prev) => {
      const next: Record<string, CreditCardInvoiceItem[]> = {};
      for (const id of cardIds) next[id] = prev[id] || [];
      return next;
    });
    return () => { unsubs.forEach((u) => { try { u(); } catch {} }); };
  }, [currentUser?.uid, selectedMonth, cartoes]);
  const [formData, setFormData] = useState({
    descricao: '',
    valorTotal: '',
    parcelas: '',
    valorParcela: '',
    dataVencimento: '',
    tipo: 'parcelada' as 'parcelada' | 'total',
    categoria: 'Esporádicos',
    emAndamento: false,
    parcelaAtual: '',
    dataUltimoPagamento: ''
  });
  // Cartões - dialogs e formulários
  const [isCardDialogOpen, setIsCardDialogOpen] = useState(false);
  const [isPurchaseDialogOpen, setIsPurchaseDialogOpen] = useState(false);
  const [isEditCardDialogOpen, setIsEditCardDialogOpen] = useState(false);
  // Edição/criação de compra será unificada em um único modal
  const [cardName, setCardName] = useState('');
  const [cardLimit, setCardLimit] = useState('');
  const [cardDueDay, setCardDueDay] = useState('15');
  const [editingCard, setEditingCard] = useState<CartaoCredito | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<CompraCartao | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [reativarCard, setReativarCard] = useState(false);
  const [purchaseDesc, setPurchaseDesc] = useState('');
  const [purchaseValorTotal, setPurchaseValorTotal] = useState('');
  const [purchaseParcelas, setPurchaseParcelas] = useState('1');
  const [purchaseValorParcela, setPurchaseValorParcela] = useState('');
  const [purchaseStartDate, setPurchaseStartDate] = useState(() => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'));
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'));
  const [purchaseDataUltimoPagamento, setPurchaseDataUltimoPagamento] = useState('');
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);

  // Auto-heal: Inativar parcelas futuras de dívidas já quitadas
  useEffect(() => {
    if (!dividas || dividas.length === 0) return;
    const dividasQuitadas = dividas.filter(d => d.quitadaEm);
    dividasQuitadas.forEach(quitada => {
      if (quitada.tipo === 'parcelada' && quitada.parcelas > 1 && quitada.parcelaIndex) {
        const debtIdBase = quitada.debtId || (quitada.id.includes('-') ? quitada.id.substring(0, quitada.id.lastIndexOf('-')) : quitada.id);
        const currentIndex = quitada.parcelaIndex;
        
        const futurasAtivas = dividas.filter(d => {
          const idBase = d.debtId || (d.id.includes('-') ? d.id.substring(0, d.id.lastIndexOf('-')) : d.id);
          return idBase === debtIdBase && d.parcelaIndex && d.parcelaIndex > currentIndex && !d.inativa;
        });
        
        if (futurasAtivas.length > 0) {
          futurasAtivas.forEach(futura => {
            saveDivida({
              ...futura,
              inativa: true,
              atualizarSomenteEsteMes: true
            } as any).catch(() => {});
          });
        }
      }
    });
  }, [dividas, saveDivida]);
  
  // Estados para dívida em andamento na compra
  const [purchaseEmAndamento, setPurchaseEmAndamento] = useState(false);
  const [purchaseParcelasRestantes, setPurchaseParcelasRestantes] = useState('');
  const [dividaToDelete, setDividaToDelete] = useState<Divida | null>(null);
  
  const addMonthsYYYYMM = (ym: string, add: number) => {
    const [y, m] = ym.split('-').map(Number);
    const idx = ymToIndex(y, m) + add;
    const ny = Math.floor(idx / 12);
    const nm = (idx % 12) + 1;
    return `${ny}-${String(nm).padStart(2, '0')}`;
  };

  // Calcula automaticamente o valor da parcela quando total/parcelas mudarem.
  const recomputeParcela = (totalStr: string, parcelasStr: string) => {
    const total = parseFloat(totalStr.replace(',', '.'));
    const parcelas = parseInt(parcelasStr);
    if (!isFinite(total) || !isFinite(parcelas) || parcelas <= 0) return '';
    // valor base arredondado para 2 casas
    const base = Math.floor((total / parcelas) * 100) / 100; // trunca para evitar exceder
    const residual = Math.round(total * 100) - (base * 100 * parcelas);
    // A última parcela receberá o residual (pode ser 0..(parcelas-1) centavos)
    // Para o input exibimos o valor base; ao salvar ajustaremos a última parcela.
    return (base).toFixed(2);
  };

  // Calcula automaticamente o valor total quando parcela/parcelas mudarem.
  const recomputeTotal = (parcelaStr: string, parcelasStr: string) => {
    const parcela = parseFloat(parcelaStr.replace(',', '.'));
    const parcelas = parseInt(parcelasStr);
    if (!isFinite(parcela) || !isFinite(parcelas) || parcelas <= 0) return '';
    const total = parcela * parcelas;
    return total.toFixed(2);
  };



  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (isSaving) return;
    
    if (!formData.descricao || !formData.valorTotal || !formData.dataVencimento) return;

    setIsSaving(true);
    
    try {
      // Ajusta parcela automaticamente se for parcelada e não informada
      const valorParcelaNum = formData.tipo === 'parcelada'
        ? (formData.valorParcela ? parseFloat(formData.valorParcela) : parseFloat(recomputeParcela(formData.valorTotal, formData.parcelas) || '0'))
        : parseFloat(formData.valorTotal);

      // Se for uma compra de cartão (id começa com purchase:), atualiza a compra em vez da dívida
      if (editingDivida?.id && editingDivida.id.startsWith('purchase:')) {
        const purchaseId = editingDivida.id.replace('purchase:', '');
        
        const compraAtual = (comprasCartao as CompraCartao[]).find(p => p.id === purchaseId);
        
        if (!compraAtual) {
          return;
        }
        
        const cardForPurchase = (cartoes as CartaoCredito[]).find(c => c.id === compraAtual.cardId);
        
        // Calcular parcelas pagas se for dívida em andamento
        const parcelasPagas = formData.emAndamento ? Math.max(0, parseInt(formData.parcelaAtual) - 1) : (compraAtual.parcelasPagas || 0);
        
        const updated: CompraCartao = {
          ...compraAtual,
          descricao: formData.descricao,
          valorTotal: parseFloat(formData.valorTotal),
          parcelas: formData.tipo === 'parcelada' ? parseInt(formData.parcelas) : 1,
          valorParcela: formData.tipo === 'parcelada' ? valorParcelaNum : parseFloat(formData.valorTotal),
          startMonth: new Date(formData.dataVencimento + 'T00:00:00').toISOString().slice(0,7),
          startDay: (cardForPurchase?.diaVencimento || compraAtual.startDay || 5),
          parcelasPagas: parcelasPagas,
        } as CompraCartao;
        
        await saveCompraCartao(updated);
        
        setComprasCartao((prev: CompraCartao[]) => prev.map(p => p.id === updated.id ? updated : p));
        
      } else {
        // Calcular parcelas pagas e valor pago se for dívida em andamento
        const parcelasPagas = formData.emAndamento ? Math.max(0, parseInt(formData.parcelaAtual) - 1) : (editingDivida?.parcelasPagas || 0);
        const valorPago = formData.emAndamento ? valorParcelaNum * parcelasPagas : (editingDivida?.valorPago || 0);

    const novaDivida: Divida = {
          id: editingDivida?.id || ((typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString()),
      descricao: formData.descricao,
      valorTotal: parseFloat(formData.valorTotal),
          valorPago: valorPago,
      parcelas: formData.tipo === 'parcelada' ? parseInt(formData.parcelas) : 1,
          parcelasPagas: parcelasPagas,
      valorParcela: formData.tipo === 'parcelada' 
            ? valorParcelaNum 
        : parseFloat(formData.valorTotal),
          dataVencimento: new Date(formData.dataVencimento + 'T00:00:00').toISOString().split('T')[0],
      tipo: formData.tipo,
          categoria: formData.categoria,
        } as any;

        // Usar a data de vencimento para determinar a competência inicial de novas dívidas
        // Se for edição, manter comportamento atual (sem competenciaInicial)
        if (!editingDivida) {
          const dtVenc = new Date(formData.dataVencimento + 'T00:00:00');
          (novaDivida as any).competenciaInicial = `${dtVenc.getFullYear()}-${String(dtVenc.getMonth() + 1).padStart(2, '0')}`;
        }

        await saveDivida(novaDivida);
        // Não precisa atualizar manualmente o estado - o subscribeToDividas já faz isso automaticamente
        // Isso evita duplicatas quando salva dívidas parceladas (que criam múltiplas parcelas)

    }

    resetForm();
    } finally {
      setIsSaving(false);
    }
  };

  const resetForm = () => {
    setFormData({
      descricao: '',
      valorTotal: '',
      parcelas: '',
      valorParcela: '',
      dataVencimento: '',
      tipo: 'parcelada',
      categoria: 'Esporádicos',
      emAndamento: false,
      parcelaAtual: '',
      dataUltimoPagamento: ''
    });
    setEditingDivida(null);
    setIsQuitandoDivida(false);
    setIsDialogOpen(false);
    try { setTimeout(() => window.scrollTo({ top: scrollBeforeDialogRef.current || 0, left: 0, behavior: 'instant' as ScrollBehavior }), 60); } catch {}
  };

  // Evitar salto de scroll ao abrir/fechar o diálogo (trava o body)
  useEffect(() => {
    const body = document.body as HTMLBodyElement;
    if (isDialogOpen) {
      try {
        scrollBeforeDialogRef.current = window.scrollY || 0;
        body.style.position = 'fixed';
        body.style.top = `-${scrollBeforeDialogRef.current}px`;
        body.style.width = '100%';
      } catch {}
    } else {
      const top = body.style.top;
      body.style.position = '';
      body.style.top = '';
      body.style.width = '';
      if (top) {
        try { window.scrollTo(0, -parseInt(top || '0')); } catch {}
      }
    }
  }, [isDialogOpen]);


  // CRUD simples de cartões e compras (na própria seção de dívidas)
  const [isSubmittingCreateCard, setIsSubmittingCreateCard] = useState(false);
  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingCreateCard) return;
    if (!cardName.trim()) return;
    setIsSubmittingCreateCard(true);
    const novo: CartaoCredito = { id: (crypto as any).randomUUID ? (crypto as any).randomUUID() : Date.now().toString(), nome: cardName.trim(), limite: cardLimit ? parseFloat(cardLimit) : undefined, diaVencimento: parseInt(cardDueDay || '15') } as any;
    await saveCartao(novo);
    setCardName('');
    setIsCardDialogOpen(false);
    setCardName(''); setCardLimit(''); setCardDueDay('15');
    setIsSubmittingCreateCard(false);
  };

  const [isSubmittingPurchase, setIsSubmittingPurchase] = useState(false);
  const handleUpsertPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingPurchase) return;
    if (!selectedCardId || !purchaseDesc || !purchaseValorTotal || !purchaseValorParcela || !purchaseStartDate) return;
    const startMonth = purchaseStartDate.slice(0,7);
    const purchaseYM = (purchaseDate || '').slice(0, 7);
    if (purchaseYM && purchaseYM > startMonth) {
      toast.error('Data da compra inválida', {
        description: 'A data da compra não pode ser posterior ao mês em que começa a cobrar.',
      });
      return;
    }
    const selectedCard = (cartoes as CartaoCredito[]).find(c => c.id === selectedCardId);
    const startDay = selectedCard?.diaVencimento || 5;
    
    // Se estiver em andamento, o usuário informa apenas "parcelas restantes".
    // O mês "a cobrar a partir" é derivado: startMonth + parcelasPagas.
    const totalParcelas = parseInt(purchaseParcelas || '1');
    const restantes = purchaseEmAndamento
      ? Math.max(0, Math.min(totalParcelas, parseInt(purchaseParcelasRestantes || '0')))
      : totalParcelas;
    const parcelasPagas = purchaseEmAndamento ? Math.max(0, totalParcelas - restantes) : 0;
    const startMonthReal = startMonth;
    
    const id =
      editingPurchase?.id ||
      ((crypto as any).randomUUID ? (crypto as any).randomUUID() : Date.now().toString());
    const p: CompraCartao = {
      ...(editingPurchase || ({} as any)),
      id,
      cardId: selectedCardId,
      descricao: purchaseDesc,
      valorTotal: parseFloat(purchaseValorTotal),
      parcelas: parseInt(purchaseParcelas || '1'),
      valorParcela: parseFloat(purchaseValorParcela),
      startMonth: startMonthReal,
      dataCompra: purchaseDate,
      parcelasPagas: parcelasPagas,
      valorPago: parcelasPagas * parseFloat(purchaseValorParcela),
      startDay,
    } as any;

    setIsSubmittingPurchase(true);
    await saveCompraCartao(p);
    setComprasCartao((prev: CompraCartao[]) => {
      const exists = prev.some((x) => x.id === p.id);
      if (exists) return prev.map((x) => (x.id === p.id ? p : x));
      return [...prev, p];
    });


    setIsPurchaseDialogOpen(false);
    setEditingPurchase(null);
    setPurchaseDesc(''); setPurchaseValorTotal(''); setPurchaseParcelas('1'); setPurchaseValorParcela(''); setPurchaseStartDate(`${selectedMonth}-05`);
    setPurchaseEmAndamento(false); setPurchaseParcelasRestantes(''); setPurchaseDataUltimoPagamento('');
    setIsSubmittingPurchase(false);
  };

  const handleArquivarCard = async (c: CartaoCredito) => {
    const mesFormatado = selectedMonth.split('-').reverse().join('/');
    const confirmado = await confirm({
      title: `Arquivar "${c.nome}"?`,
      message:
        'O cartão deixa de aparecer em "Nova compra". A partir de ' +
        `${mesFormatado} ele some da lista nos meses sem fatura ou parcela. ` +
        'Meses anteriores continuam mostrando o cartão e o histórico.',
      confirmText: 'Arquivar',
    });
    if (!confirmado) return;
    try {
      const atualizado: CartaoCredito = {
        ...c,
        arquivado: true,
        arquivadoDesdeMes: selectedMonth,
      };
      await saveCartao(atualizado);
      setCartoes((prev: CartaoCredito[]) => prev.map((x) => (x.id === c.id ? atualizado : x)));
    } catch (_e) {
      toast.error('Não foi possível arquivar o cartão.');
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    const confirmado = await confirm({
      title: 'Excluir o cartão e todas as compras?',
      message:
        'O histórico de faturas será apagado e esta ação não pode ser desfeita. ' +
        'Para apenas ocultar o cartão nas compras novas, mantendo o passado, use Arquivar.',
      confirmText: 'Excluir',
    });
    if (!confirmado) return;

    try {
      // As transações das compras são estornadas pelo efeito que observa
      // comprasCartao, por isso basta remover as compras e o cartão.
      const compras = (comprasCartao as CompraCartao[]).filter(p => p.cardId === cardId);
      for (const c of compras) {
        await (context as any).deleteCompraCartao(c.id);
      }

      await (context as any).deleteCartao(cardId);
    } catch (_e) {
      toast.error('Não foi possível excluir o cartão.');
    }
  };

  const openEditCard = (card: CartaoCredito) => {
    setEditingCard(card);
    setReativarCard(false);
    setCardName(card.nome || '');
    setCardLimit(card.limite != null ? String(card.limite) : '');
    setCardDueDay(card.diaVencimento != null ? String(card.diaVencimento) : '15');
    setIsEditCardDialogOpen(true);
  };

  const openEditPurchase = (purchase: CompraCartao) => {
    setEditingPurchase(purchase);
    setPurchaseDesc(purchase.descricao);
    setPurchaseValorTotal(String(purchase.valorTotal));
    setPurchaseParcelas(String(purchase.parcelas));
    setPurchaseValorParcela(String(purchase.valorParcela));
    setPurchaseStartDate(purchase.startMonth + '-05');
    setPurchaseDate(new Date(purchase.dataCompra).toISOString().slice(0,10));
    setPurchaseEmAndamento(purchase.parcelasPagas > 0);
    setPurchaseParcelasRestantes(String(Math.max(0, (purchase.parcelas || 1) - (purchase.parcelasPagas || 0))));
    setSelectedCardId(purchase.cardId);
    setIsPurchaseDialogOpen(true);
  };

  const handleDeletePurchase = async (
    purchase: CompraCartao | { id: string; cardId?: string; startMonth?: string; parcelas?: number }
  ) => {
    if (!(await confirm('Excluir esta compra? Esta ação não pode ser desfeita.'))) return;
    try {
      await (context as any).deleteCompraCartao(purchase.id, {
        cardId: purchase.cardId,
        startMonth: purchase.startMonth,
        parcelas: purchase.parcelas,
      });
      setComprasCartao((prev: CompraCartao[]) => prev.filter(p => p.id !== purchase.id));
    } catch (e) {
      toast.error('Não foi possível excluir a compra.');
    }
  };

  const [isSubmittingEditCard, setIsSubmittingEditCard] = useState(false);
  const handleSaveEditCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingEditCard) return;
    if (!editingCard) return;
    const atualizado: CartaoCredito = { ...editingCard, nome: cardName.trim() || editingCard.nome } as CartaoCredito;
    atualizado.diaVencimento = parseInt(cardDueDay || '15', 10);
    if (cardLimit !== '' && cardLimit != null) {
      const l = parseFloat(String(cardLimit).replace(',', '.'));
      if (!Number.isNaN(l)) (atualizado as any).limite = l;
      else delete (atualizado as any).limite;
    } else {
      delete (atualizado as any).limite;
    }
    if (reativarCard) {
      atualizado.arquivado = false;
      delete (atualizado as any).arquivadoDesdeMes;
    }
    try {
      setIsSubmittingEditCard(true);
      await saveCartao(atualizado);
      setCartoes((prev: CartaoCredito[]) => prev.map(c => c.id === atualizado.id ? atualizado : c));
      setIsEditCardDialogOpen(false);
      setEditingCard(null);
      setCardName(''); setCardLimit('');
    } catch (e) {
      toast.error('Não foi possível salvar o cartão.');
    }
    setIsSubmittingEditCard(false);
  };

  // Salvamento de compra unificado em handleUpsertPurchase

  const handleEdit = (divida: Divida) => {
    try { scrollBeforeDialogRef.current = window.scrollY || 0; } catch {}
    setEditingDivida(divida);
    
    // Se for compra de cartão, buscar dados originais
    if (divida.id.startsWith('purchase:')) {
      const purchaseId = divida.id.replace('purchase:', '');
      
      const compraOriginal = (comprasCartao as CompraCartao[]).find(p => p.id === purchaseId);
      
      if (compraOriginal) {
        const formDataToSet = {
          descricao: compraOriginal.descricao,
          valorTotal: compraOriginal.valorTotal.toString(),
          parcelas: compraOriginal.parcelas.toString(),
          valorParcela: compraOriginal.valorParcela.toString(),
          dataVencimento: `${compraOriginal.startMonth}-${String(compraOriginal.startDay || 5).padStart(2, '0')}`,
          tipo: compraOriginal.parcelas > 1 ? 'parcelada' : 'total',
          categoria: 'Cartão de Crédito',
          emAndamento: (compraOriginal.parcelasPagas || 0) > 0,
          parcelaAtual: (compraOriginal.parcelasPagas || 0) > 0 ? ((compraOriginal.parcelasPagas || 0) + 1).toString() : '',
          dataUltimoPagamento: ''
        };
        
        setFormData(formDataToSet);
      } else {
    setFormData({
      descricao: divida.descricao,
      valorTotal: divida.valorTotal.toString(),
      parcelas: divida.parcelas.toString(),
      valorParcela: divida.valorParcela.toString(),
          dataVencimento: new Date(divida.dataVencimento + 'T00:00:00').toISOString().split('T')[0],
      tipo: divida.tipo,
          categoria: (divida as any).categoria || 'Esporádicos',
          emAndamento: divida.parcelasPagas > 0,
          parcelaAtual: divida.parcelasPagas > 0 ? (divida.parcelasPagas + 1).toString() : '',
          dataUltimoPagamento: ''
        });
      }
    } else {
      setFormData({
        descricao: divida.descricao,
        valorTotal: divida.valorTotal.toString(),
        parcelas: divida.parcelas.toString(),
        valorParcela: divida.valorParcela.toString(),
        dataVencimento: new Date(divida.dataVencimento + 'T00:00:00').toISOString().split('T')[0],
        tipo: divida.tipo,
        categoria: (divida as any).categoria || 'Esporádicos',
        emAndamento: divida.parcelasPagas > 0,
        parcelaAtual: divida.parcelasPagas > 0 ? (divida.parcelasPagas + 1).toString() : '',
        dataUltimoPagamento: ''
      });
    }
    
    setIsDialogOpen(true);
  };



  /** Remove saídas "Pagamento dívida: …" do mesmo mês da competência — excluir só o doc da dívida não apaga essas transações. */
  const removerTransacoesPagamentoDividaMes = async (divida: Divida) => {
    const periodoMes =
      ((divida as any).periodo as string | undefined) ||
      (divida.dataVencimento ? divida.dataVencimento.slice(0, 7) : '');
    if (!periodoMes || periodoMes.length < 7) return;
    const prefix = `Pagamento dívida: ${(divida.descricao || '').trim()}`;
    const candidatas = ((transacoes || []) as any[]).filter(
      (t) =>
        t.descricao === prefix &&
        t.tipo === 'saida' &&
        typeof t.data === 'string' &&
        t.data.slice(0, 7) === periodoMes.slice(0, 7)
    );
    for (const t of candidatas) {
      const cx = (caixas || []).find((c: any) => c.id === t.caixaId);
      if (cx) {
        await saveCaixa({ ...cx, saldo: cx.saldo + t.valor });
      }
      await deleteTransacao(t.id);
    }
  };

  const executeDeleteDivida = async (divida: Divida, onlyMonth: boolean) => {
    const id = divida.id;
    const baseId = divida.debtId || (id.includes('-') ? id.substring(0, id.lastIndexOf('-')) : id);
    const periodo = (divida as any).periodo as string | undefined;

    try {
      if (onlyMonth) {
        await deleteDivida(id, periodo);
        await removerTransacoesPagamentoDividaMes(divida);
        setDividas((prev) => prev.filter((d) => !(d.id === id && (d as any).periodo === periodo)));
      } else {
        await deleteDivida(baseId); // apaga todas as parcelas usando o ID base
        await removerTransacoesPagamentoDividaMes(divida); // remove transação de pgto do mês atual
        setDividas((prev) => prev.filter((d) => d.debtId !== baseId && d.id !== baseId && !d.id?.startsWith(`${baseId}-`)));
      }
    } catch (e) {
      toast.error('Não foi possível excluir a dívida.');
    }
  };

  const handleDelete = async (divida: Divida) => {
    const id = divida.id;
    
    // Caso seja uma compra de cartão mapeada como dívida
    if (id.startsWith('purchase:')) {
      if (!(await confirm('Tem certeza que deseja excluir esta compra do cartão?'))) return;
      const purchaseId = id.replace('purchase:', '');
      const compra = (comprasCartao as CompraCartao[]).find(p => p.id === purchaseId);
      if (!compra) return;
      try {
        // As transações serão revertidas automaticamente pelo useEffect
        await (context as any).deleteCompraCartao(purchaseId, {
          cardId: compra.cardId,
          startMonth: compra.startMonth,
          parcelas: compra.parcelas,
        });
        setComprasCartao((prev: CompraCartao[]) => prev.filter(p => p.id !== purchaseId));
      } catch (e) {
        toast.error('Não foi possível excluir a compra do cartão.');
      }
      return;
    }

    if (divida.tipo === 'parcelada') {
      setDividaToDelete(divida);
    } else {
      if (await confirm('Tem certeza que deseja excluir este item?')) {
        executeDeleteDivida(divida, true);
      }
    }
  };

  const handlePagamento = (divida: Divida) => {
    // Verificar se é uma compra de cartão mapeada como dívida
    if (divida.id.startsWith('purchase:')) {
      const purchaseId = divida.id.replace('purchase:', '');
      const compra = (comprasCartao as CompraCartao[]).find(p => p.id === purchaseId);
      
      if (compra) {
        return handlePagamentoCompra(compra);
      }
    }
    
    setDividaSelecionada(divida);
    setCompraSelecionada(null);
    setCaixaPagamento(caixas && caixas.length > 0 ? caixas[0].id : null);
    setModoPagamento('pay');
    
    // Preencher automaticamente com o valor da parcela do mês
    setTimeout(() => {
      try {
        const valorParcelaMes = getMonthlyDue(divida);
        setValorPagamentoInput(valorParcelaMes > 0 ? valorParcelaMes.toFixed(2).replace('.', ',') : '');
      } catch { 
        setValorPagamentoInput(''); 
      }
    }, 50);
    
    setIsPagamentoOpen(true);
  };

  const handlePagamentoCompra = (compra: CompraCartao) => {
    setCompraSelecionada(compra);
    setDividaSelecionada(null);
    setCaixaPagamento(caixas && caixas.length > 0 ? caixas[0].id : null);
    setModoPagamento('pay');
    // Inicializar data e hora do pagamento
    setDataPagamento(new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'));
    setHoraPagamento(new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }));
    
    // Preencher automaticamente com o valor da parcela do mês
    setTimeout(() => {
      try {
        const [sy, sm] = compra.startMonth.split('-').map(Number);
        const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(sy, sm);
        const valor = purchaseInstallmentValue(compra, Math.max(0, Math.min((compra.parcelas || 1) - 1, idx)));
        setValorPagamentoInput(valor > 0 ? valor.toFixed(2).replace('.', ',') : '');
      } catch { 
        setValorPagamentoInput(''); 
      }
    }, 50);
    
    setIsPagamentoOpen(true);
  };

  const handlePagamentoCartao = (cartao: CartaoCredito) => {
    const itensMes = (invoiceItemsByCard[cartao.id] || []);
    const totalMes = itensMes.filter((i) => !i.pago).reduce((s, i) => s + (i.valor || 0), 0);
    setDataPagamento(new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'));
    setHoraPagamento(new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }));
    // Criar uma dívida temporária para o cartão
    const dividaTemporaria: Divida = {
      id: `card:${cartao.id}`,
      descricao: `Fatura ${cartao.nome}`,
      valorTotal: totalMes,
      valorPago: 0,
      parcelas: 1,
      dataVencimento: `${selectedYM.y}-${String(selectedYM.m).padStart(2, '0')}-${String(cartao.diaVencimento || 5).padStart(2, '0')}`,
      tipo: 'total' as const,
      categoria: 'Cartão de Crédito',
      pago: false
    } as any;
    
    setDividaSelecionada(dividaTemporaria);
    setCompraSelecionada(null);
    setCaixaPagamento(caixas && caixas.length > 0 ? caixas[0].id : null);
    setModoPagamento('pay');
    
    // Sugerir valor da fatura do mês
    setValorPagamentoInput(String(totalMes.toFixed(2)).replace('.', ','));
    
    // Scroll para o topo se mobile
    try {
      setTimeout(() => {
        if (window.innerWidth < 768) {
          window.scrollTo(0, 0);
        }
      }, 50);
    } catch {}
    
    setIsPagamentoOpen(true);
  };

  const handleEstorno = (divida: Divida) => {
    if ((divida.valorPago || 0) === 0) {
      toast.info('Não há pagamentos para estornar.');
      return;
    }
    
    // Verificar se é uma compra de cartão mapeada como dívida
    if (divida.id.startsWith('purchase:')) {
      const purchaseId = divida.id.replace('purchase:', '');
      const compra = (comprasCartao as CompraCartao[]).find(p => p.id === purchaseId);
      
      if (compra) {
        return handleEstornoCompra(compra);
      }
    }
    
    setDividaSelecionada(divida);
    setCompraSelecionada(null);
    setCaixaPagamento(caixas && caixas.length > 0 ? caixas[0].id : null);
    setModoPagamento('refund');
    // Inicializar data e hora do pagamento
    setDataPagamento(new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'));
    setHoraPagamento(new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }));
    // Sugerir valor do último pagamento
    setValorPagamentoInput(String((divida.valorPago || 0).toFixed(2)).replace('.', ','));
    setIsPagamentoOpen(true);
  };

  const handleEstornoCompra = (compra: CompraCartao) => {
    if (((compra as any).valorPago || 0) === 0) {
      toast.info('Não há pagamentos para estornar.');
      return;
    }
    setCompraSelecionada(compra);
    setDividaSelecionada(null);
    setCaixaPagamento(caixas && caixas.length > 0 ? caixas[0].id : null);
    setModoPagamento('refund');
    // Sugerir valor do último pagamento
    setValorPagamentoInput(String(((compra as any).valorPago || 0).toFixed(2)).replace('.', ','));
    setIsPagamentoOpen(true);
  };

  const confirmarPagamento = async (e?: React.MouseEvent) => {
    // Prevenir comportamento padrão e propagação
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    
    // Verificação síncrona usando ref para evitar duplo clique
    if (isSavingRef.current) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    
    // Definir lock IMEDIATAMENTE
    isSavingRef.current = true;
    setIsSaving(true);
    
    try {
      if (!dividaSelecionada && !compraSelecionada) {
        isSavingRef.current = false;
        setIsSaving(false);
        return;
      }
      
      if (!caixaPagamento) { 
        toast.error('Selecione um caixa.'); 
        isSavingRef.current = false;
        setIsSaving(false);
        return; 
      }
      
      const valorPagamento = parseFloat(valorPagamentoInput.replace(',', '.'));
      if (isNaN(valorPagamento) || valorPagamento <= 0) {
        toast.error('Valor inválido.');
        isSavingRef.current = false;
        setIsSaving(false);
        return;
      }

      const c = (caixas || []).find((x: any) => x.id === caixaPagamento);
      if (c && c.saldo < valorPagamento) { 
        toast.error('Saldo insuficiente no caixa selecionado.'); 
        isSavingRef.current = false;
        setIsSaving(false);
        return; 
      }

      // Pagamento de fatura de cartão (id temporário card:...) não existe em `dividas` do Firestore.
      // Não pode cair no fluxo de saveDivida — o tratamento é o bloco específico mais abaixo.
      if (dividaSelecionada && !dividaSelecionada.id.startsWith('card:')) {
        // Atualizar dívida
        const dividaAtual = dividas.find(d => d.id === dividaSelecionada.id);
        if (!dividaAtual) {
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }

        // Verificar duplicatas ANTES de fazer qualquer operação
        const descricaoTransacao = `Pagamento dívida: ${dividaAtual.descricao}`;
        const dataTransacao = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-');
        const horaTransacao = new Date().toTimeString().slice(0,5);
        
        // Criar chave única para esta transação
        const transacaoKey = `${descricaoTransacao}-${valorPagamento}-${caixaPagamento}-${dataTransacao}-${horaTransacao}`;
        
        // Verificar se já está sendo criada
        if (transacoesEmCriacaoRef.current.has(transacaoKey)) {
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }
        
        // Verificar se já existe no banco
        const transacoesRecentes = (transacoes || []).filter((t: any) => {
          const mesmaDescricao = t.descricao === descricaoTransacao;
          const mesmoValor = Math.abs(t.valor - valorPagamento) < 0.01;
          const mesmoCaixa = t.caixaId === caixaPagamento;
          const mesmaData = t.data === dataTransacao;
          const mesmaHora = t.hora === horaTransacao;
          return mesmaDescricao && mesmoValor && mesmoCaixa && mesmaData && mesmaHora;
        });

        // Se já existe transação idêntica, não continuar
        if (transacoesRecentes.length > 0) {
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }
        
        // Marcar como em criação
        transacoesEmCriacaoRef.current.add(transacaoKey);

        const novoValorPago = (dividaAtual.valorPago || 0) + valorPagamento;
        
        const atualizada: Divida = {
          ...dividaAtual,
          valorPago: novoValorPago,
          parcelasPagas: dividaAtual.parcelasPagas || 0,
        };

        await saveDivida(atualizada);
        // Para dívidas parceladas, deixar o listener atualizar para evitar duplicação
        if (atualizada.tipo !== 'parcelada' || atualizada.parcelas === 1) {
          setDividas(prev => prev.map(d => d.id === atualizada.id ? atualizada : d));
        }

        // Criar transação com ID único baseado em timestamp + dados
        if (saveTransacao) {
          const transactionId = `${Date.now()}-${dividaAtual.id}-${valorPagamento}`;
          await saveTransacao({
            id: transactionId,
            caixaId: caixaPagamento,
            tipo: 'saida',
            valor: valorPagamento,
            descricao: descricaoTransacao,
            categoria: 'Dívidas',
            data: dataTransacao,
            hora: horaTransacao
          });
        }

        const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
        if (cx) {
          await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo - valorPagamento }));
        }
        
        // Remover da lista de transações em criação após 3 segundos
        setTimeout(() => {
          transacoesEmCriacaoRef.current.delete(transacaoKey);
        }, 3000);
      }

      if (compraSelecionada) {
        // Atualizar compra
        const compra = comprasCartao.find((p: CompraCartao) => p.id === compraSelecionada.id);
        if (!compra) {
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }

        const novoValorPago = ((compra as any).valorPago || 0) + valorPagamento;
        
        const atualizada = { 
          ...compra, 
          valorPago: novoValorPago,
          parcelasPagas: compra.parcelasPagas || 0,
        } as CompraCartao;
        
        await saveCompraCartao(atualizada);
        setComprasCartao((prev: CompraCartao[]) => prev.map(p => p.id === atualizada.id ? atualizada : p));

        await (saveTransacao && saveTransacao({
          id: (typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString(),
          caixaId: caixaPagamento,
          tipo: 'saida',
          valor: valorPagamento,
          descricao: `Pagamento cartão: ${compra.descricao}`,
          categoria: 'Dívidas',
          data: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'),
          hora: new Date().toTimeString().slice(0,5)
        }));

        // Debitar o caixa
        const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
        if (cx) {
          await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo - valorPagamento }));
        }
      }

      // Pagamento de cartão (dívida temporária) - modelo mensal (igual dívidas)
      if (dividaSelecionada && dividaSelecionada.id.startsWith('card:')) {
        const cardId = dividaSelecionada.id.replace('card:', '');
        const itensMes = invoiceItemsByCard[cardId] || [];

        if (!itensMes.length) {
          // nada a pagar
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }

        const dataTransacao = dataPagamento || new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-');
        const horaTransacao = horaPagamento || new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

        // Criar transação (ID conhecido para linkar nos itens)
        const transacaoId =
          (typeof crypto !== 'undefined' && (crypto as any).randomUUID)
            ? (crypto as any).randomUUID()
            : Date.now().toString();

        await (saveTransacao && saveTransacao({
          id: transacaoId,
          caixaId: caixaPagamento,
          tipo: 'saida',
          valor: valorPagamento,
          descricao: `Pagamento fatura: ${dividaSelecionada.descricao}`,
          categoria: 'Cartão de Crédito',
          data: dataTransacao,
          hora: horaTransacao
        }));

        // Marcar itens do mês como pagos e linkar à transação
        if (currentUser?.uid) {
          // markCreditCardInvoiceItemsPaid removido
        }

        // Atualizar saldo do caixa
        const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
        if (cx) {
          await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo - valorPagamento }));
        }
      }

      // Fechar modal e limpar apenas após TODAS as operações completarem
      setIsPagamentoOpen(false);
      setDividaSelecionada(null);
      setCompraSelecionada(null);
      setValorPagamentoInput('');
      setDataPagamento('');
      setHoraPagamento('');
    } catch (error: any) {
      toast.error('Erro ao processar pagamento: ' + (error.message || error));
      // Em caso de erro, NÃO fechar o modal para o usuário poder tentar novamente
      // Limpar qualquer transação em criação em caso de erro
      transacoesEmCriacaoRef.current.clear();
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const confirmarEstorno = async (e?: React.MouseEvent) => {
    // Prevenir comportamento padrão e propagação
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    
    // Verificação síncrona usando ref para evitar duplo clique
    if (isSavingRef.current) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    
    // Definir lock IMEDIATAMENTE
    isSavingRef.current = true;
    setIsSaving(true);
    
    try {
      if (!dividaSelecionada && !compraSelecionada) {
        isSavingRef.current = false;
        setIsSaving(false);
        return;
      }
      
      if (!caixaPagamento) { 
        toast.error('Selecione um caixa.'); 
        isSavingRef.current = false;
        setIsSaving(false);
        return; 
      }
      
      const valorPagamento = parseFloat(valorPagamentoInput.replace(',', '.'));
      if (isNaN(valorPagamento) || valorPagamento <= 0) {
        toast.error('Valor inválido.');
        isSavingRef.current = false;
        setIsSaving(false);
        return;
      }

      if (dividaSelecionada) {
        // Estorno de fatura do cartão (modelo mensal)
        if (dividaSelecionada.id.startsWith('card:')) {
          const cardId = dividaSelecionada.id.replace('card:', '');
          const itensMes = (invoiceItemsByCard[cardId] || []).filter((i) => i.pago);

          if (!itensMes.length) {
            isSavingRef.current = false;
            setIsSaving(false);
            return;
          }

          const dataTransacao = dataPagamento || new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-');
          const horaTransacao = horaPagamento || new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
          const transacaoId =
            (typeof crypto !== 'undefined' && (crypto as any).randomUUID)
              ? (crypto as any).randomUUID()
              : Date.now().toString();

          await (saveTransacao && saveTransacao({
            id: transacaoId,
            caixaId: caixaPagamento,
            tipo: 'entrada',
            valor: valorPagamento,
            descricao: `Estorno fatura: ${dividaSelecionada.descricao}`,
            categoria: 'Cartão de Crédito',
            data: dataTransacao,
            hora: horaTransacao
          }));

          if (currentUser?.uid) {
            await markCreditCardInvoiceItemsRefunded(
              currentUser.uid,
              cardId,
              selectedMonth,
              itensMes.map((i) => i.id),
              { transacaoId, data: dataTransacao, hora: horaTransacao }
            );
          }

          const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
          if (cx) {
            await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo + valorPagamento }));
          }

          // não continuar fluxo de dívida normal
          setIsPagamentoOpen(false);
          setDividaSelecionada(null);
          setCompraSelecionada(null);
          setValorPagamentoInput('');
          setDataPagamento('');
          setHoraPagamento('');
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }
        // Atualizar dívida (reverter pagamento)
        const dividaAtual = dividas.find(d => d.id === dividaSelecionada.id);
        if (!dividaAtual) {
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }

        const novoValorPago = Math.max(0, (dividaAtual.valorPago || 0) - valorPagamento);
        
        const atualizada: Divida = {
          ...dividaAtual,
          valorPago: novoValorPago,
          parcelasPagas: dividaAtual.parcelasPagas || 0,
        };

        await saveDivida(atualizada);
        // Para dívidas parceladas, deixar o listener atualizar para evitar duplicação
        if (atualizada.tipo !== 'parcelada' || atualizada.parcelas === 1) {
          setDividas(prev => prev.map(d => d.id === atualizada.id ? atualizada : d));
        }

        // Criar transação de estorno
        await (saveTransacao && saveTransacao({
          id: (typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString(),
          caixaId: caixaPagamento,
          tipo: 'entrada',
          valor: valorPagamento,
          descricao: `Estorno dívida: ${dividaAtual.descricao}`,
          categoria: 'Dívidas',
          data: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'),
          hora: new Date().toTimeString().slice(0,5)
        }));

        // Creditar o caixa
        const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
        if (cx) {
          await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo + valorPagamento }));
        }
      }

      if (compraSelecionada) {
        // Atualizar compra (reverter pagamento)
        const compra = comprasCartao.find((p: CompraCartao) => p.id === compraSelecionada.id);
        if (!compra) {
          isSavingRef.current = false;
          setIsSaving(false);
          return;
        }

        const novoValorPago = Math.max(0, ((compra as any).valorPago || 0) - valorPagamento);
        
        const atualizada = { 
          ...compra, 
          valorPago: novoValorPago,
          parcelasPagas: compra.parcelasPagas || 0,
        } as CompraCartao;
        
        await saveCompraCartao(atualizada);
        setComprasCartao((prev: CompraCartao[]) => prev.map(p => p.id === atualizada.id ? atualizada : p));

        // Criar transação de estorno
        await (saveTransacao && saveTransacao({
          id: (typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString(),
          caixaId: caixaPagamento,
          tipo: 'entrada',
          valor: valorPagamento,
          descricao: `Estorno cartão: ${compra.descricao}`,
          categoria: 'Dívidas',
          data: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'),
          hora: new Date().toTimeString().slice(0,5)
        }));

        // Creditar o caixa
        const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
        if (cx) {
          await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo + valorPagamento }));
        }
      }

      // Fechar modal e limpar apenas após TODAS as operações completarem
      setIsPagamentoOpen(false);
      setDividaSelecionada(null);
      setCompraSelecionada(null);
      setDataPagamento('');
      setHoraPagamento('');
      setValorPagamentoInput('');
    } catch (error: any) {
      toast.error('Erro ao processar estorno: ' + (error.message || error));
      // Em caso de erro, NÃO fechar o modal para o usuário poder tentar novamente
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const processarPagamento = async (valorPagamento: number) => {
    // Evitar duplo clique
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    try {
      if (!dividaSelecionada && !compraSelecionada) return;
      if (!caixaPagamento) { 
        toast.error('Selecione um caixa.'); 
        return; 
      }
      // Bloqueio de saldo negativo
      const c = (caixas || []).find((x: any) => x.id === caixaPagamento);
      if (c && c.saldo < valorPagamento) { toast.error('Saldo insuficiente no caixa selecionado.'); return; }

    if (dividaSelecionada) {
      // Verificar se é pagamento de cartão (dívida temporária)
      if (dividaSelecionada.id.startsWith('card:')) {
        const cardId = dividaSelecionada.id.replace('card:', '');
        const itensMes = invoiceItemsByCard[cardId] || [];

        if (!itensMes.length) {
          toast.info('Não há parcelas neste mês para este cartão.');
          return;
        }

        const dataTransacao =
          dataPagamento ||
          new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-');
        const horaTransacao =
          horaPagamento ||
          new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

        const transacaoId =
          (typeof crypto !== 'undefined' && (crypto as any).randomUUID)
            ? (crypto as any).randomUUID()
            : Date.now().toString();

        try {
          await (saveTransacao &&
            saveTransacao({
              id: transacaoId,
              caixaId: caixaPagamento,
              tipo: 'saida',
              valor: valorPagamento,
              descricao: `Pagamento fatura: ${dividaSelecionada.descricao}`,
              categoria: 'Cartão de Crédito',
              referenceCardId: dividaSelecionada.id.replace('card:', ''),
              referencePeriod: selectedMonth,
              data: dataTransacao,
              hora: horaTransacao,
            }));

          if (currentUser?.uid) {
            // markCreditCardInvoiceItemsPaid removido
          }

          const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
          if (cx) {
            await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo - valorPagamento }));
          }
        } catch (_error) {
          console.error('Erro ao processar pagamento do cartão');
          toast.error('Erro ao processar pagamento: ' + (_error as any).message);
          return;
        }
      } else {
        // Pagamento de dívida normal
        const dividaAtual = dividas.find(d => d.id === dividaSelecionada.id);
        if (!dividaAtual) return;

      let novoValorPago = (dividaAtual.valorPago || 0) + valorPagamento;
      let novasParcelasPagas = 0;
      let atualizada: Divida;

      if (isQuitandoDivida) {
        novoValorPago = (dividaAtual.valorPago || 0) + valorPagamento;
        atualizada = {
          ...dividaAtual,
          valorPago: novoValorPago,
          valorTotal: novoValorPago > (dividaAtual.valorTotal || 0) ? novoValorPago : dividaAtual.valorTotal,
          parcelasPagas: dividaAtual.parcelaIndex || dividaAtual.parcelas || 1,
          quitadaEm: selectedMonth,
          atualizarSomenteEsteMes: true 
        };
      } else {
        const valorParcela = dividaAtual.valorParcela || (dividaAtual.valorTotal / (dividaAtual.parcelas || 1));
        novasParcelasPagas = dividaAtual.tipo === 'parcelada' 
          ? Math.floor(novoValorPago / valorParcela)
          : novoValorPago >= dividaAtual.valorTotal ? 1 : 0;

        atualizada = {
          ...dividaAtual,
          valorPago: novoValorPago,
          parcelasPagas: Math.min(novasParcelasPagas, dividaAtual.parcelas || 1),
          atualizarSomenteEsteMes: true
        };
      }

      await saveDivida(atualizada);
      setDividas(prev => prev.map(d => d.id === atualizada.id ? atualizada : d));

      if (isQuitandoDivida && atualizada.tipo === 'parcelada' && atualizada.parcelas > 1) {
        try {
          const debtIdBase = atualizada.debtId || (atualizada.id.includes('-') ? atualizada.id.substring(0, atualizada.id.lastIndexOf('-')) : atualizada.id);
          const currentIdx = atualizada.parcelaIndex || 1;
          const parcelasTotal = atualizada.parcelas || 1;
          const currentY = parseInt(selectedMonth.split('-')[0]);
          const currentM = parseInt(selectedMonth.split('-')[1]);
          
          for (let i = currentIdx + 1; i <= parcelasTotal; i++) {
            const mesesAFrente = i - currentIdx;
            let anoP = currentY;
            let mesP = currentM + mesesAFrente;
            while (mesP > 12) { mesP -= 12; anoP++; }
            const periodoP = `${anoP}-${String(mesP).padStart(2, '0')}`;
            const docIdP = `${debtIdBase}-${i}`;
            
            const futuraExistente = dividas.find(d => d.id === docIdP);
            if (futuraExistente) {
              await saveDivida({
                ...futuraExistente,
                inativa: true,
                atualizarSomenteEsteMes: true
              } as any).catch(() => {});
            } else {
              await saveDivida({
                id: docIdP,
                inativa: true,
                atualizarSomenteEsteMes: true,
                tipo: 'parcelada',
                parcelas: parcelasTotal,
                periodo: periodoP,
                dataVencimento: `${periodoP}-${atualizada.dataVencimento.split('-')[2] || '01'}`
              } as any).catch(() => {});
            }
            
            setDividas(prev => prev.filter(d => !(d.id === docIdP && (d as any).periodo === periodoP)));
          }
        } catch (e) {
          console.error("Erro ao limpar meses futuros", e);
        }
      }

      // registrar saída no caixa selecionado
      try {
        await (saveTransacao && saveTransacao({
          id: (typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString(),
          caixaId: caixaPagamento,
          tipo: 'saida',
          valor: valorPagamento,
          descricao: `Pagamento dívida: ${dividaAtual.descricao}`,
          categoria: 'Dívidas',
          data: dataPagamento || new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'),
          hora: horaPagamento || new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
        }));

        // Debitar o caixa
        const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
        if (cx) {
          await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo - valorPagamento }));
        }
      } catch {}

      }
    }

    if (compraSelecionada) {
      const compra = comprasCartao.find((p: CompraCartao) => p.id === compraSelecionada.id);
      if (!compra) return;
      // avançar a competência paga até o mês selecionado
      const [sy, sm] = compra.startMonth.split('-').map(Number);
      const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(sy, sm);
      const novasPagas = Math.max(compra.parcelasPagas || 0, Math.min(compra.parcelas, idx + 1));
      const atualizada = { ...compra, parcelasPagas: novasPagas } as CompraCartao;
      await saveCompraCartao(atualizada);
      setComprasCartao((prev: CompraCartao[]) => prev.map(p => p.id === atualizada.id ? atualizada : p));

      try {
        await (saveTransacao && saveTransacao({
          id: (typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString(),
          caixaId: caixaPagamento,
          tipo: 'saida',
          valor: valorPagamento,
          descricao: `Pagamento cartão: ${compra.descricao}`,
          categoria: 'Dívidas',
          data: dataPagamento || new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'),
          hora: horaPagamento || new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
        }));

        // Debitar o caixa
        const cx = (caixas || []).find((x: any) => x.id === caixaPagamento);
        if (cx) {
          await (saveCaixa && (saveCaixa as any)({ ...cx, saldo: cx.saldo - valorPagamento }));
        }
      } catch {}

    }

    setIsPagamentoOpen(false);
    setDividaSelecionada(null);
    setCompraSelecionada(null);
    setDataPagamento('');
    setHoraPagamento('');
    setValorPagamentoInput('');
  } finally {
    isSavingRef.current = false;
    setIsSaving(false);
  }
  };

  // Helpers de competência mensal
  // Manipulação robusta de ano/mês sem normalização de datas do JS
  const ymToIndex = (year: number, month1to12: number) => year * 12 + (month1to12 - 1);
  const parseYYYYMM = (s: string) => {
    const [y, m] = s.split('-').map(Number);
    return { y, m };
  };
  const parseYYYYMMDDtoYM = (s: string) => {
    const [y, m] = s.split('-').slice(0, 2).map(Number);
    return { y, m };
  };
  const selectedYM = useMemo(() => parseYYYYMM(selectedMonth), [selectedMonth]);

  /** Cartões exibidos no painel: arquivados somem a partir do mês salvo, exceto se ainda há fatura/parcela neste mês; meses anteriores sempre mostram. */
  const cartoesNaLista = useMemo(() => {
    const addM = (ym: string, add: number) => {
      const [y, m] = ym.split('-').map(Number);
      const idx = y * 12 + (m - 1) + add;
      const ny = Math.floor(idx / 12);
      const nm = (idx % 12) + 1;
      return `${ny}-${String(nm).padStart(2, '0')}`;
    };
    const compraAfetaMes = (p: CompraCartao, ym: string) => {
      const start = p.startMonth?.slice(0, 7);
      if (!start) return false;
      const n = Math.max(1, p.parcelas || 1);
      for (let i = 0; i < n; i++) {
        if (addM(start, i) === ym) return true;
      }
      return false;
    };
    return (cartoes as CartaoCredito[]).filter((c) => {
      if (!c.arquivado) return true;
      const desde = c.arquivadoDesdeMes;
      if (!desde) return true;
      if (selectedMonth < desde) return true;
      const itens = invoiceItemsByCard[c.id] || [];
      if (itens.length > 0) return true;
      return (comprasCartao as CompraCartao[]).some(
        (p) => p.cardId === c.id && compraAfetaMes(p, selectedMonth)
      );
    });
  }, [cartoes, selectedMonth, invoiceItemsByCard, comprasCartao]);

  const cartoesParaNovaCompra = useMemo(
    () => (cartoes as CartaoCredito[]).filter((c) => !c.arquivado),
    [cartoes]
  );

  useEffect(() => {
    if (!selectedCardId) return;
    const c = (cartoes as CartaoCredito[]).find((x) => x.id === selectedCardId);
    if (c?.arquivado) setSelectedCardId(null);
  }, [cartoes, selectedCardId]);

  // Monitorar exclusão de transações de pagamento de fatura
  // OBS: fluxo antigo atualizava `comprasCartao` (doc único) e precisava reverter.
  // No modelo mensal (faturas/itens), o estorno deve acontecer marcando os itens do mês como não pagos.

  const getMonthlyDue = (d: Divida): number => {
    if (d.id.startsWith('card:')) {
      const cardId = d.id.replace('card:', '');
      const total = cardInvoiceTotalForSelectedMonth(cardId);
      const paid = cardInvoiceTotalPaidForSelectedMonth(cardId);
      return Math.max(0, total - paid);
    }
    return d.valorParcela || 0;
  };

  const purchaseInstallmentValue = (compra: CompraCartao, index: number): number => {
    const base = compra.valorParcela;
    const delta = Math.round(compra.valorTotal * 100) - Math.round(base * 100) * compra.parcelas;
    const isLast = index === compra.parcelas - 1;
    return base + (isLast ? delta / 100 : 0);
  };

  const getParcelaDoMes = (divida: Divida) => {
    if (divida.tipo !== 'parcelada') return null;
    
    // PRIORIDADE 1: Usar parcelaIndex diretamente do documento (mais confiável)
    if (divida.parcelaIndex !== undefined && divida.parcelaIndex >= 1) {
      return divida.parcelaIndex;
    }
    
    // PRIORIDADE 2: Se tem parcelaTotal, usar parcelaIndex se existir
    if (divida.parcelaTotal !== undefined && divida.parcelaIndex !== undefined) {
      return divida.parcelaIndex;
    }
    
    // FALLBACK: Calcular baseado em parcelasPagas (compatibilidade com dados antigos)
    const parcelaAtual = (divida.parcelasPagas || 0) + 1;
    if (parcelaAtual < 1 || parcelaAtual > divida.parcelas) return null;
    return parcelaAtual;
  };

  const getParcelaCompraDoMes = (compra: CompraCartao) => {
    const parcelaAtual = (compra.parcelasPagas || 0) + 1;
    if (parcelaAtual < 1 || parcelaAtual > compra.parcelas) return null;
    return parcelaAtual;
  };

    const getStatusCartao = (cardId: string) => {
    const itens = (invoiceItemsByCard[cardId] || []);
    if (itens.length === 0) {
      return { status: 'Sem parcelas este mês', cor: 'text-muted-foreground' };
    }
    
    const totalFatura = cardInvoiceTotalForSelectedMonth(cardId);
    const totalPago = cardInvoiceTotalPaidForSelectedMonth(cardId);

    if (totalPago >= totalFatura && totalFatura > 0) {
      return { status: '✓ Pago', cor: 'text-green-600' };
    } else if (totalPago > 0) {
      const percentual = Math.round((totalPago / totalFatura) * 100);
      return { status: `⏳ Pago Parcial (${percentual}%)`, cor: 'text-orange-600' };
    }
    
    return { status: '⏳ Pendente', cor: 'text-red-600' };
  };

  // Função para calcular percentual de progresso baseado em PARCELAS (parcelaIndex)
  const getPercentualProgresso = (divida: Divida): number => {
    // Para dívidas parceladas com parcelaIndex, usar parcelaIndex como base
    if (divida.tipo === 'parcelada' && divida.parcelaIndex !== undefined && divida.parcelaTotal !== undefined) {
      // Se está na parcela 8 de 12, significa que 7 parcelas já passaram (1-7)
      const parcelasJaPassaram = divida.parcelaIndex - 1;
      const totalParcelas = divida.parcelaTotal;
      return totalParcelas > 0 ? (parcelasJaPassaram / totalParcelas) * 100 : 0;
    }
    
    // Fallback: usar parcelasPagas se não tiver parcelaIndex
    if (divida.tipo === 'parcelada' && divida.parcelas > 1) {
      const parcelasPagas = divida.parcelasPagas || 0;
      const totalParcelas = divida.parcelas || 1;
      return totalParcelas > 0 ? (parcelasPagas / totalParcelas) * 100 : 0;
    }
    
    // Para dívidas à vista (tipo 'total'), usar valor
    const valorPago = divida.valorPago || 0;
    const valorTotal = divida.valorTotal || 0;
    return valorTotal > 0 ? (valorPago / valorTotal) * 100 : 0;
  };

  // Função para calcular valor restante baseado em parcelasPagas (não transações)
  const getValorRestante = (divida: Divida): number => {
    // Para dívidas parceladas com parcelaIndex, calcular baseado nas parcelas restantes
    if (divida.tipo === 'parcelada' && divida.parcelaIndex !== undefined && divida.parcelaTotal !== undefined) {
      const parcelaIndex = divida.parcelaIndex;
      const parcelaTotal = divida.parcelaTotal;
      const parcelasJaPassaram = parcelaIndex - 1; // Parcelas que já passaram (1 a parcelaIndex-1)
      const valorParcela = divida.valorParcela || (divida.valorTotal / parcelaTotal);
      
      // Calcular valor já "consumido" pelas parcelas que passaram
      const valorJaPassou = valorParcela * parcelasJaPassaram;
      
      // Valor restante = valor total - valor já passou
      const restante = divida.valorTotal - valorJaPassou;
      
      // Garantir que não seja negativo e considerar ajustes de centavos
      return Math.max(0, Math.round(restante * 100) / 100);
    }
    
    // Para dívidas parceladas sem parcelaIndex: usar parcelasPagas
    if (divida.tipo === 'parcelada' && divida.parcelas > 1) {
      const parcelasPagas = divida.parcelasPagas || 0;
      const totalParcelas = divida.parcelas || 1;
      const valorParcela = divida.valorParcela || (divida.valorTotal / totalParcelas);
      const valorPago = parcelasPagas * valorParcela;
      
      // Se todas as parcelas foram pagas, incluir ajuste de centavos
      let valorPagoTotal = valorPago;
      if (parcelasPagas >= totalParcelas) {
        const ajusteCentavos = Math.round(divida.valorTotal * 100) - Math.round(valorParcela * 100) * totalParcelas;
        valorPagoTotal = valorPago + ajusteCentavos / 100;
      }
      
      const restante = divida.valorTotal - valorPagoTotal;
      return Math.max(0, Math.round(restante * 100) / 100);
    }
    
    // Para dívidas à vista: usar valorPago
    return Math.max(0, divida.valorTotal - (divida.valorPago || 0));
  };

  const getStatusParcela = (divida: Divida) => {
    const valorPago = divida.valorPago || 0;
    const valorTotal = divida.valorTotal;
    const parcelasPagas = divida.parcelasPagas || 0;
    const totalParcelas = divida.parcelas || 1;
    
    if (divida.tipo === 'total') {
      if (valorPago === 0) return { status: 'Pendente', cor: 'text-red-600', bg: 'bg-red-50' };
      if (valorPago >= valorTotal) return { status: 'Pago', cor: 'text-green-600', bg: 'bg-green-50' };
      return { status: 'Pago Parcial', cor: 'text-orange-600', bg: 'bg-orange-50' };
    }
    
    // Para dívidas parceladas: comparar valorPago vs valorParcela (não usar transações)
    const valorParcela = divida.valorParcela || (valorTotal / totalParcelas);
    
    if (valorPago === 0) {
      return { status: 'Pendente', cor: 'text-red-600', bg: 'bg-red-50' };
    } else if (valorPago >= valorParcela) {
      return { status: 'Pago', cor: 'text-green-600', bg: 'bg-green-50' };
    } else {
      return { status: 'Pago Parcial', cor: 'text-orange-600', bg: 'bg-orange-50' };
    }
  };

  const getStatusCompra = (compra: CompraCartao) => {
    const valorPago = (compra as any).valorPago || 0;
    const valorTotal = compra.valorTotal;
    const parcelasPagas = (compra as any).parcelasPagas || 0;
    const totalParcelas = compra.parcelas || 1;
    
    if (totalParcelas === 1) {
      if (valorPago === 0) return { status: 'Pendente', cor: 'text-red-600', bg: 'bg-red-50' };
      if (valorPago >= valorTotal) return { status: 'Pago', cor: 'text-green-600', bg: 'bg-green-50' };
      return { status: 'Pago Parcial', cor: 'text-orange-600', bg: 'bg-orange-50' };
    }
    
    const [sy, sm] = compra.startMonth.split('-').map(Number);
    const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(sy, sm);
    const parcelaMes = idx >= 0 && idx < compra.parcelas ? purchaseInstallmentValue(compra, idx) : 0;
    const parcelaMesPaga = idx < (compra.parcelasPagas || 0) ? parcelaMes : 0;
    
    if (parcelaMesPaga >= parcelaMes && parcelaMes > 0) {
      return { status: 'Pago', cor: 'text-green-600', bg: 'bg-green-50' };
    } else if (parcelaMesPaga > 0 && parcelaMesPaga < parcelaMes) {
      return { status: 'Pago Parcial', cor: 'text-orange-600', bg: 'bg-orange-50' };
    } else {
      return { status: 'Pendente', cor: 'text-red-600', bg: 'bg-red-50' };
    }
  };

  const formatDateBR = (s: string) => {
    if (!s) return '';
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
  };
  
  const localDateFromYYYYMMDD = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  };

  const getInstallmentValue = (d: Divida, index: number): number => {
    if (d.tipo !== 'parcelada') return d.valorTotal;
    const base = d.valorParcela;
    const delta = Math.round(d.valorTotal * 100) - Math.round(base * 100) * d.parcelas;
    const isLast = index === d.parcelas - 1;
    return base + (isLast ? delta / 100 : 0);
  };

  const addMonths = (y: number, m1to12: number, add: number) => {
    const idx = ymToIndex(y, m1to12) + add;
    const ny = Math.floor(idx / 12);
    const nm = (idx % 12) + 1;
    return { y: ny, m: nm };
  };

  const getMonthlyPaid = (d: Divida): number => {
    if (d.pago) {
      const parcelaMes = getMonthlyDue(d);
      return parcelaMes;
    }
    
    // Para dívidas parceladas: usar parcelasPagas ao invés de transações
    if (d.tipo === 'parcelada') {
      const parcelasPagas = d.parcelasPagas || 0;
      const startYM = parseYYYYMMDDtoYM(d.dataVencimento);
      const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(startYM.y, startYM.m);
      if (idx < 0 || idx >= d.parcelas) return 0;
      
      // Se a parcela deste mês foi paga (idx < parcelasPagas), retornar valor da parcela
      if (idx < parcelasPagas) {
        const parcelaMes = getMonthlyDue(d);
        return parcelaMes;
      }
      
      return 0;
    }
    
    // Para dívidas à vista (tipo 'total'): usar valorPago diretamente
    const vencYM = parseYYYYMMDDtoYM(d.dataVencimento);
    if (vencYM.y === selectedYM.y && vencYM.m === selectedYM.m) {
      const valorPago = d.valorPago || 0;
      const valorDue = getMonthlyDue(d);
      // Se o valor pago é maior ou igual ao valor devido, retornar o valor devido
      if (valorPago >= valorDue) {
        return valorDue;
      }
      // Caso contrário, retornar o valor pago (pagamento parcial)
      return valorPago;
    }
    return 0;
  };

  const getMonthlyPaidCompra = (c: CompraCartao): number => {
    // Usar parcelasPagas ao invés de transações
    const parcelasPagas = c.parcelasPagas || 0;
    const totalParcelas = c.parcelas || 1;
    
    const [sy, sm] = c.startMonth.split('-').map(Number);
    const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(sy, sm);
    if (idx < 0 || idx >= totalParcelas) return 0;
    
    // Se a parcela deste mês foi paga (idx < parcelasPagas), retornar valor da parcela
    if (idx < parcelasPagas) {
      const parcelaMes = purchaseInstallmentValue(c, idx);
      return parcelaMes;
    }
    
    return 0;
  };

  const [anoSelecionado, mesSelecionado] = selectedMonth.split('-').map(Number);

  // Compras de cartão não são mais exibidas na lista de dívidas
  const { y: selY, m: selM } = selectedYM;

  const dividasFiltradas = dividas.filter((d) => {
    if (d.inativa) return false;
    
    // Se tem período, usar ele diretamente (nova estrutura)
    if (d.periodo) {
      return d.periodo === selectedMonth;
    }
    
    // Compatibilidade: lógica antiga para dívidas sem período
    const quitYM = getQuitYM(d);
    if (quitYM && ((quitYM.y < selY) || (quitYM.y === selY && quitYM.m < selM))) {
      return false;
    }

    if (d.tipo === 'parcelada') {
      const startYM = parseYYYYMMDDtoYM(d.dataVencimento);
      const idx = ymToIndex(selY, selM) - ymToIndex(startYM.y, startYM.m);
      return idx >= 0 && idx < d.parcelas;
    }

    const { y: y0, m: m0 } = parseYYYYMMDDtoYM(d.dataVencimento);
    return y0 === selY && m0 === selM;
  });

  // Deduplicação: agrupa por debtId ou características semânticas, mantém maior parcelaIndex
  const getGroupKey = (d: Divida): string => {
    if (d.debtId) {
      return `debtId:${d.debtId}-${d.periodo || 'sem-periodo'}`;
    }
    
    const descNormalizada = d.descricao.trim().toLowerCase();
    const valorTotalNormalizado = Math.round(d.valorTotal * 100);
    const parcelas = d.parcelas || 1;
    if (d.tipo === 'parcelada' && d.parcelaIndex !== undefined) {
      return `sem:${descNormalizada}-${valorTotalNormalizado}-${parcelas}-${d.periodo || 'sem-periodo'}`;
    }
    return `sem:${descNormalizada}-${valorTotalNormalizado}-${d.periodo || 'sem-periodo'}`;
  };
  
  const dividasPorGrupo = new Map<string, Divida[]>();
  dividasFiltradas.forEach((d) => {
    const chave = getGroupKey(d);
    if (!dividasPorGrupo.has(chave)) {
      dividasPorGrupo.set(chave, []);
    }
    dividasPorGrupo.get(chave)!.push(d);
  });
  
  const dividasUnicas = new Map<string, Divida>();
  dividasPorGrupo.forEach((grupo, chaveGrupo) => {
    if (grupo.length === 1) {
      dividasUnicas.set(chaveGrupo, grupo[0]);
      return;
    }
    grupo.sort((a, b) => {
      if (a.parcelaIndex !== undefined && b.parcelaIndex !== undefined) {
        const diff = b.parcelaIndex - a.parcelaIndex;
        if (diff !== 0) return diff;
      }
      const dataA = new Date(a.dataVencimento + 'T00:00:00').getTime();
      const dataB = new Date(b.dataVencimento + 'T00:00:00').getTime();
      return dataB - dataA;
    });
    dividasUnicas.set(chaveGrupo, grupo[0]);
  });
  
  const dividasFiltradasUnicas = Array.from(dividasUnicas.values());

  const allDividasForView: DividaView[] = dividasFiltradasUnicas.map((d) => {
    const original = new Date(d.dataVencimento + 'T00:00:00');
    const dia = original.getDate();
    const nova = new Date(anoSelecionado, mesSelecionado - 1, dia);
    return { ...d, dataVencimentoExibida: nova.toISOString().split('T')[0] };
  });

  const listDividasForMonth = allDividasForView.sort((a, b) => {
    const A = a.dataVencimentoExibida ?? a.dataVencimento;
    const B = b.dataVencimentoExibida ?? b.dataVencimento;
    return new Date(A).getTime() - new Date(B).getTime();
  });

  // Totais mensais usando utilitário compartilhado
  // Usar apenas as dívidas filtradas do mês selecionado (já filtradas por período)
  const { monthlyTotal, monthlyPaid, monthlyRemaining, monthlyCount } = calculateMonthlyTotals(
    dividasFiltradasUnicas,
    comprasCartao,
    cartoes,
    selectedMonth,
    transacoes
  );

  // Helpers para fatura do cartão
  const cardInvoiceTotalForSelectedMonth = (cardId: string): number => {
    return (comprasCartao as CompraCartao[])
      .filter(p => p.cardId === cardId)
      .reduce((sum, p) => {
        const [sy, sm] = p.startMonth.split('-').map(Number);
        const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(sy, sm);
        if (idx < 0 || idx >= p.parcelas) return sum;
        return sum + purchaseInstallmentValue(p, idx);
      }, 0);
  };

  const cardInvoiceTotalPaidForSelectedMonth = (cardId: string): number => {
    const itensMes = invoiceItemsByCard[cardId] || [];
    let legacyPaid = 0;
    const [ymY, ymM] = selectedMonth.split('-').map(Number);
    if (ymY < 2026 || (ymY === 2026 && ymM < 6)) {
      legacyPaid = itensMes.filter(i => i.pago).reduce((sum, i) => sum + (i.valor || 0), 0);
    }
    const transacoesPagas = (transacoes || []).filter((t: any) => 
      t.categoria === 'Cartão de Crédito' && 
      t.referenceCardId === cardId && 
      t.referencePeriod === selectedMonth
    );
    const newPaid = transacoesPagas.reduce((sum, t) => sum + (t.valor || 0), 0);
    return legacyPaid + newPaid;
  };



  // Calcular totais das dívidas
  // Para dívidas distribuídas por mês (com parcelaIndex), cada parcela tem valorTotal = valorParcela
  // Precisamos agrupar por dívida base e calcular o valorTotal completo
  const dividasAgrupadas = new Map<string, Divida[]>();
  
  dividas.forEach((d) => {
    // Se tem parcelaIndex, usar um ID base sem o índice da parcela
    if (d.parcelaIndex !== undefined && d.parcelaTotal !== undefined) {
      // Extrair ID base (remover apenas o último segmento que é o índice da parcela)
      // O ID tem formato: {divida-id}-{parcelaIndex}
      const partes = d.id.split('-');
      const baseId = partes.slice(0, -1).join('-'); // Remove apenas o último segmento
      if (!dividasAgrupadas.has(baseId)) {
        dividasAgrupadas.set(baseId, []);
      }
      dividasAgrupadas.get(baseId)!.push(d);
    } else {
      // Dívida não distribuída
      dividasAgrupadas.set(d.id, [d]);
    }
  });
  
  const totalDividasNormais = Array.from(dividasAgrupadas.values()).reduce((sum, grupo) => {
    const primeiraDivida = grupo[0];
    // Se é dívida distribuída, calcular valorTotal completo: parcelaTotal * valorParcela
    if (primeiraDivida.parcelaIndex !== undefined && primeiraDivida.parcelaTotal !== undefined) {
      const valorParcela = primeiraDivida.valorParcela || primeiraDivida.valorTotal;
      const parcelaTotal = primeiraDivida.parcelaTotal;
      return sum + (valorParcela * parcelaTotal);
    }
    // Se não é distribuída, usar valorTotal diretamente
    return sum + (primeiraDivida.valorTotal || 0);
  }, 0);
  
  const totalPagoNormais = Array.from(dividasAgrupadas.values()).reduce((sum, grupo) => {
    // Pegar a primeira dívida do grupo (representa a dívida completa)
    const primeiraDivida = grupo[0];
    
    // Para dívidas parceladas: calcular baseado em parcelasPagas
    if (primeiraDivida.tipo === 'parcelada' && primeiraDivida.parcelas > 1) {
      const parcelasPagas = primeiraDivida.parcelasPagas || 0;
      const valorParcela = primeiraDivida.valorParcela || (primeiraDivida.valorTotal / primeiraDivida.parcelas);
      const valorPago = parcelasPagas * valorParcela;
      
      // Se todas as parcelas foram pagas, incluir ajuste de centavos
      if (parcelasPagas >= primeiraDivida.parcelas) {
        const ajusteCentavos = Math.round(primeiraDivida.valorTotal * 100) - Math.round(valorParcela * 100) * primeiraDivida.parcelas;
        return sum + (valorPago + ajusteCentavos / 100);
      }
      
      return sum + valorPago;
    }
    
    // Para dívidas à vista: usar valorPago diretamente
    return sum + (primeiraDivida.valorPago || 0);
  }, 0);
  
  // Calcular totais das faturas dos cartões (somar TODAS as parcelas de TODAS as compras)
  const totalFaturasCartao = (comprasCartao || []).reduce((sum, compra) => {
    return sum + (compra.valorTotal || 0);
  }, 0);
  
  // Calcular total pago das compras de cartão baseado em parcelas pagas
  const totalPagoCartao = (transacoes || []).filter((t: any) => t.categoria === 'Cartão de Crédito').reduce((sum, t) => sum + (t.valor || 0), 0) + (comprasCartao || []).reduce((sum, c) => sum + ((c.parcelasPagas || 0) * (c.valorParcela || 0)), 0);
  
  // Totais combinados
  const totalDividas = totalDividasNormais + totalFaturasCartao;
  const totalPago = totalPagoNormais + totalPagoCartao;
  
  // Calcular total restante somando todos os restantes individuais
  // Para dívidas: usar getValorRestante de cada dívida agrupada (representando a dívida completa)
  const totalRestanteDividas = Array.from(dividasAgrupadas.values()).reduce((sum, grupo) => {
    const primeiraDivida = grupo[0];
    // Calcular restante individual exatamente como na tabela
    const restante = getValorRestante(primeiraDivida);
    return sum + restante;
  }, 0);
  
  // Para compras de cartão: calcular restante individual de cada compra
  const totalRestanteCartao = Math.max(0, totalFaturasCartao - totalPagoCartao);
  
  // Total restante = soma de todos os restantes individuais
  const totalRestante = totalRestanteDividas + totalRestanteCartao;

  // Dívidas próximas do vencimento (próximos 30 dias)
  const hoje = new Date();
  const proximoMes = new Date(hoje.getTime() + 30 * 24 * 60 * 60 * 1000);
  
  const dividasVencendoSoon = dividas.filter(divida => {
    const vencimento = localDateFromYYYYMMDD(divida.dataVencimento);
    return vencimento >= hoje && vencimento <= proximoMes && divida.valorPago < divida.valorTotal;
  });

  return (
    <div className="space-y-6">
      <Dialog open={isDialogOpen} onOpenChange={(o) => { setIsDialogOpen(o); if (!o) { try { setTimeout(() => window.scrollTo(0, scrollBeforeDialogRef.current || 0), 60); } catch {} } }}>
          <DialogTrigger asChild>
            <Button onClick={resetForm} className="hidden">
              <Plus className="h-4 w-4 mr-2" />
              Nova Dívida
            </Button>
          </DialogTrigger>
          <DialogContent 
            className={isMobile ? "max-h-[90vh] overflow-y-auto overscroll-contain" : ""}
            style={isMobile ? { maxHeight: '90vh', overflowY: 'scroll' } : {}}
          >
            <DialogHeader>
              <DialogTitle>
                {editingDivida ? 'Editar Dívida' : 'Nova Dívida'}
              </DialogTitle>
              <DialogDescription>
                {editingDivida 
                  ? 'Edite as informações da dívida selecionada.'
                  : 'Registre uma nova dívida para acompanhar.'
                }
              </DialogDescription>
            </DialogHeader>
            
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="descricao">Descrição</Label>
                <Input
                  id="descricao"
                  value={formData.descricao}
                  onChange={(e) => setFormData(prev => ({ ...prev, descricao: e.target.value }))}
                  placeholder="Ex: Financiamento, Empréstimo, Outros."
                  required
                />
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="tipo">Tipo</Label>
                  <Select 
                    value={formData.tipo} 
                    onValueChange={(value: 'parcelada' | 'total') => setFormData(prev => ({ ...prev, tipo: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="parcelada">Parcelada</SelectItem>
                      <SelectItem value="total">Valor Total</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="categoria">Categoria</Label>
                  <Select 
                    value={formData.categoria} 
                    onValueChange={(value) => setFormData(prev => ({ ...prev, categoria: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {categorias.map((cat) => (
                        <SelectItem key={cat.id} value={cat.nome}>
                          {cat.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="valorTotal">Valor Total</Label>
                  <Input
                    id="valorTotal"
                    type="number"
                    step="0.01"
                    value={formData.valorTotal}
                    onChange={(e) => setFormData(prev => ({ 
                      ...prev, 
                      valorTotal: e.target.value,
                      valorParcela: prev.tipo === 'parcelada' ? recomputeParcela(e.target.value, prev.parcelas) : prev.valorParcela
                    }))}
                    placeholder="0.00"
                    required
                  />
                </div>
              </div>
              
              {formData.tipo === 'parcelada' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="parcelas">Número de Parcelas</Label>
                    <Input
                      id="parcelas"
                      type="number"
                      min="1"
                      value={formData.parcelas}
                      onChange={(e) => setFormData(prev => ({ 
                        ...prev, 
                        parcelas: e.target.value,
                        valorParcela: recomputeParcela(prev.valorTotal, e.target.value)
                      }))}
                      placeholder="Ex: 12"
                      required
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="valorParcela">Valor da Parcela</Label>
                    <Input
                      id="valorParcela"
                      type="number"
                      step="0.01"
                      value={formData.valorParcela}
                      onChange={(e) => setFormData(prev => ({ 
                        ...prev, 
                        valorParcela: e.target.value,
                        valorTotal: prev.tipo === 'parcelada' ? recomputeTotal(e.target.value, prev.parcelas) : prev.valorTotal
                      }))}
                      placeholder="0.00"
                      required
                    />
                  </div>
                </div>
              )}
              
              <div className="space-y-2">
                <Label htmlFor="dataVencimento">Data de Vencimento</Label>
                <Input
                  id="dataVencimento"
                  type="date"
                  value={formData.dataVencimento}
                  onChange={(e) => setFormData(prev => ({ ...prev, dataVencimento: e.target.value }))}
                  required
                />
              </div>

              {/* Checkbox para dívida em andamento */}
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="emAndamento"
                  checked={formData.emAndamento}
                  onChange={(e) => setFormData(prev => ({ ...prev, emAndamento: e.target.checked }))}
                  className="rounded border-gray-300"
                />
                <Label htmlFor="emAndamento" className="text-sm font-medium">
                  Esta dívida já está em andamento
                </Label>
              </div>

              {/* Campos condicionais para dívida em andamento */}
              {formData.emAndamento && (
                <div className="space-y-4 p-4 bg-gray-50 rounded-lg">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="parcelaAtual">Parcela Atual</Label>
                      <Input
                        id="parcelaAtual"
                        type="number"
                        min="1"
                        max={formData.parcelas || 999}
                        value={formData.parcelaAtual}
                        onChange={(e) => setFormData(prev => ({ ...prev, parcelaAtual: e.target.value }))}
                        placeholder="Ex: 17"
                        required={formData.emAndamento}
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="dataUltimoPagamento">Data do Último Pagamento</Label>
                      <Input
                        id="dataUltimoPagamento"
                        type="date"
                        value={formData.dataUltimoPagamento}
                        onChange={(e) => setFormData(prev => ({ ...prev, dataUltimoPagamento: e.target.value }))}
                      />
                    </div>
                  </div>

                  {/* Resumo calculado */}
                  {formData.parcelaAtual && formData.valorParcela && (
                    <div className="p-3 dark:bg-blue-900/20 rounded-lg dark:border dark:border-blue-800">
                      <h4 className="text-sm font-medium mb-2">Resumo Calculado:</h4>
                      <div className="text-sm space-y-1">
                        <p>Parcelas pagas: {Math.max(0, parseInt(formData.parcelaAtual) - 1)}</p>
                        <p>Valor já pago: R$ {((parseInt(formData.parcelaAtual) - 1) * parseFloat(formData.valorParcela || '0')).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                        <p>Parcelas restantes: {parseInt(formData.parcelas || '0') - Math.max(0, parseInt(formData.parcelaAtual) - 1)}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
              
              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetForm} disabled={isSaving}>
                  Cancelar
                </Button>
              <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Salvando...' : editingDivida ? 'Salvar' : 'Criar'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

      {/* Dialog de pagamento */}
      <Dialog open={isPagamentoOpen} onOpenChange={(o) => { 
        // Impedir fechar o modal enquanto está salvando
        if (!o && isSaving) return;
        setIsPagamentoOpen(o); 
        if (!o) { try { setTimeout(() => window.scrollTo(0, scrollBeforeDialogRef.current || 0), 0); } catch {} } 
      }}>
          <DialogContent className="max-h-[90vh] overflow-y-auto overscroll-contain">
          <DialogHeader>
            <DialogTitle>Registrar Pagamento</DialogTitle>
            <DialogDescription>
              Registre um pagamento para: {dividaSelecionada?.descricao || compraSelecionada?.descricao}
            </DialogDescription>
          </DialogHeader>
          
          <form onSubmit={(e) => {
            e.preventDefault();
            if (isSavingRef.current || isSaving) return;
            const valor = parseFloat(valorPagamentoInput.replace(',', '.')) || 0;
            if (valor > 0) {
              processarPagamento(valor);
            }
          }} className="space-y-4">
            {/* Informações da parcela e referência */}
            <div className="rounded border p-3 bg-muted/20 text-sm flex flex-col gap-1">
              <div>
                <span className="text-muted-foreground">Referência: </span>
                <span className="font-medium">{selectedMonth.split('-').reverse().join('/')}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Valor da parcela: </span>
                <span className="font-medium">
                  {(() => {
                    if (dividaSelecionada) {
                      const valorParcelaMes = getMonthlyDue(dividaSelecionada as any);
                      return `R$ ${valorParcelaMes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
                    }
                    if (compraSelecionada) {
                      const [sy, sm] = (compraSelecionada.startMonth || selectedMonth).split('-').map(Number);
                      const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(sy, sm);
                      const valor = purchaseInstallmentValue(compraSelecionada as any, Math.max(0, Math.min((compraSelecionada.parcelas || 1) - 1, idx)));
                      return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
                    }
                    return '—';
                  })()}
                </span>
              </div>
            </div>
            <div className="rounded border p-3 bg-muted/30">
              <div className="text-sm mb-1">Caixa selecionado</div>
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">{(caixas.find((c: any) => c.id === caixaPagamento)?.nome) || '—'}</span>
                <span className="text-muted-foreground">Saldo: R$ {(() => {
                  const caixa = caixas.find((c: any) => c.id === caixaPagamento);
                  if (!caixa) return '0,00';
                  // Mesma lógica da página Caixas: initialByMonth propagado + (entradas - saídas) do mês
                  const ymToIndex = (y: number, m: number) => y * 12 + (m - 1);
                  const parseYM = (ym: string) => { const [yy, mm] = ym.split('-').map(Number); return { y: yy, m: mm }; };
                  const nextYM = (y: number, m: number) => { const nm = m === 12 ? 1 : m + 1; const ny = m === 12 ? y + 1 : y; return { y: ny, m: nm }; };
                  const monthlyTotalFor = (caixaId: string, y: number, m: number) => {
                    return (transacoes || [])
                      .filter((t: any) => t.caixaId === caixaId)
                      .filter((t: any) => { const d = new Date(t.data + 'T00:00:00'); return d.getFullYear() === y && d.getMonth() === (m - 1); })
                      .reduce((s: number, t: any) => s + (t.tipo === 'entrada' ? t.valor : -t.valor), 0);
                  };
                  const computeInitialForMonth = (cx: any, ym: string) => {
                    const init = cx.initialByMonth as Record<string, number> | undefined;
                    if (init && Object.prototype.hasOwnProperty.call(init, ym)) return (init as any)[ym] ?? 0;
                    if (!init) return 0;
                    const { y: ty, m: tm } = parseYM(ym);
                    let bestKey: string | null = null;
                    Object.keys(init).forEach(k => { const { y, m } = parseYM(k); if (ymToIndex(y, m) <= ymToIndex(ty, tm)) { if (bestKey === null) bestKey = k; else { const { y: by, m: bm } = parseYM(bestKey); if (ymToIndex(y, m) > ymToIndex(by, bm)) bestKey = k; } } });
                    if (!bestKey) return 0;
                    const { y: sy, m: sm } = parseYM(bestKey);
                    let current = (init as any)[bestKey] ?? 0;
                    let cy = sy, cm = sm;
                    while (!(cy === ty && cm === tm)) { current = current + monthlyTotalFor(cx.id, cy, cm); const n = nextYM(cy, cm); cy = n.y; cm = n.m; }
                    return current;
                  };
                  const [yy, mm] = selectedMonth.split('-').map(Number);
                  const initial = computeInitialForMonth(caixa, selectedMonth);
                  const totalMes = monthlyTotalFor(caixa.id, yy, mm);
                  const saldoFinalMes = initial + totalMes;
                  return saldoFinalMes.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
                })()}</span>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="valorPagamento">Valor do Pagamento</Label>
              <Input
                id="valorPagamento"
                name="valorPagamento"
                type="text"
                value={valorPagamentoInput}
                onChange={(e) => setValorPagamentoInput(e.target.value)}
                placeholder="0,00"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="dataPagamento">Data do pagamento</Label>
                <Input
                  id="dataPagamento"
                  type="date"
                  value={dataPagamento}
                  onChange={(e) => setDataPagamento(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="horaPagamento">Hora do pagamento</Label>
                <Input
                  id="horaPagamento"
                  type="time"
                  value={horaPagamento}
                  onChange={(e) => setHoraPagamento(e.target.value)}
                />
              </div>
            </div>
            {caixas && caixas.length > 0 && (
              <div className="space-y-2">
                <Label>Selecionar Caixa</Label>
                <select className="w-full border rounded h-9 px-2 bg-background" value={caixaPagamento || ''} onChange={(e) => setCaixaPagamento(e.target.value)}>
                  {caixas.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.nome}</option>
                  ))}
                </select>
              </div>
            )}
            
            <DialogFooter className="sm:justify-between items-center w-full mt-4">
              {(!compraSelecionada) ? (
                <div className="flex items-center space-x-2 mr-auto mb-4 sm:mb-0">
                  <input
                    type="checkbox"
                    id="quitarDivida"
                    checked={isQuitandoDivida}
                    onChange={(e) => setIsQuitandoDivida(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
                  />
                  <Label htmlFor="quitarDivida" className="font-medium cursor-pointer text-sm">Quitar Dívida</Label>
                </div>
              ) : <div />}
              <div className="flex space-x-2 w-full sm:w-auto justify-end">
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={() => { if (isSavingRef.current || isSaving) return; setIsPagamentoOpen(false); setDataPagamento(''); setHoraPagamento(''); }} 
                  disabled={isSaving || isSavingRef.current}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSaving || isSavingRef.current}>
                  {(isSaving || isSavingRef.current) ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Carregando...
                    </>
                  ) : 'Confirmar Pagamento'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cabeçalho compacto */}
      <div className="flex flex-col gap-3 pb-2 border-b mb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="h-6 w-6 text-primary" />
            <div>
              <h2 className="text-2xl font-bold">Dívidas e Cartões</h2>
              <p className="text-sm text-muted-foreground">Gerencie suas dívidas e cartões de crédito</p>
            </div>
          </div>
          
          {/* Controles - Desktop/Tablet */}
          <div className="hidden md:flex items-center gap-2">
            <Button 
              onClick={() => {
                resetForm();
                scrollBeforeDialogRef.current = window.scrollY;
                setIsDialogOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              Nova Dívida
            </Button>
            <Input 
              type="month" 
              value={selectedMonth} 
              onChange={(e) => setSelectedMonth(e.target.value)} 
              className="w-[180px]" 
            />
          </div>
        </div>
        
        {/* Controles - Mobile */}
        <div className="flex md:hidden items-center gap-2">
          <Button 
            onClick={() => {
              resetForm();
              scrollBeforeDialogRef.current = window.scrollY;
              setIsDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4 mr-2" />
            Nova Dívida
          </Button>
          <Input 
            type="month" 
            value={selectedMonth} 
            onChange={(e) => setSelectedMonth(e.target.value)} 
            className="w-[160px]" 
          />
        </div>
      </div>
      
      {/* Cards de resumo do mês selecionado */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Total do mês</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">
              R$ {monthlyTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Pago no mês</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              R$ {monthlyPaid.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Restante do mês</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">
              R$ {monthlyRemaining.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Com parcela no mês</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">
              {monthlyCount}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              dívida(s)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Totais gerais (sem filtro de mês) */}
      <Card className="mt-2">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Totais gerais</CardTitle>
          <CardDescription>Somatório de todas as dívidas</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
            <div>
              <div className="text-xs text-muted-foreground">Total das Dívidas</div>
              <div className="text-lg font-bold text-red-600">R$ {totalDividas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Total Pago</div>
              <div className="text-lg font-bold text-green-600">R$ {totalPago.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Restante a Pagar</div>
              <div className="text-lg font-bold text-orange-600">R$ {totalRestante.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Vencendo em 30 dias</div>
              <div className="text-lg font-bold text-yellow-600">{dividasVencendoSoon.length}</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Cartões de Crédito dentro de Dívidas */}
      <Card className="mt-4">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-sm">Cartões de Crédito</CardTitle>
            </div>
          </div>
          <div className="mt-2 flex flex-col gap-2 md:ml-auto md:flex-row md:mt-0">
              <Dialog open={isCardDialogOpen} onOpenChange={(o) => { setIsCardDialogOpen(o); if (!o) { try { setTimeout(() => window.scrollTo(0, scrollBeforeDialogRef.current || 0), 0); } catch {} } }}>
                <DialogTrigger asChild>
                  <Button size="sm" className="h-7 px-2 text-xs"><Plus className="h-3 w-3 mr-1" /> Novo Cartão</Button>
                </DialogTrigger>
                <DialogContent 
                  className={isMobile ? "max-h-[90vh] overflow-y-auto overscroll-contain" : ""}
                  style={isMobile ? { maxHeight: '90vh', overflowY: 'scroll' } : {}}
                >
                  <DialogHeader>
                    <DialogTitle>Novo Cartão</DialogTitle>
                    <DialogDescription>
                      Adicione um novo cartão de crédito para controle de dívidas.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleCreateCard} className="space-y-4">
                    <div className="space-y-2">
                      <Label>Nome</Label>
                      <Input value={cardName} onChange={(e) => setCardName(e.target.value)} required />
                    </div>
                    <div className="space-y-2">
                      <Label>Limite de Crédito (opcional)</Label>
                      <Input type="number" step="0.01" value={cardLimit} onChange={(e) => setCardLimit(e.target.value)} placeholder="0.00" />
                    </div>
                    <div className="space-y-2">
                      <Label>Dia de vencimento</Label>
                      <Input type="number" min="1" max="31" value={cardDueDay} onChange={(e) => setCardDueDay(e.target.value)} />
                    </div>
                    <DialogFooter>
                      <Button variant="outline" type="button" onClick={() => setIsCardDialogOpen(false)}>Cancelar</Button>
                      <Button type="submit" disabled={isSubmittingCreateCard}>{isSubmittingCreateCard ? 'Criando...' : 'Criar'}</Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>

              <Dialog open={isPurchaseDialogOpen} onOpenChange={(o) => { setIsPurchaseDialogOpen(o); if (!o) { try { setTimeout(() => window.scrollTo(0, scrollBeforeDialogRef.current || 0), 0); } catch {} } }}>
                <DialogTrigger asChild>
                  <Button size="sm" variant="secondary" className="h-7 px-2 text-xs"><Plus className="h-3 w-3 mr-1" /> Nova Compra</Button>
                </DialogTrigger>
                <DialogContent 
                  className={isMobile ? "max-h-[90vh] overflow-y-auto overscroll-contain" : ""}
                  style={isMobile ? { maxHeight: '90vh', overflowY: 'scroll' } : {}}
                >
                  <DialogHeader>
                    <DialogTitle>{editingPurchase ? 'Editar Compra' : 'Nova Compra no Cartão'}</DialogTitle>
                    <DialogDescription>
                      {editingPurchase ? 'Edite as informações da compra selecionada.' : 'Registre uma nova compra parcelada ou à vista no cartão selecionado.'}
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleUpsertPurchase} className="space-y-4">
                    <div className="space-y-2">
                      <Label>Cartão</Label>
                      <select className="w-full border rounded h-9 px-2 bg-background" value={selectedCardId || ''} onChange={(e) => setSelectedCardId(e.target.value)} required>
                        <option value="" disabled>Selecione</option>
                        {cartoesParaNovaCompra.map((c: CartaoCredito) => (
                          <option key={c.id} value={c.id}>{c.nome}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <Label>Descrição</Label>
                      <Input value={purchaseDesc} onChange={(e) => setPurchaseDesc(e.target.value)} required />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Valor Total</Label>
                        <Input type="number" step="0.01" value={purchaseValorTotal} onChange={(e) => { setPurchaseValorTotal(e.target.value); setPurchaseValorParcela(recomputeParcela(e.target.value, purchaseParcelas)); }} required />
                      </div>
                      <div className="space-y-2">
                        <Label>Parcelas</Label>
                        <Input type="number" min="1" value={purchaseParcelas} onChange={(e) => { setPurchaseParcelas(e.target.value); setPurchaseValorParcela(recomputeParcela(purchaseValorTotal, e.target.value)); }} required />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Valor da Parcela</Label>
                      <Input type="number" step="0.01" value={purchaseValorParcela} onChange={(e) => { setPurchaseValorParcela(e.target.value); setPurchaseValorTotal(recomputeTotal(e.target.value, purchaseParcelas)); }} required />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Começa a cobrar em (mês/ano)</Label>
                        <Input type="month" value={purchaseStartDate.slice(0,7)} onChange={(e) => setPurchaseStartDate(`${e.target.value}-01`)} required />
                      </div>
                      <div className="space-y-2">
                        <Label>Data da compra</Label>
                        <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
                      </div>
                    </div>

                    {/* Checkbox para compra em andamento */}
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="purchaseEmAndamento"
                        checked={purchaseEmAndamento}
                        onChange={(e) => setPurchaseEmAndamento(e.target.checked)}
                        className="rounded border-gray-300"
                      />
                      <Label htmlFor="purchaseEmAndamento" className="text-sm font-medium">
                        Esta compra já está em andamento
                      </Label>
                    </div>

                    {/* Campos condicionais para compra em andamento */}
                    {purchaseEmAndamento && (
                      <div className="space-y-4 p-4 bg-gray-50 rounded-lg">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label htmlFor="purchaseParcelasRestantes">Parcelas restantes</Label>
                            <Input
                              id="purchaseParcelasRestantes"
                              type="number"
                              min="0"
                              max={purchaseParcelas || 999}
                              value={purchaseParcelasRestantes}
                              onChange={(e) => setPurchaseParcelasRestantes(e.target.value)}
                              placeholder="Ex: 3"
                              required={purchaseEmAndamento}
                            />
                          </div>
                          
                          <div className="space-y-2">
                            <Label>Cobrar no sistema a partir</Label>
                            <div className="h-9 px-3 flex items-center rounded border bg-background text-sm">
                              {(() => {
                                const total = Math.max(1, parseInt(purchaseParcelas || '1'));
                                const rest = Math.max(0, Math.min(total, parseInt(purchaseParcelasRestantes || '0')));
                                const pagas = Math.max(0, total - rest);
                                const startYm = purchaseStartDate.slice(0, 7);
                                return addMonthsYYYYMM(startYm, pagas);
                              })()}
                            </div>
                          </div>
                        </div>

                        {/* Resumo calculado */}
                        {purchaseParcelasRestantes && purchaseValorParcela && purchaseParcelas && (
                          <div className="p-3 dark:bg-blue-900/20 rounded-lg dark:border dark:border-blue-800">
                            <h4 className="text-sm font-medium mb-2">Resumo Calculado:</h4>
                            <div className="text-sm space-y-1">
                              {(() => {
                                const total = Math.max(1, parseInt(purchaseParcelas || '1'));
                                const rest = Math.max(0, Math.min(total, parseInt(purchaseParcelasRestantes || '0')));
                                const pagas = Math.max(0, total - rest);
                                const vp = parseFloat(purchaseValorParcela || '0');
                                return (
                                  <>
                                    <p>Parcelas pagas: {pagas}</p>
                                    <p>Valor já pago (estimado): R$ {(pagas * vp).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                    <p>Parcelas restantes: {rest}</p>
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    <DialogFooter>
                      <Button variant="outline" type="button" onClick={() => {
                        setIsPurchaseDialogOpen(false);
                        setEditingPurchase(null);
                        setPurchaseDesc(''); setPurchaseValorTotal(''); setPurchaseParcelas('1'); setPurchaseValorParcela(''); 
                        setPurchaseStartDate(`${selectedMonth}-05`); setPurchaseDate(new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).split('/').reverse().join('-'));
                        setPurchaseEmAndamento(false); setPurchaseParcelasRestantes(''); setPurchaseDataUltimoPagamento('');
                      }}>Cancelar</Button>
                      <Button type="submit" disabled={isSubmittingPurchase}>
                        {isSubmittingPurchase ? (editingPurchase ? 'Salvando...' : 'Adicionando...') : (editingPurchase ? 'Salvar' : 'Adicionar')}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {cartoesNaLista.map((c: CartaoCredito) => {
              // Mês selecionado (competência)
              const [cy, cm] = selectedMonth.split('-').map(Number);

              // Modelo mensal (igual dívidas): itens da fatura do mês selecionado
              const itensDoMes = (invoiceItemsByCard[c.id] || []);
              const totalMes = itensDoMes.reduce((s, it) => s + (it.valor || 0), 0);
              const totalPendente = itensDoMes.filter((it) => !it.pago).reduce((s, it) => s + (it.valor || 0), 0);
              const statusCartao = getStatusCartao(c.id);
              return (
                <div key={c.id} className="border rounded p-3">
                  <div className="flex flex-col gap-2 md:gap-1">
                    {/* Linha principal: Nome + Fatura + Status */}
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CreditCard className="h-4 w-4" />
                        <span className="font-medium">{c.nome}</span>
                        {c.arquivado && (
                          <span className="text-xs rounded bg-muted px-1.5 py-0.5 text-muted-foreground">Arquivado</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-sm whitespace-nowrap">
                        <span>
                          Fatura do mês:{' '}
                          <span className="font-medium">
                            R$ {totalMes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          </span>
                          {cardInvoiceTotalPaidForSelectedMonth(c.id) > 0 && (
                            <span className="text-muted-foreground ml-1">
                              (Valor Pago: R$ {cardInvoiceTotalPaidForSelectedMonth(c.id).toLocaleString('pt-BR', { minimumFractionDigits: 2 })})
                            </span>
                          )}
                        </span>
                        <span className={`${statusCartao.cor} font-medium`}>{statusCartao.status}</span>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0 whitespace-nowrap">
                        <button 
                          title="Pagar Fatura" 
                          onClick={() => handlePagamentoCartao(c)} 
                          className="p-2 text-green-600 hover:text-green-700"
                        >
                          <DollarSign className="h-4 w-4" />
                        </button>
                        <button title="Editar" onClick={() => openEditCard(c)} className="p-2 text-muted-foreground hover:text-foreground">
                          <Edit className="h-4 w-4" />
                        </button>
                        {!c.arquivado && (
                          <button
                            title="Arquivar (mantém histórico nos meses anteriores)"
                            onClick={() => handleArquivarCard(c)}
                            className="p-2 text-amber-600 hover:text-amber-700"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        )}
                        <button title="Excluir definitivamente" onClick={() => handleDeleteCard(c.id)} className="p-2 text-red-600 hover:text-red-700">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    {/* Linha secundária: informações de vencimento e limite */}
                    <div className="mt-1 text-xs text-muted-foreground whitespace-normal">
                      <span>
                        Dia Vencimento:{" "}
                        <span className="text-foreground font-medium">{c.diaVencimento || "-"}</span>
                      </span>
                      {"\u00A0\u2022\u00A0"}
                      {typeof c.limite === 'number' && (() => {
                        const disp = Math.max(0, Number(c.limite) - totalMes);
                        return (
                          <>
                            <span>
                              Limite total:{" "}
                              <span className="text-foreground font-medium">
                                R$ {Number(c.limite).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                              </span>
                            </span>
                            {"\u00A0\u2022\u00A0"}
                            <span>
                              Disponível{" "}
                              <span className={`${disp > 0 ? "text-green-600" : "text-destructive"} font-medium`}>
                                R$ {disp.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                              </span>
                            </span>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  <button className="text-xs text-muted-foreground mt-2 underline" onClick={() => setExpandedCardId(expandedCardId === c.id ? null : c.id)}>
                    {expandedCardId === c.id ? 'Ocultar compras' : 'Ver compras'}
                  </button>
                  {expandedCardId === c.id && (
                    <div className="mt-3 space-y-2">
                      {itensDoMes.length === 0 ? (
                        <div className="text-muted-foreground text-sm text-center py-4">
                          <CreditCard className="h-8 w-8 mx-auto mb-2 opacity-50" />
                          <p>Sem compras registradas</p>
                        </div>
                      ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b">
                              <th className="text-left py-2 font-medium">Descrição</th>
                              <th className="text-left py-2 font-medium">Parcela</th>
                              <th className="text-left py-2 font-medium">Data de Compra</th>
                              <th className="text-left py-2 font-medium">Progresso</th>
                              <th className="text-left py-2 font-medium">Parcela do mês</th>
                              <th className="text-left py-2 font-medium">Valor Total</th>
                              <th className="text-left py-2 font-medium">Restante</th>
                              <th className="text-left py-2 font-medium">Ações</th>
                            </tr>
                          </thead>
                          <tbody>
                            {itensDoMes
                              .slice()
                              .sort((a, b) => (a.parcela || 0) - (b.parcela || 0))
                              .map((it) => {
                                const compra = (comprasCartao as CompraCartao[]).find((p) => p.id === it.purchaseId);
                                const parcelasTotais = it.parcelasTotais || compra?.parcelas || 1;
                                const valorTotal = (it as any).valorTotal ?? compra?.valorTotal ?? (it.valor || 0);
                                const progresso = parcelasTotais > 0 ? ((Math.max(1, it.parcela || 1) - 1) / parcelasTotais) * 100 : 0;
                                const restante = Math.max(0, (valorTotal || 0) - ((it.parcela || 1) - 1) * ((it as any).valorParcela ?? compra?.valorParcela ?? 0));

                                return (
                                  <tr key={it.id} className="border-b hover:bg-muted/50">
                                    <td className="py-3 font-medium">{it.descricao}</td>
                                    <td className="py-3">
                                      <Badge variant={parcelasTotais === 1 ? 'secondary' : 'default'}>
                                        {parcelasTotais === 1 ? 'Valor total' : `${it.parcela}/${parcelasTotais} parcelas`}
                                      </Badge>
                                    </td>
                                    <td className="py-3">
                                      <div className="flex items-center">
                                        <Calendar className="h-4 w-4 mr-1 text-muted-foreground" />
                                        {(() => {
                                          const dc = (it as any).dataCompra || compra?.dataCompra;
                                          if (!dc) return '-';
                                          return formatarDataBR(dc) || dc;
                                        })()}
                                      </div>
                                    </td>
                                    <td className="py-3">
                                      <div className="space-y-1 w-24">
                                        <Progress value={progresso} className="h-2" />
                                        <span className="text-xs text-muted-foreground">
                                          {progresso.toFixed(1)}%
                                        </span>
                                      </div>
                                    </td>
                                    <td className="py-3 font-medium">
                                      R$ {(it.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </td>
                                    <td className="py-3 font-medium">
                                      R$ {(valorTotal || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </td>
                                    <td className="py-3">
                                      <span className={`font-medium ${it.pago ? 'text-green-600' : 'text-red-600'}`}>
                                        R$ {restante.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                      </span>
                                    </td>
                                    <td className="py-3">
                                      <div className="flex items-center gap-1">
                                        <>
                                          {compra && (
                                            <button
                                              title="Editar compra"
                                              onClick={() => openEditPurchase(compra)}
                                              className="p-1 text-muted-foreground hover:text-foreground"
                                            >
                                              <Edit className="h-4 w-4" />
                                            </button>
                                          )}
                                          <button
                                            title="Excluir compra"
                                            onClick={() =>
                                              handleDeletePurchase(
                                                compra || {
                                                  id: it.purchaseId,
                                                  cardId: (it as any).cardId || c.id,
                                                  startMonth: (it as any).startMonth,
                                                  parcelas: it.parcelasTotais,
                                                }
                                              )
                                            }
                                            className="p-1 text-red-600 hover:text-red-700"
                                          >
                                            <Trash2 className="h-4 w-4" />
                                          </button>
                                        </>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                      )}
                    </div>
                  )}

                  {/* Visualização em cards para mobile (modelo mensal) */}
                  <div className="md:hidden space-y-3">
                    {itensDoMes
                      .sort((a, b) => (a.parcela || 0) - (b.parcela || 0))
                      .map((it) => (
                        <div key={it.id} className="border rounded-lg p-4 bg-card">
                          <div className="flex justify-between items-start mb-2">
                            <h3 className="text-lg font-bold">{it.descricao}</h3>
                            <span className="text-lg font-bold">
                              R$ {(it.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div className="mb-2">
                            <Badge variant={it.parcelasTotais === 1 ? 'secondary' : 'default'} className="text-xs">
                              {it.parcelasTotais === 1 ? 'Valor total' : `${it.parcela}/${it.parcelasTotais} parcelas`}
                            </Badge>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className={`text-sm font-medium ${it.pago ? 'text-green-600' : 'text-red-600'}`}>
                              {it.pago ? '✓ Pago' : '⏳ Pendente'}
                            </span>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Editar Cartão */}
      <Dialog open={isEditCardDialogOpen} onOpenChange={setIsEditCardDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto overscroll-contain">
          <DialogHeader>
            <DialogTitle>Editar Cartão</DialogTitle>
            <DialogDescription>
              Edite as informações do cartão de crédito selecionado.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEditCard} className="space-y-4">
            <div className="space-y-2">
              <Label>Nome</Label>
              <Input value={cardName} onChange={(e) => setCardName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Limite de Crédito (opcional)</Label>
              <Input type="number" step="0.01" value={cardLimit} onChange={(e) => setCardLimit(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Dia de vencimento</Label>
              <Input type="number" min="1" max="31" value={cardDueDay} onChange={(e) => setCardDueDay(e.target.value)} />
            </div>
            {editingCard?.arquivado && (
              <div className="flex items-center space-x-2 rounded-md border p-3 bg-muted/30">
                <input
                  type="checkbox"
                  id="reativarCard"
                  checked={reativarCard}
                  onChange={(e) => setReativarCard(e.target.checked)}
                  className="rounded border-gray-300"
                />
                <Label htmlFor="reativarCard" className="text-sm font-normal cursor-pointer">
                  Reativar cartão (voltar a usar em novas compras e na lista completa)
                </Label>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsEditCardDialogOpen(false)}>Cancelar</Button>
              <Button type="submit">Salvar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Editar Compra: unificado no mesmo modal de "Nova Compra" */}

      {/* Progresso geral */}
      <Card>
        <CardHeader>
          <CardTitle>Progresso Geral</CardTitle>
          <CardDescription>Percentual pago do total das dívidas</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {(() => {
              // Calcular progresso geral baseado em totais: (Total Pago) / (Total das Dívidas)
              // Total Pago = Total das Dívidas - Total Restante
              const totalPagoCalculado = totalDividas - totalRestante;
              const percentualGeral = totalDividas > 0 && isFinite(totalDividas) && isFinite(totalPagoCalculado) 
                ? (totalPagoCalculado / totalDividas) * 100 
                : 0;
              return (
                <>
                  <Progress value={Math.max(0, Math.min(100, percentualGeral))} />
                  <div className="flex justify-between text-sm text-muted-foreground">
                    <span>R$ {isFinite(totalPagoCalculado) ? totalPagoCalculado.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '0,00'} pago</span>
                    <span>{isFinite(percentualGeral) ? percentualGeral.toFixed(1) : '0,0'}%</span>
                  </div>
                </>
              );
            })()}
          </div>
        </CardContent>
      </Card>

      {/* Lista de dívidas */}
      <Card>
        <CardHeader>
          <CardTitle>Lista de Dívidas</CardTitle>
          <CardDescription>
            {listDividasForMonth.length} dívida(s) com vencimento em {selectedMonth.split('-').reverse().join('/')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Versão mobile - Lista de cards */}
          <div className="md:hidden space-y-3">
            {listDividasForMonth.map((divida) => {
              const percentualPago = getPercentualProgresso(divida);
              const restante = getValorRestante(divida);
              // Para dívidas distribuídas, só considerar quitada se TODAS as parcelas estão pagas (progresso = 100%)
              // Para outras dívidas, usar lógica normal
              const isQuitada = divida.parcelaIndex !== undefined && divida.parcelaTotal !== undefined
                ? percentualPago >= 100
                : divida.valorPago >= divida.valorTotal;
              const parcelaMes = getMonthlyDue(divida);
              const { status, cor, bg } = getStatusParcela(divida);
              
              return (
                <div key={divida.id} className={`border rounded-lg p-3 space-y-3 ${isQuitada ? 'opacity-60' : ''}`}>
                  <div className="flex justify-between items-start">
                    <div className="space-y-1 flex-1">
                      <p className="font-medium">{divida.descricao}</p>
                      <Badge variant={divida.tipo === 'parcelada' ? 'default' : 'secondary'} className="text-xs">
                        {divida.tipo === 'parcelada' 
                          ? (() => {
                              const parcelaDoMes = getParcelaDoMes(divida);
                              return parcelaDoMes ? `${parcelaDoMes}/${divida.parcelas} parcelas` : `Sem parcela este mês`;
                            })()
                          : 'Valor total'
                        }
                      </Badge>
                      <div className="flex items-center text-sm text-muted-foreground">
                        <Calendar className="h-4 w-4 mr-1" />
                        {new Date(((divida as any).dataVencimentoExibida ?? divida.dataVencimento) + 'T00:00:00').toLocaleDateString('pt-BR')}
                      </div>
                    </div>
                    
                    <div className="text-right space-y-1">
                      <p className="text-sm font-medium">
                        R$ {divida.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </p>
                      {parcelaMes > 0 && (
                        <div className={`text-xs ${bg} ${cor} px-2 py-1 rounded`}>
                          Mês: R$ {parcelaMes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </div>
                      )}
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-xs text-muted-foreground mb-1">
                        <span>{percentualPago.toFixed(1)}% pago</span>
                        <span className={restante > 0 ? 'text-red-600 font-medium' : 'text-green-600 font-medium'}>
                          Falta: R$ {restante.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </span>
                      </div>
                      <Progress value={percentualPago} className="h-2" />
                    </div>
                    
                    <div className="flex justify-between items-center">
                      <div className="flex items-center space-x-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handlePagamento(divida)}
                          className="text-green-600 hover:text-green-700"
                          title="Registrar Pagamento"
                        >
                          <DollarSign className="h-4 w-4" />
                        </Button>
                        <span className={`text-sm ${cor}`}>
                          {status}
                        </span>
                      </div>
                      
                      <div className="flex space-x-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEdit(divida)}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(divida)}
                        className="text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Versão desktop - Tabela */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">Status</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead>Parcela</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead>Progresso</TableHead>
                  <TableHead className="text-right">Parcela do mês</TableHead>
                  <TableHead className="text-right">Valor Total</TableHead>
                  <TableHead className="text-right">Restante</TableHead>
                  <TableHead className="w-32">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listDividasForMonth.map((divida) => {
                  const percentualPago = getPercentualProgresso(divida);
                  const restante = getValorRestante(divida);
                  // Para dívidas distribuídas, só considerar quitada se TODAS as parcelas estão pagas (progresso = 100%)
                  // Para outras dívidas, usar lógica normal
                  const isQuitada = divida.parcelaIndex !== undefined && divida.parcelaTotal !== undefined
                    ? percentualPago >= 100
                    : divida.valorPago >= divida.valorTotal;
                  const parcelaMes = getMonthlyDue(divida);
                  
                  return (
                    <TableRow key={divida.id} className={isQuitada ? 'opacity-60' : ''}>
                      <TableCell>
                        <div className="flex items-center justify-center">
                          {parcelaMes > 0 && (() => {
                            // Para dívidas parceladas: usar valorPago vs valorParcela (não transações)
                            const valorPago = divida.valorPago || 0;
                            const valorParcela = divida.valorParcela || (divida.valorTotal / (divida.parcelas || 1));
                            const estaPaga = valorPago >= valorParcela;
                            return (
                              <div className={estaPaga ? 'text-green-600' : 'text-red-600'}>
                                {estaPaga ? (
                                  <CheckCircle className="h-5 w-5" />
                                ) : (
                                  <Circle className="h-5 w-5" />
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">
                        {divida.descricao}
                      </TableCell>
                      <TableCell>
                        <Badge variant={divida.tipo === 'parcelada' ? 'default' : 'secondary'}>
                          {divida.tipo === 'parcelada' 
                            ? (() => {
                                const parcelaDoMes = getParcelaDoMes(divida);
                                return parcelaDoMes ? `${parcelaDoMes}/${divida.parcelas} parcelas` : `Sem parcela este mês`;
                              })()
                            : 'Valor total'
                          }
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center">
                          <Calendar className="h-4 w-4 mr-1 text-muted-foreground" />
                          {new Date(((divida as any).dataVencimentoExibida ?? divida.dataVencimento) + 'T00:00:00').toLocaleDateString('pt-BR')}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <Progress value={percentualPago} className="h-2" />
                          <span className="text-xs text-muted-foreground">
                            {percentualPago.toFixed(1)}%
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        R$ {parcelaMes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        R$ {divida.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <span className={restante > 0 ? 'text-red-600' : 'text-green-600'}>
                          R$ {restante.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex space-x-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handlePagamento(divida)}
                              className="text-green-600 hover:text-green-700"
                            title="Registrar Pagamento"
                            >
                              <DollarSign className="h-4 w-4" />
                            </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEdit(divida)}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(divida)}
                            className="text-red-600 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          
          {dividas.length === 0 && (
            <div className="text-center py-8">
              <CreditCard className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-medium mb-2">Nenhuma dívida cadastrada</h3>
              <p className="text-muted-foreground mb-4">
                Comece registrando suas dívidas para melhor controle financeiro.
              </p>
              <Button onClick={() => setIsDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Registrar primeira dívida
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      
      {/* Modal de confirmação de exclusão */}
      <Dialog open={!!dividaToDelete} onOpenChange={(open) => !open && setDividaToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir Dívida</DialogTitle>
            <DialogDescription>
              Você deseja excluir apenas a parcela deste mês ou a dívida completa (todas as parcelas)?
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 mt-4">
            <Button variant="outline" onClick={() => { if (dividaToDelete) executeDeleteDivida(dividaToDelete, true); setDividaToDelete(null); }}>
              Apenas deste mês
            </Button>
            <Button variant="destructive" onClick={() => { if (dividaToDelete) executeDeleteDivida(dividaToDelete, false); setDividaToDelete(null); }}>
              Excluir TODA a dívida
            </Button>
            <Button variant="ghost" onClick={() => setDividaToDelete(null)}>
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
