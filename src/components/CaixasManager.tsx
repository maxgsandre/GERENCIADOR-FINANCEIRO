import { useConfirm } from '../contexts/ConfirmContext';
import { toast } from 'sonner';
import React, { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Badge } from './ui/badge';
import { Separator } from './ui/separator';
import { Trash2, Plus, Edit, Wallet, PiggyBank, TrendingUp, Percent, DollarSign, CheckCircle, Circle, Calendar, Copy, Loader2, Archive, ArchiveRestore } from 'lucide-react';
import { descricaoDoRecebimento, receitaFoiRecebida } from '../utils/receitas';
import { ErroDeInvestimento, executarMovimentoInvestimento, planejarDesfazerAporte, planejarMovimentoInvestimento, planejarResgateTotal } from '../operacoes/investimento';
import type { CofrinhoMovimento } from '../services/firebaseService';
import { formatarDataBR, hojeEmBrasilia, horaEmBrasilia } from '../utils/datas';
import { arquivarCaixa, caixasArquivados, caixasDoMes, caixasParaLancar, primeiroCaixaAtivoId, reativarCaixa } from '../utils/caixasArquivados';
import { corPorSinal } from '../utils/formato';
import { computeCdiDetalhe, principalOf, type DetalheCdi } from '../utils/cofrinhoCalculations';
import { Caixa, Cofrinho, ReceitaPrevista, Transacao, useFinanceiro } from '../App';
import { useAuth } from '../contexts/AuthContext';
import { auth } from '../lib/firebase';

const tiposIcon = {
  conta_corrente: Wallet,
  poupanca: PiggyBank,
  carteira: Wallet,
  investimento: TrendingUp,
};

const tiposLabel = {
  conta_corrente: 'Conta Corrente',
  poupanca: 'Poupança',
  carteira: 'Carteira',
  investimento: 'Investimento',
};

/** Valor do Select para "não mexer em caixa". */
const SEM_CAIXA = '__sem_caixa__';
const gerarIdLocal = (): string =>
  typeof crypto !== 'undefined' && (crypto as any).randomUUID ? (crypto as any).randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function CaixasManager() {
  const confirm = useConfirm();
  const context = useFinanceiro();

  const { currentUser } = useAuth();

  const { 
    caixas, 
    setCaixas, 
    cofrinhos, 
    setCofrinhos, 
    receitasPrevistas, 
    saveReceitaPrevista, 
    deleteReceitaPrevista,
    saveCaixa,
    deleteCaixa,
    saveCofrinho,
    deleteCofrinho,
    setSelectedCaixaId,
    goToTab,
    transacoes,
    saveTransacao,
    deleteTransacao,
    cdiAnual,
    cdiAtualizadoEm,
    saveCdiAnual,
  } = context;

  // Mês selecionado para exibição
  // O mês vem do contexto, compartilhado com as outras telas.
  const { selectedMonth, setSelectedMonth } = context;
  
  // Estado para controlar último mês verificado para replicação
  const [lastCheckedMonth, setLastCheckedMonth] = useState<string>(selectedMonth);
  
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmittingCaixa, setIsSubmittingCaixa] = useState(false);
  const [isCofrinhoDialogOpen, setIsCofrinhoDialogOpen] = useState(false);
  const [isSubmittingCofrinho, setIsSubmittingCofrinho] = useState(false);
  const [isReceitaDialogOpen, setIsReceitaDialogOpen] = useState(false);
  const [isSubmittingReceita, setIsSubmittingReceita] = useState(false);
  const [editingCaixa, setEditingCaixa] = useState<Caixa | null>(null);
  const [editingCofrinho, setEditingCofrinho] = useState<Cofrinho | null>(null);
  const [cofrinhoMovimentos, setCofrinhoMovimentos] = useState<any[]>([]);
  const unsubscribeCofrinhoMovRef = useRef<null | (() => void)>(null);
  const [editingReceita, setEditingReceita] = useState<ReceitaPrevista | null>(null);
  const [isDuplicarReceitaDialogOpen, setIsDuplicarReceitaDialogOpen] = useState(false);
  const [mesOrigemReceita, setMesOrigemReceita] = useState('');
  const [isDuplicandoReceita, setIsDuplicandoReceita] = useState(false);
  const [formData, setFormData] = useState({
    nome: '',
    saldo: '',
    tipo: 'conta_corrente' as Caixa['tipo'],
  });
  const [cofrinhoFormData, setCofrinhoFormData] = useState({
    nome: '',
    tipo: 'cdi' as 'cdi' | 'manual',
    valorAplicado: '',
    dataAplicacao: hojeEmBrasilia(),
    percentualCDI: '',
    cor: '#10b981',
  });
  // Caixa de onde sai o valor aplicado num investimento novo.
  const [cofrinhoCaixaId, setCofrinhoCaixaId] = useState<string>(() => primeiroCaixaAtivoId(caixas) ?? SEM_CAIXA);
  const [receitaFormData, setReceitaFormData] = useState({
    descricao: '',
    valor: '',
    dataVencimento: '',
  });

  // Formatter consistente para 2 casas decimais em pt-BR
  const formatBR2 = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  // Helpers de mês (YYYY-MM) para cálculo de saldo mensal por caixa
  const ymToIndex = (y: number, m: number) => y * 12 + (m - 1);
  const parseYM = (ym: string) => {
    const [yy, mm] = ym.split('-').map(Number);
    return { y: yy, m: mm };
  };
  const nextYM = (y: number, m: number) => {
    const nm = m === 12 ? 1 : m + 1;
    const ny = m === 12 ? y + 1 : y;
    return { y: ny, m: nm };
  };
  const formatYM = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

  const monthlyTotalFor = (caixaId: string, y: number, m: number) => {
    return transacoes
      .filter(t => t.caixaId === caixaId)
      .filter(t => {
        const d = new Date(t.data + 'T00:00:00');
        return d.getFullYear() === y && d.getMonth() === (m - 1);
      })
      .reduce((s, t) => s + (t.tipo === 'entrada' ? t.valor : -t.valor), 0);
  };

  // Calcula valor inicial efetivo do mês: usa initialByMonth[mes] se existir, senão carrega do último mês conhecido somando os lançamentos mês a mês
  const computeInitialForMonth = (caixa: Caixa, ym: string) => {
    const init = (caixa as any).initialByMonth as Record<string, number> | undefined;
    if (init && Object.prototype.hasOwnProperty.call(init, ym)) {
      return (init as any)[ym] ?? 0;
    }
    const { y: ty, m: tm } = parseYM(ym);
    // Encontrar último mês com inicial definido anterior ao target
    let bestKey: string | null = null;
    if (init) {
      Object.keys(init).forEach(k => {
        const { y, m } = parseYM(k);
        if (ymToIndex(y, m) <= ymToIndex(ty, tm)) {
          if (bestKey === null) {
            bestKey = k;
          } else {
            const { y: by, m: bm } = parseYM(bestKey);
            if (ymToIndex(y, m) > ymToIndex(by, bm)) bestKey = k;
          }
        }
      });
    }
    if (!bestKey) return 0;
    const { y: sy, m: sm } = parseYM(bestKey);
    let currentInitial = (init as any)[bestKey] ?? 0;
    // Propagar até o mês alvo
    let cy = sy, cm = sm;
    while (!(cy === ty && cm === tm)) {
      const total = monthlyTotalFor(caixa.id, cy, cm);
      const n = nextYM(cy, cm);
      currentInitial = currentInitial + total;
      cy = n.y; cm = n.m;
    }
    return currentInitial;
  };
  const todayStr = hojeEmBrasilia();
  const computeManualRendimento = (cofrinho: Cofrinho) => {
    if (!cofrinho || cofrinho.tipo !== 'manual') return { rendimentoPercentual: 0, totalInvestido: 0 };
    // "Valor investido" = valor inicial aplicado (fixo, não soma aportes)
    const totalInvestido = cofrinho.valorAplicado || 0;
    if (totalInvestido === 0) return { rendimentoPercentual: 0, totalInvestido: 0 };
    // Rentabilidade = (valor atual - valor investido inicial) / valor investido inicial * 100
    // Exemplo: R$ 105 atual - R$ 100 inicial = R$ 5 / R$ 100 = 5%
    const rendimentoPercentual = ((cofrinho.saldo - totalInvestido) / totalInvestido) * 100;
    return { rendimentoPercentual, totalInvestido };
  };

  const computeCdiRendimento = (cofrinho: Cofrinho): DetalheCdi => {
    if (cofrinho.tipo === 'cdi') return computeCdiDetalhe(cofrinho, cdiAnual);
    const principal = principalOf(cofrinho);
    return { principal, rendimentoBruto: 0, totalIOF: 0, totalIR: 0, rendimentoLiquido: 0, saldoLiquido: cofrinho.saldo || 0 };
  };

  // CDI anual: editável aqui, guardado nas configurações do usuário.
  const [cdiTexto, setCdiTexto] = useState('');
  const [isSalvandoCdi, setIsSalvandoCdi] = useState(false);
  useEffect(() => {
    setCdiTexto(cdiAnual.toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
  }, [cdiAnual]);
  const salvarCdi = async () => {
    // Aceita "13,65" e "13.65": com vírgula, o ponto é separador de milhar.
    const bruto = cdiTexto.trim();
    const valor = Number(bruto.includes(',') ? bruto.replace(/\./g, '').replace(',', '.') : bruto);
    if (!Number.isFinite(valor) || valor <= 0 || valor > 100) {
      toast.error('Informe o CDI anual em %, por exemplo 13,65.');
      return;
    }
    if (Math.abs(valor - cdiAnual) < 0.0001 && cdiAtualizadoEm) return;
    setIsSalvandoCdi(true);
    try {
      await saveCdiAnual(valor);
      toast.success(`CDI atualizado para ${valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% a.a.`);
    } catch (e) {
      toast.error('Não foi possível salvar o CDI: ' + (e as Error).message);
    } finally {
      setIsSalvandoCdi(false);
    }
  };

  const elapsedLabel = (cofrinho: Cofrinho) => {
    // Para cofrinho manual, usar dataAplicacao se disponível, senão dataCriacao
    const baseDate = cofrinho.dataAplicacao || cofrinho.dataCriacao || todayStr;
    const ms = new Date(todayStr).getTime() - new Date(baseDate + 'T00:00:00').getTime();
    const days = Math.max(0, Math.floor(ms / 86400000));
    if (days < 30) return `${days} ${days === 1 ? 'dia' : 'dias'}`;
    const months = Math.floor(days / 30);
    return `${months} ${months === 1 ? 'mês' : 'meses'}`;
  };

  // Modal de Aporte
  const [isAporteOpen, setIsAporteOpen] = useState(false);
  const [cofrinhoAporte, setCofrinhoAporte] = useState<Cofrinho | null>(null);
  const [aporteData, setAporteData] = useState(hojeEmBrasilia());
  const [aporteHora, setAporteHora] = useState(horaEmBrasilia());
  const [aporteValor, setAporteValor] = useState('');
  const [aporteCaixaId, setAporteCaixaId] = useState<string>(SEM_CAIXA);
  const [isSalvandoAporte, setIsSalvandoAporte] = useState(false);
  const abrirAporte = (c: Cofrinho) => {
    setCofrinhoAporte(c);
    setAporteData(hojeEmBrasilia());
    setAporteHora(horaEmBrasilia());
    setAporteValor('');
    setAporteCaixaId(primeiroCaixaAtivoId(caixas) ?? SEM_CAIXA);
    setIsAporteOpen(true);
  };
  const gravadorDeInvestimento = {
    saveCofrinho,
    saveTransacao,
    saveCofrinhoMovimento: async (cofrinhoId: string, m: CofrinhoMovimento) => {
      if (!currentUser?.uid) return;
      const svc = await import('../services/firebaseService');
      await svc.saveCofrinhoMovimento(currentUser.uid, cofrinhoId, m);
    },
  };
  const confirmarAporte = async () => {
    if (!cofrinhoAporte || isSalvandoAporte) return;
    const valor = parseFloat(aporteValor.replace(',', '.'));
    if (!aporteData || isNaN(valor) || valor === 0) return;
    setIsSalvandoAporte(true);
    try {
      const plano = planejarMovimentoInvestimento(
        {
          cofrinho: cofrinhoAporte,
          valor,
          data: aporteData,
          hora: aporteHora,
          caixaId: aporteCaixaId === SEM_CAIXA ? null : aporteCaixaId,
        },
        { caixas, transacoes },
        gerarIdLocal
      );
      await executarMovimentoInvestimento(plano, gravadorDeInvestimento);
      setCofrinhos(prev => prev.map(c => c.id === plano.cofrinho.id ? plano.cofrinho : c));
      setIsAporteOpen(false);
      setCofrinhoAporte(null);
    } catch (erro) {
      toast.error(erro instanceof ErroDeInvestimento ? erro.message : 'Não foi possível salvar o movimento.');
    } finally {
      setIsSalvandoAporte(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingCaixa) return;
    
    if (!formData.nome || !formData.saldo) return;
    setIsSubmittingCaixa(true);

    // Novo comportamento: editar o valor define o valor inicial do mês selecionado
    const valorInicialMes = parseFloat(formData.saldo.replace(',', '.'));
    const caixaId = editingCaixa?.id || ((typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString());
    const caixaExistente = editingCaixa || { id: caixaId, nome: formData.nome, tipo: formData.tipo } as Caixa;
    const initialByMonth = { ...(caixaExistente.initialByMonth || {}) } as Record<string, number>;
    initialByMonth[selectedMonth] = valorInicialMes;

    const caixaAtualizada: Caixa = {
      ...caixaExistente,
      id: caixaId,
      nome: formData.nome,
      tipo: formData.tipo,
      initialByMonth,
    };

    await saveCaixa(caixaAtualizada);
    // Atualização otimista
    setCaixas(prev => {
      const index = prev.findIndex(c => c.id === caixaAtualizada.id);
      if (index >= 0) {
        const clone = [...prev];
        clone[index] = caixaAtualizada;
        return clone;
      }
      return [...prev, caixaAtualizada];
    });

    resetForm();
    setIsSubmittingCaixa(false);
  };

  const resetForm = () => {
    setFormData({ nome: '', saldo: '', tipo: 'conta_corrente' });
    setEditingCaixa(null);
    setIsDialogOpen(false);
  };

  const handleEdit = (caixa: Caixa) => {
    setEditingCaixa(caixa);
    // Pré-carregar com valor inicial do mês selecionado (ou 0 se ausente)
    const initialByMonth = caixa.initialByMonth || {};
    const saldoInicialMes = (initialByMonth as any)[selectedMonth] ?? '';
    setFormData({
      nome: caixa.nome,
      saldo: saldoInicialMes === '' ? '' : String(saldoInicialMes),
      tipo: caixa.tipo,
    });
    setIsDialogOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!(await confirm('Tem certeza que deseja excluir esta caixa?'))) return;
    await deleteCaixa(id);
    // Atualização otimista da UI
      setCaixas(prev => prev.filter(c => c.id !== id));
  };

  const nomeDoMes = (ym: string) => {
    const [a, m] = ym.split('-').map(Number);
    return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  };

  const handleArquivar = async (caixa: Caixa) => {
    const confirmado = await confirm({
      title: `Arquivar ${caixa.nome}?`,
      message:
        `A partir de ${nomeDoMes(selectedMonth)} o caixa some da lista, do Total em Caixas e das opções para lançar. ` +
        'Os meses anteriores continuam mostrando o caixa e o extrato. Você pode reativar quando quiser.',
      confirmText: 'Arquivar',
    });
    if (!confirmado) return;
    try {
      const atualizado = arquivarCaixa(caixa, selectedMonth);
      await saveCaixa(atualizado);
      setCaixas(prev => prev.map(c => (c.id === caixa.id ? atualizado : c)));
    } catch (_e) {
      toast.error('Não foi possível arquivar o caixa.');
    }
  };

  const handleReativar = async (caixa: Caixa) => {
    try {
      const atualizado = reativarCaixa(caixa);
      await saveCaixa(atualizado);
      setCaixas(prev => prev.map(c => (c.id === caixa.id ? atualizado : c)));
      toast.success(`${caixa.nome} reativado.`);
    } catch (_e) {
      toast.error('Não foi possível reativar o caixa.');
    }
  };

  // Funções para cofrinhos
  const handleCofrinhoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingCofrinho) return;
    
    if (!cofrinhoFormData.nome) return;
    if (cofrinhoFormData.tipo === 'cdi') {
      if (!cofrinhoFormData.valorAplicado || !cofrinhoFormData.dataAplicacao || !cofrinhoFormData.percentualCDI) return;
    } else {
      if (!cofrinhoFormData.valorAplicado) return;
    }

    // Aplicação que saiu de um caixa: valor e data ficam como estão, senão o
    // caixa e o investimento deixam de bater. Mudanças vão por Aporte.
    const travada = !!editingCofrinho?.transacaoAplicacaoId;
    const valorAplicado = travada
      ? editingCofrinho!.valorAplicado || 0
      : parseFloat(cofrinhoFormData.valorAplicado.replace(',', '.'));
    // Ao editar, os aportes já feitos continuam valendo (antes eram apagados).
    const aportesExistentes = editingCofrinho?.aportes || [];
    const novoCofrinho: Cofrinho = {
      id: editingCofrinho?.id || gerarIdLocal(),
      nome: cofrinhoFormData.nome,
      saldo: valorAplicado + aportesExistentes.reduce((s, a) => s + a.valor, 0),
      tipo: cofrinhoFormData.tipo,
      dataAplicacao: travada
        ? editingCofrinho!.dataAplicacao
        : cofrinhoFormData.dataAplicacao || hojeEmBrasilia(),
      valorAplicado,
      ...(editingCofrinho?.transacaoAplicacaoId ? { transacaoAplicacaoId: editingCofrinho.transacaoAplicacaoId } : {}),
      aportes: aportesExistentes,
      ...(cofrinhoFormData.tipo === 'cdi' && { percentualCDI: parseFloat(cofrinhoFormData.percentualCDI) }),
      rendimentoMensal: 0,
      dataCriacao: editingCofrinho?.dataCriacao || hojeEmBrasilia(),
      cor: cofrinhoFormData.cor,
    };

    // Investimento novo: o valor aplicado sai do caixa escolhido, como um aporte.
    let transacaoDaAplicacao: Transacao | undefined;
    if (!editingCofrinho && cofrinhoCaixaId !== SEM_CAIXA) {
      try {
        transacaoDaAplicacao = planejarMovimentoInvestimento(
          {
            cofrinho: { ...novoCofrinho, saldo: 0 },
            valor: valorAplicado,
            data: novoCofrinho.dataAplicacao || hojeEmBrasilia(),
            hora: horaEmBrasilia(),
            caixaId: cofrinhoCaixaId,
          },
          { caixas, transacoes },
          gerarIdLocal
        ).transacao;
      } catch (erro) {
        toast.error(erro instanceof ErroDeInvestimento ? erro.message : 'Não foi possível criar o investimento.');
        return;
      }
    }

    if (transacaoDaAplicacao) novoCofrinho.transacaoAplicacaoId = transacaoDaAplicacao.id;
    setIsSubmittingCofrinho(true);
    if (transacaoDaAplicacao) await saveTransacao(transacaoDaAplicacao);
    await saveCofrinho(novoCofrinho);
    setCofrinhos(prev => {
      const index = prev.findIndex(c => c.id === novoCofrinho.id);
      if (index >= 0) {
        const clone = [...prev];
        clone[index] = novoCofrinho;
        return clone;
      }
      return [...prev, novoCofrinho];
    });

    resetCofrinhoForm();
    setIsSubmittingCofrinho(false);
  };

  const resetCofrinhoForm = () => {
    setCofrinhoFormData({ nome: '', tipo: 'cdi', valorAplicado: '', dataAplicacao: hojeEmBrasilia(), percentualCDI: '', cor: '#10b981' });
    setCofrinhoCaixaId(primeiroCaixaAtivoId(caixas) ?? SEM_CAIXA);
    setEditingCofrinho(null);
    setIsCofrinhoDialogOpen(false);
  };

  const handleEditCofrinho = (cofrinho: Cofrinho) => {
    setEditingCofrinho(cofrinho);
    setCofrinhoFormData({
      nome: cofrinho.nome,
      tipo: cofrinho.tipo || 'cdi',
      valorAplicado: (cofrinho.valorAplicado ?? cofrinho.saldo).toString(),
      dataAplicacao: cofrinho.dataAplicacao || hojeEmBrasilia(),
      percentualCDI: (cofrinho.percentualCDI ?? '').toString(),
      cor: cofrinho.cor,
    });
    setIsCofrinhoDialogOpen(true);
  };

  // Assinar movimentos do cofrinho para o mês selecionado quando o modal estiver aberto
  useEffect(() => {
    (async () => {
      try {
        if (!isCofrinhoDialogOpen || !editingCofrinho) {
          if (unsubscribeCofrinhoMovRef.current) { unsubscribeCofrinhoMovRef.current(); unsubscribeCofrinhoMovRef.current = null; }
          setCofrinhoMovimentos([]);
          return;
        }
        const svc = await import('../services/firebaseService');
        if (unsubscribeCofrinhoMovRef.current) { unsubscribeCofrinhoMovRef.current(); }
        unsubscribeCofrinhoMovRef.current = (svc as any).subscribeCofrinhoMovimentos?.(currentUser?.uid, editingCofrinho.id, selectedMonth, setCofrinhoMovimentos) || null;
      } catch {}
    })();
    return () => { if (unsubscribeCofrinhoMovRef.current) { unsubscribeCofrinhoMovRef.current(); unsubscribeCofrinhoMovRef.current = null; } };
  }, [isCofrinhoDialogOpen, editingCofrinho, selectedMonth]);

  // Excluir com saldo pergunta para onde o dinheiro volta; sem isso ele sumia.
  const [cofrinhoExcluindo, setCofrinhoExcluindo] = useState<Cofrinho | null>(null);
  const [resgateCaixaId, setResgateCaixaId] = useState<string>(SEM_CAIXA);
  const [isExcluindoCofrinho, setIsExcluindoCofrinho] = useState(false);
  const saldoAtualDoCofrinho = (c: Cofrinho) => Math.round(computeCdiRendimento(c).saldoLiquido * 100) / 100;

  const excluirCofrinhoDeVez = async (id: string) => {
    await deleteCofrinho(id);
    setCofrinhos(prev => prev.filter(c => c.id !== id));
  };

  const handleDeleteCofrinho = async (id: string) => {
    const cofrinho = cofrinhos.find(c => c.id === id);
    if (!cofrinho) return;
    if (saldoAtualDoCofrinho(cofrinho) <= 0.005) {
      if (!(await confirm('Tem certeza que deseja excluir este cofrinho?'))) return;
      await excluirCofrinhoDeVez(id);
      return;
    }
    setResgateCaixaId(primeiroCaixaAtivoId(caixas) ?? SEM_CAIXA);
    setCofrinhoExcluindo(cofrinho);
  };

  const confirmarExclusaoCofrinho = async () => {
    if (!cofrinhoExcluindo || isExcluindoCofrinho) return;
    setIsExcluindoCofrinho(true);
    try {
      if (resgateCaixaId !== SEM_CAIXA) {
        const resgate = planejarResgateTotal(
          {
            cofrinho: cofrinhoExcluindo,
            valor: saldoAtualDoCofrinho(cofrinhoExcluindo),
            caixaId: resgateCaixaId,
            data: hojeEmBrasilia(),
            hora: horaEmBrasilia(),
          },
          caixas,
          gerarIdLocal
        );
        await saveTransacao(resgate);
      }
      await excluirCofrinhoDeVez(cofrinhoExcluindo.id);
      setCofrinhoExcluindo(null);
    } catch (erro) {
      toast.error(erro instanceof ErroDeInvestimento ? erro.message : 'Não foi possível excluir o investimento.');
    } finally {
      setIsExcluindoCofrinho(false);
    }
  };

  // Migração automática: adicionar periodo e diaVencimento a receitas antigas
  useEffect(() => {
    const receitasSemPeriodo = (receitasPrevistas as ReceitaPrevista[]).filter(r => {
      // Verificar se falta periodo ou diaVencimento
      if (!r.periodo || !r.diaVencimento) return true;
      // Verificar se periodo está no formato correto (YYYY-MM)
      if (!/^\d{4}-\d{2}$/.test(r.periodo)) return true;
      return false;
    });
    
    if (receitasSemPeriodo.length > 0) {
      // Usar Promise.all para migrar todas de uma vez
      const promessas = receitasSemPeriodo.map(async (receita) => {
        try {
          // Validar se tem dataVencimento
          if (!receita.dataVencimento) {
            console.warn('Receita sem dataVencimento');
            return;
          }
          
          const dataVenc = new Date(receita.dataVencimento + 'T00:00:00');
          
          // Validar se a data é válida
          if (isNaN(dataVenc.getTime())) {
            console.warn('Receita com dataVencimento inválida');
            return;
          }
          
          const periodoCalculado = `${dataVenc.getFullYear()}-${String(dataVenc.getMonth() + 1).padStart(2, '0')}`;
          const diaVencimentoCalculado = dataVenc.getDate();
          
          // Só atualizar se realmente precisa (evitar loops)
          if (receita.periodo !== periodoCalculado || receita.diaVencimento !== diaVencimentoCalculado) {
            const receitaMigrada: ReceitaPrevista = {
              ...receita,
              periodo: periodoCalculado,
              diaVencimento: diaVencimentoCalculado,
            };
            
            await saveReceitaPrevista(receitaMigrada);
          }
        } catch (_error) {
          console.error('Erro ao migrar receita');
        }
      });
      
      Promise.all(promessas).catch(console.error);
    }
  }, [receitasPrevistas, saveReceitaPrevista]);

  // Funções para receitas previstas
  const handleReceitaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingReceita) return;
    
    if (!receitaFormData.descricao || !receitaFormData.valor || !receitaFormData.dataVencimento) return;

    // CORREÇÃO: Calcular período a partir da data de vencimento, não do mês selecionado
    const dataVenc = new Date(receitaFormData.dataVencimento + 'T00:00:00');
    const diaVencimento = dataVenc.getDate();
    const periodoCalculado = `${dataVenc.getFullYear()}-${String(dataVenc.getMonth() + 1).padStart(2, '0')}`;
    
    const novaReceita: ReceitaPrevista = {
      id: editingReceita?.id || `${periodoCalculado}-${receitaFormData.descricao}-${Date.now()}`,
      descricao: receitaFormData.descricao,
      valor: parseFloat(receitaFormData.valor),
      recebido: editingReceita?.recebido || false,
      dataVencimento: receitaFormData.dataVencimento,
      periodo: periodoCalculado, // CORREÇÃO: Derivar do período da data de vencimento
      diaVencimento: diaVencimento,
      caixaId: editingReceita?.caixaId, // Preservar caixaId se existir
    };

    setIsSubmittingReceita(true);
    await saveReceitaPrevista(novaReceita);
    resetReceitaForm();
    setIsSubmittingReceita(false);
  };

  const resetReceitaForm = () => {
    // Quando criar nova receita, inicializar com dia 5 do mês selecionado
    const [ano, mes] = selectedMonth.split('-').map(Number);
    const dataPadrao = new Date(ano, mes - 1, 5).toISOString().split('T')[0];
    setReceitaFormData({ descricao: '', valor: '', dataVencimento: dataPadrao });
    setEditingReceita(null);
    setIsReceitaDialogOpen(false);
  };

  const handleEditReceita = (receita: ReceitaPrevista) => {
    setEditingReceita(receita);
    // Usar a data de vencimento da receita (já está no período correto)
    setReceitaFormData({
      descricao: receita.descricao,
      valor: receita.valor.toString(),
      dataVencimento: receita.dataVencimento,
    });
    setIsReceitaDialogOpen(true);
  };

  const handleDeleteReceita = async (receita: ReceitaPrevista) => {
    if (await confirm('Tem certeza que deseja excluir esta receita prevista?')) {
      await deleteReceitaPrevista(receita.id, receita.periodo);
    }
  };

  const [isReceitaPagamentoOpen, setIsReceitaPagamentoOpen] = useState(false);
  const [receitaSelecionada, setReceitaSelecionada] = useState<ReceitaPrevista | null>(null);
  const [caixaReceita, setCaixaReceita] = useState<string | null>(null);
  const [dataRecebimento, setDataRecebimento] = useState<string>('');
  const [horaRecebimento, setHoraRecebimento] = useState<string>('');
  const [isSavingReceitaPagamento, setIsSavingReceitaPagamento] = useState(false);

  const toggleReceitaRecebida = async (receita: ReceitaPrevista) => {
    if (!receita.recebido) {
      // Se está marcando como recebida, abrir modal para selecionar caixa
      setReceitaSelecionada(receita);
      setCaixaReceita(primeiroCaixaAtivoId(caixas));
      // Data/hora padrão: hoje, como nos outros fluxos (gastos/dividas)
      const agora = new Date();
      const hojeStr = hojeEmBrasilia(agora);
      const horaStr = horaEmBrasilia(agora);
      setDataRecebimento(hojeStr);
      setHoraRecebimento(horaStr);
      setIsReceitaPagamentoOpen(true);
    } else {
      // Não permitir desmarcar diretamente - deve excluir a transação
      toast.info('Para desmarcar esta receita, exclua a transação de entrada correspondente na aba Transações.');
    }
  };

  const confirmarReceitaPagamento = async () => {
    if (isSavingReceitaPagamento) return;
    setIsSavingReceitaPagamento(true);
    try {
      if (!receitaSelecionada || !caixaReceita) return;
      if (!currentUser?.uid) {
        toast.error('Usuário não autenticado. Faça login novamente.');
        return;
      }

      const caixaSelecionado = caixas.find(c => c.id === caixaReceita);
      if (!caixaSelecionado) return;

      // Criar transação de entrada usando a data/hora escolhidas
      const dataTransacao = dataRecebimento || hojeEmBrasilia();
      const horaTransacao = horaRecebimento || horaEmBrasilia();
      await saveTransacao({
        id: (typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID() : Date.now().toString(),
        caixaId: caixaReceita,
        tipo: 'entrada',
        valor: receitaSelecionada.valor,
        descricao: descricaoDoRecebimento(receitaSelecionada),
        categoria: 'Receitas',
        data: dataTransacao,
        hora: horaTransacao,
        receitaId: receitaSelecionada.id,
      });

      // Marcar receita como recebida e guardar o caixaId
      const receitaAtualizada = { ...receitaSelecionada, recebido: true, caixaId: caixaReceita };
      await saveReceitaPrevista(receitaAtualizada);

      // Fechar modal e limpar estados
      setIsReceitaPagamentoOpen(false);
      setReceitaSelecionada(null);
      setCaixaReceita(null);
      setDataRecebimento('');
      setHoraRecebimento('');
    } finally {
      setIsSavingReceitaPagamento(false);
    }
  };

  // Função para verificar e reverter receitas sem transação correspondente
  const verificarEReverterReceitas = () => {
    if (!transacoes || !Array.isArray(transacoes) || !receitasPrevistas || !Array.isArray(receitasPrevistas)) {
      return;
    }
    
    // Para cada receita marcada como recebida, verificar se tem transação correspondente
    (receitasPrevistas as ReceitaPrevista[]).forEach(receita => {
      if (receita.recebido) {
        if (!receitaFoiRecebida(receita, transacoes)) {
          reverterRecebimentoReceita(receita.id);
        }
      }
    });
  };

  // Função para reverter recebimento de receita
  const reverterRecebimentoReceita = async (receitaId: string) => {
    try {
      const receita = (receitasPrevistas as ReceitaPrevista[]).find(r => r.id === receitaId);
      if (!receita) return;

      // Criar objeto sem o campo caixaId (remover ao invés de undefined)
      const { caixaId: _caixaId, ...receitaSemCaixa } = receita;
      const receitaAtualizada: ReceitaPrevista = {
        ...receitaSemCaixa,
        recebido: false,
      };
      
      await saveReceitaPrevista(receitaAtualizada);
    } catch (error) {
      console.error('Erro ao reverter recebimento:', error);
    }
  };

  // Função para duplicar receitas de um mês para outro
  const handleDuplicarReceitas = async () => {
    if (!mesOrigemReceita || mesOrigemReceita === selectedMonth) {
      toast.info('Selecione um mês de origem diferente do mês atual');
      return;
    }
    
    if (!(await confirm(`Deseja duplicar todas as receitas previstas de ${mesOrigemReceita} para ${selectedMonth}? As receitas originais serão mantidas intactas e as novas virão sem marcação de recebidas.`))) {
      return;
    }
    
    setIsDuplicandoReceita(true);
    try {
      // Tentar obter o usuário de múltiplas fontes
      let user = currentUser || auth.currentUser;
      
      // Se ainda não tiver usuário, aguardar um pouco e tentar novamente
      if (!user?.uid) {
        await new Promise(resolve => setTimeout(resolve, 100));
        user = currentUser || auth.currentUser;
      }
      
      if (!user?.uid) {
        console.error('currentUser do useAuth:', currentUser);
        console.error('auth.currentUser:', auth.currentUser);
        throw new Error('Usuário não autenticado. Por favor, faça login novamente.');
      }
      
      const svc = await import('../services/firebaseService');
      await (svc as any).duplicateReceitasFromPeriod(user.uid, mesOrigemReceita, selectedMonth);
      
      toast.success(`Receitas previstas duplicadas com sucesso de ${mesOrigemReceita} para ${selectedMonth}!`);
      setIsDuplicarReceitaDialogOpen(false);
      setMesOrigemReceita('');
    } catch (error: any) {
      console.error('Erro ao duplicar receitas:', error);
      toast.error(`Erro ao duplicar receitas previstas: ${error?.message || 'Erro desconhecido'}`);
    } finally {
      setIsDuplicandoReceita(false);
    }
  };

  // Monitora mudanças nas transações para verificar consistência
  useEffect(() => {
    // Aguardar as operações de gravação para evitar falso positivo
    const timeoutId = setTimeout(() => {
      verificarEReverterReceitas();
    }, 1200);
    
    return () => {
      clearTimeout(timeoutId);
    };
  }, [transacoes, receitasPrevistas]); // Executa quando transacoes ou receitasPrevistas mudam

  // Mês/ano selecionados (usar antes dos cálculos)
  const [anoSelecionado, mesSelecionado] = selectedMonth.split('-').map(Number);

  // Total Geral: soma do saldo final do mês de cada caixa + saldo líquido/atual de cada cofrinho
  // Caixas arquivados somem do mês em que foram arquivados em diante.
  const caixasVisiveis = caixasDoMes(caixas, selectedMonth, transacoes);
  const listaArquivados = caixasArquivados(caixas);
  const totalCaixasMes = caixasVisiveis.reduce((sum, caixa) => {
    const valorInicial = computeInitialForMonth(caixa, selectedMonth);
    const totalMes = monthlyTotalFor(caixa.id, anoSelecionado, mesSelecionado);
    return sum + (valorInicial + totalMes);
  }, 0);
  const totalCofrinhos = cofrinhos.reduce((sum, cofrinho) => {
    const valor = cofrinho.tipo === 'cdi' ? computeCdiRendimento(cofrinho).saldoLiquido : (cofrinho.saldo || 0);
    return sum + valor;
  }, 0);
  const totalGeral = totalCaixasMes + totalCofrinhos;
  
  // Replicação idempotente de receitas ao mudar de mês (usa meta no Firestore)
  useEffect(() => {
    if (selectedMonth === lastCheckedMonth) return;
    (async () => {
      try {
        const uid = currentUser?.uid;
        if (!uid) {
          // Tentativa de obter uid via window (fallback)
        }
        // Chamar serviço para replicar somente se necessário
        if ((window as any)?.firebaseService?.replicateReceitasIfNeeded) {
          await (window as any).firebaseService.replicateReceitasIfNeeded(uid, selectedMonth);
        } else if ((require as any)) {
          // Import dinâmico para evitar circular
          const svc = await import('../services/firebaseService');
          (svc as any).replicateReceitasIfNeeded && currentUser?.uid && await (svc as any).replicateReceitasIfNeeded(currentUser.uid, selectedMonth);
        }
      } catch (_e) {
        // silencioso
      } finally {
        setLastCheckedMonth(selectedMonth);
      }
    })();
  }, [selectedMonth, lastCheckedMonth]);
  
  // Filtrar receitas apenas do mês selecionado
  const receitasDoMes = (receitasPrevistas as ReceitaPrevista[]).filter(r => {
    // Se não tem período, calcular a partir da dataVencimento
    if (!r.periodo) {
      if (!r.dataVencimento) {
        console.warn('Receita sem periodo e sem dataVencimento');
        return false;
      }
      try {
        const dataVenc = new Date(r.dataVencimento + 'T00:00:00');
        if (isNaN(dataVenc.getTime())) {
          console.warn('Receita com dataVencimento inválida');
          return false;
        }
        const periodoReceita = `${dataVenc.getFullYear()}-${String(dataVenc.getMonth() + 1).padStart(2, '0')}`;
        return periodoReceita === selectedMonth;
      } catch (_e) {
        console.error('Erro ao processar receita');
        return false;
      }
    }
    
    // Normalizar comparação de período (garantir formato YYYY-MM)
    const periodoNormalizado = typeof r.periodo === 'string' ? r.periodo.trim() : String(r.periodo);
    const selectedMonthNormalizado = selectedMonth.trim();
    
    return periodoNormalizado === selectedMonthNormalizado;
  });
  
  // Transações do mês selecionado: é delas que sai o "recebido no mês" de cada receita
  const transacoesDoMesSelecionado = (transacoes || []).filter(t => {
    const d = new Date(t.data + 'T00:00:00');
    return d.getFullYear() === anoSelecionado && d.getMonth() === (mesSelecionado - 1);
  });
  
  // Mapear receitas com data de vencimento (já está no período correto)
  const receitasComDataAjustada = receitasDoMes.map(receita => {
    try {
      return {
        ...receita,
        dataVencimentoAjustada: receita.dataVencimento || '',
        // Recebido no mês é derivado das transações do mês
        recebidoNoMes: receitaFoiRecebida(receita, transacoesDoMesSelecionado)
      } as any;
    } catch (e) {
      console.error('Erro ao mapear receita:', receita.id, e);
      return null;
    }
  }).filter((r): r is any => r !== null);

  // Logs de debug removidos
  
  const totalReceitasPrevistas = receitasDoMes.reduce((sum, receita) => sum + receita.valor, 0);
  const totalReceitasRecebidas = receitasComDataAjustada.filter((r: any) => r.recebidoNoMes).reduce((sum: number, receita: any) => sum + receita.valor, 0);
  const totalReceitasAReceber = Math.max(0, totalReceitasPrevistas - totalReceitasRecebidas);

  // Ordenar por data de vencimento (mais próxima primeiro)
  const receitasOrdenadas = [...receitasComDataAjustada].sort((a: any, b: any) => {
    const da = new Date((a.dataVencimentoAjustada || a.dataVencimento) + 'T00:00:00').getTime();
    const db = new Date((b.dataVencimentoAjustada || b.dataVencimento) + 'T00:00:00').getTime();
    return da - db;
  });

  return (
    <div className="space-y-6">
      {/* Dialog de caixa (compartilhado) */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => resetForm()} className="hidden">
              <Plus className="h-4 w-4 mr-2" />
              Nova Caixa
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {editingCaixa ? 'Editar Caixa' : 'Nova Caixa'}
              </DialogTitle>
              <DialogDescription>
                {editingCaixa 
                  ? 'Edite as informações da caixa selecionada.'
                  : 'Adicione uma nova caixa para organizar seus recursos financeiros.'
                }
              </DialogDescription>
            </DialogHeader>
            
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="nome">Nome da Caixa</Label>
                <Input
                  id="nome"
                  value={formData.nome}
                  onChange={(e) => setFormData(prev => ({ ...prev, nome: e.target.value }))}
                  placeholder="Ex: Conta Corrente, Carteira, etc."
                  required
                />
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="saldo">Valor inicial do mês ({selectedMonth})</Label>
                <Input
                  id="saldo"
                  type="number"
                  step="0.01"
                  value={formData.saldo}
                  onChange={(e) => setFormData(prev => ({ ...prev, saldo: e.target.value }))}
                  placeholder="0.00"
                  required
                />
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="tipo">Tipo</Label>
                <Select 
                  value={formData.tipo} 
                  onValueChange={(value: Caixa['tipo']) => setFormData(prev => ({ ...prev, tipo: value }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="conta_corrente">Conta Corrente</SelectItem>
                    <SelectItem value="poupanca">Poupança</SelectItem>
                    <SelectItem value="carteira">Carteira</SelectItem>
                    <SelectItem value="investimento">Investimento</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              
              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmittingCaixa}>
                  {isSubmittingCaixa ? 'Salvando...' : (editingCaixa ? 'Salvar' : 'Criar')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

      {/* Cabeçalho compacto */}
      <div className="flex flex-col gap-3 pb-2 border-b">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="h-6 w-6 text-primary" />
            <div>
              <h2 className="text-2xl font-bold">Gestão de Caixas</h2>
              <p className="text-sm text-muted-foreground">Gerencie suas contas, carteiras e investimentos</p>
            </div>
          </div>
          
          {/* Controles - Desktop/Tablet */}
          <div className="hidden md:flex items-center gap-2">
            <Button onClick={() => { resetForm(); setIsDialogOpen(true); }}>
              <Plus className="h-4 w-4 mr-2" />
              Nova Caixa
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
          <Button onClick={() => { resetForm(); setIsDialogOpen(true); }}>
            <Plus className="h-4 w-4 mr-2" />
            Nova Caixa
          </Button>
          <Input 
            type="month" 
            value={selectedMonth} 
            onChange={(e) => setSelectedMonth(e.target.value)} 
            className="w-[160px]" 
          />
        </div>
      </div>

      {/* Card com total geral */}
      <Card>
        <CardHeader>
          <CardTitle>Total Geral</CardTitle>
          <CardDescription>Saldo final dos caixas no mês + cofrinhos</CardDescription>
        </CardHeader>
        <CardContent>
          <div className={`text-3xl font-bold ${corPorSinal(totalGeral)}`}>
            R$ {formatBR2.format(totalGeral)}
          </div>
        </CardContent>
      </Card>

      {/* Lista de caixas */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
        {caixasVisiveis.map((caixa) => {
          const IconComponent = tiposIcon[caixa.tipo];
          // Cálculo do saldo final do mês selecionado: valor inicial do mês + soma de lançamentos do mês
          const valorInicial = computeInitialForMonth(caixa, selectedMonth);
          const [ano, mes] = selectedMonth.split('-').map(Number);
          const totalMes = monthlyTotalFor(caixa.id, ano, mes);
          const saldoFinalMes = valorInicial + totalMes;
          
          return (
            <Card key={caixa.id} className="relative">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <IconComponent className="h-5 w-5 text-muted-foreground" />
                    <CardTitle className="text-lg">{caixa.nome}</CardTitle>
                    {caixa.arquivado && (
                      <span className="text-xs rounded bg-muted px-1.5 py-0.5 text-muted-foreground">Arquivado</span>
                    )}
                  </div>
                  <Badge variant="secondary">
                    {tiposLabel[caixa.tipo]}
                  </Badge>
                </div>
              </CardHeader>
              
              <CardContent>
                <div className="space-y-4">
                  <div>
                    <p className="text-sm text-muted-foreground">Saldo inicial ({selectedMonth})</p>
                    <p className="text-lg font-medium">R$ {formatBR2.format(valorInicial)}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Lançamentos do mês</p>
                    <p className={`text-lg font-medium ${totalMes >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                      {totalMes >= 0 ? '+' : ''}R$ {formatBR2.format(Math.abs(totalMes))}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Saldo final ({selectedMonth})</p>
                    <p className={`text-2xl font-bold ${saldoFinalMes >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                      R$ {formatBR2.format(saldoFinalMes)}
                    </p>
                  </div>
                  <div className="flex space-x-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleEdit(caixa)}
                      className="flex-1"
                    >
                      <Edit className="h-4 w-4 md:mr-1" />
                      <span className="hidden md:inline">Editar</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setSelectedCaixaId(caixa.id); goToTab('transacoes'); }}
                      className="flex-1"
                    >
                      Extrato
                    </Button>
                    {caixa.arquivado ? (
                      <Button
                        variant="outline"
                        size="sm"
                        title="Reativar"
                        onClick={() => handleReativar(caixa)}
                      >
                        <ArchiveRestore className="h-4 w-4" />
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        title="Arquivar (mantém o histórico nos meses anteriores)"
                        onClick={() => handleArquivar(caixa)}
                        className="text-amber-600 hover:text-amber-700"
                      >
                        <Archive className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDelete(caixa.id)}
                      className="text-red-600 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {listaArquivados.some(c => !caixasVisiveis.includes(c)) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Caixas arquivados</CardTitle>
            <CardDescription>Não aparecem neste mês. O histórico continua nos meses anteriores ao arquivamento.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {listaArquivados
              .filter(c => !caixasVisiveis.includes(c))
              .map(c => (
                <div key={c.id} className="flex items-center justify-between gap-2 border rounded px-3 py-2">
                  <div className="text-sm">
                    <span className="font-medium">{c.nome}</span>
                    {c.arquivadoDesdeMes && (
                      <span className="text-muted-foreground"> · arquivado desde {nomeDoMes(c.arquivadoDesdeMes)}</span>
                    )}
                  </div>
                  <Button variant="outline" size="sm" onClick={() => handleReativar(c)}>
                    <ArchiveRestore className="h-4 w-4 mr-1" />
                    Reativar
                  </Button>
                </div>
              ))}
          </CardContent>
        </Card>
      )}

      {caixas.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-8">
            <Wallet className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">Nenhuma caixa cadastrada</h3>
            <p className="text-muted-foreground text-center mb-4">
              Comece criando sua primeira caixa para organizar seus recursos financeiros.
            </p>
            <Button onClick={() => setIsDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Criar primeira caixa
            </Button>
          </CardContent>
        </Card>
      )}

      <Separator className="my-8" />

      {/* Seção de Receitas Previstas (movida para baixo dos caixas) */}
      <Card>
        <CardHeader>
          <div className="flex justify-between items-center">
            <div>
              <CardTitle className="flex items-center">
                <DollarSign className="h-5 w-5 mr-2" />
                Receitas Previstas
              </CardTitle>
              <CardDescription>Gerencie seus recebimentos mensais</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button 
                variant="outline" 
                onClick={() => setIsDuplicarReceitaDialogOpen(true)}
                title="Duplicar receitas de outro mês"
              >
                <Copy className="h-4 w-4" />
              </Button>
              <Dialog open={isReceitaDialogOpen} onOpenChange={setIsReceitaDialogOpen}>
                <DialogTrigger asChild>
                  <Button onClick={() => resetReceitaForm()}>
                    <Plus className="h-4 w-4 mr-2" />
                    Nova Receita
                  </Button>
                </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {editingReceita ? 'Editar Receita' : 'Nova Receita Prevista'}
                  </DialogTitle>
                  <DialogDescription>
                    {editingReceita 
                      ? 'Edite as informações da receita selecionada.'
                      : 'Adicione uma nova receita prevista para controle de recebimentos.'}
                  </DialogDescription>
                </DialogHeader>
                
                <form onSubmit={handleReceitaSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="descricao-receita">Descrição</Label>
                    <Input
                      id="descricao-receita"
                      value={receitaFormData.descricao}
                      onChange={(e) => setReceitaFormData(prev => ({ ...prev, descricao: e.target.value }))}
                      placeholder="Ex: Salário Principal, Freelance, etc."
                      required
                    />
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="valor-receita">Valor</Label>
                      <Input
                        id="valor-receita"
                        type="number"
                        step="0.01"
                        value={receitaFormData.valor}
                        onChange={(e) => setReceitaFormData(prev => ({ ...prev, valor: e.target.value }))}
                        placeholder="0.00"
                        required
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="data-vencimento">Data de Vencimento</Label>
                      <Input
                        id="data-vencimento"
                        type="date"
                        value={receitaFormData.dataVencimento}
                        onChange={(e) => setReceitaFormData(prev => ({ ...prev, dataVencimento: e.target.value }))}
                        required
                      />
                    </div>
                  </div>
                  
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={resetReceitaForm}>
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={isSubmittingReceita}>
                      {isSubmittingReceita ? 'Salvando...' : (editingReceita ? 'Salvar' : 'Criar')}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
            </div>
          </div>
        </CardHeader>
        
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="text-center p-4 bg-blue-50 rounded-lg">
              <p className="text-sm text-muted-foreground">Total Previsto</p>
              <p className="text-xl font-bold text-blue-600">
                R$ {totalReceitasPrevistas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="text-center p-4 bg-green-50 rounded-lg">
              <p className="text-sm text-muted-foreground">Total Recebido</p>
              <p className="text-xl font-bold text-green-600">
                R$ {totalReceitasRecebidas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="text-center p-4 bg-orange-50 rounded-lg">
              <p className="text-sm text-muted-foreground">A Receber</p>
              <p className="text-xl font-bold text-orange-600">
                R$ {totalReceitasAReceber.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {receitasOrdenadas.map((receita) => (
              <div key={receita.id} className="border rounded-lg p-3 bg-gray-50 dark:bg-gray-800">
                {/* Linha 1: Status + Descrição + Valor */}
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                  <button
                    onClick={() => toggleReceitaRecebida(receita)}
                    aria-label={`${(receita as any).recebidoNoMes ? 'Desmarcar recebimento de' : 'Marcar como recebida'} ${receita.descricao}`}
                      className={`flex-shrink-0 ${((receita as any).recebidoNoMes) 
                      ? 'text-green-600 hover:text-green-700' 
                      : 'text-gray-400 hover:text-gray-600'}`}
                  >
                      {((receita as any).recebidoNoMes) ? (
                      <CheckCircle className="h-5 w-5" />
                    ) : (
                      <Circle className="h-5 w-5" />
                    )}
                  </button>
                    <p className={`font-medium truncate ${(receita as any).recebidoNoMes ? 'text-muted-foreground' : ''}`}>
                      {receita.descricao}
                    </p>
                  </div>
                  <span className={`font-bold flex-shrink-0 ${(receita as any).recebidoNoMes ? 'text-green-600' : 'text-blue-600'}`}>
                    R$ {receita.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {/* Linha 2: Data + Ações */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 text-sm text-muted-foreground">
                    <Calendar className="h-4 w-4" />
                    <span>Vencimento: {formatarDataBR(receita.dataVencimentoAjustada)}</span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleEditReceita(receita)}
                      aria-label={`Editar receita ${receita.descricao}`}
                      className="h-8 w-8 p-0"
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteReceita(receita)}
                      className="h-8 w-8 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
            
            {receitasOrdenadas.length === 0 && (
              <div className="text-center py-8">
                <DollarSign className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium mb-2">Nenhuma receita cadastrada</h3>
                <p className="text-muted-foreground mb-4">
                  Comece adicionando suas receitas previstas para um melhor controle financeiro.
                </p>
                <Button onClick={() => setIsReceitaDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  Adicionar primeira receita
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Modal de Duplicar Receitas */}
      <Dialog open={isDuplicarReceitaDialogOpen} onOpenChange={setIsDuplicarReceitaDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Duplicar Receitas Previstas</DialogTitle>
            <DialogDescription>
              Selecione o mês de origem para duplicar as receitas previstas para {selectedMonth}. As receitas originais serão mantidas intactas. As novas receitas virão sem marcação de recebidas e com datas atualizadas.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="mes-origem-receita">Mês de origem</Label>
              <Input
                id="mes-origem-receita"
                type="month"
                value={mesOrigemReceita}
                onChange={(e) => setMesOrigemReceita(e.target.value)}
                max={selectedMonth}
              />
            </div>
          </div>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => {
                setIsDuplicarReceitaDialogOpen(false);
                setMesOrigemReceita('');
              }}
              disabled={isDuplicandoReceita}
            >
              Cancelar
            </Button>
            <Button 
              onClick={handleDuplicarReceitas} 
              disabled={!mesOrigemReceita || mesOrigemReceita === selectedMonth || isDuplicandoReceita}
            >
              {isDuplicandoReceita ? 'Duplicando...' : 'Duplicar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Separator className="my-8" />

      {/* Seção de Cofrinhos */}
      <div className="space-y-6">
        {/* No celular empilha: título e CDI em cima, botão embaixo. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-start">
          <div className="min-w-0">
            <h2 className="text-2xl font-bold">Cofrinhos</h2>
            <p className="text-muted-foreground">
              Seus investimentos com rendimento automático (já somados ao Total Geral)
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Label htmlFor="cdi-anual" className="text-sm">CDI atual (% a.a.)</Label>
              <Input
                id="cdi-anual"
                inputMode="decimal"
                value={cdiTexto}
                onChange={(e) => setCdiTexto(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void salvarCdi(); }}
                className="w-24 h-8"
              />
              <Button size="sm" variant="outline" onClick={() => void salvarCdi()} disabled={isSalvandoCdi}>
                {isSalvandoCdi ? 'Salvando...' : 'Salvar CDI'}
              </Button>
              <span className="text-xs text-muted-foreground">
                {cdiAtualizadoEm
                  ? `Informado em ${formatarDataBR(cdiAtualizadoEm)}`
                  : 'Valor padrão: informe o CDI atual'}
              </span>
            </div>
          </div>
          
          <Dialog open={isCofrinhoDialogOpen} onOpenChange={setIsCofrinhoDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={() => resetCofrinhoForm()}>
                <Plus className="h-4 w-4 mr-2" />
                Novo Cofrinho
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {editingCofrinho ? 'Editar Cofrinho' : 'Novo Cofrinho'}
                </DialogTitle>
                <DialogDescription>
                  {editingCofrinho 
                    ? 'Edite as informações do cofrinho selecionado.'
                    : 'Crie um novo cofrinho com rendimento automático baseado no CDI.'
                  }
                </DialogDescription>
              </DialogHeader>
              
              <form onSubmit={handleCofrinhoSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="nome-cofrinho">Nome do Cofrinho</Label>
                  <Input
                    id="nome-cofrinho"
                    value={cofrinhoFormData.nome}
                    onChange={(e) => setCofrinhoFormData(prev => ({ ...prev, nome: e.target.value }))}
                    placeholder="Ex: Emergência, Viagem, Casa..."
                    required
                  />
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label>Tipo</Label>
                    <Select value={cofrinhoFormData.tipo} onValueChange={(v) => setCofrinhoFormData(prev => ({ ...prev, tipo: v as any }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cdi">CDI</SelectItem>
                        <SelectItem value="manual">Manual</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="data-aplicacao">Data de aplicação</Label>
                    <Input
                      id="data-aplicacao"
                      type="date"
                      disabled={!!editingCofrinho?.transacaoAplicacaoId}
                      value={cofrinhoFormData.dataAplicacao}
                      onChange={(e) => setCofrinhoFormData(prev => ({ ...prev, dataAplicacao: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="valor-aplicado">Valor aplicado</Label>
                    <Input
                      id="valor-aplicado"
                      type="number"
                      step="0.01"
                      disabled={!!editingCofrinho?.transacaoAplicacaoId}
                      value={cofrinhoFormData.valorAplicado}
                      onChange={(e) => setCofrinhoFormData(prev => ({ ...prev, valorAplicado: e.target.value }))}
                      placeholder="0.00"
                      required
                    />
                  </div>
                </div>

                {editingCofrinho?.transacaoAplicacaoId && (
                  <p className="text-xs text-muted-foreground">
                    A aplicação saiu de um caixa, então valor e data ficam fixos. Para mudar o valor, use Aporte (negativo para retirar).
                  </p>
                )}

                {!editingCofrinho && (
                  <div className="space-y-2">
                    <Label>Sair do caixa</Label>
                    <Select value={cofrinhoCaixaId} onValueChange={setCofrinhoCaixaId}>
                      <SelectTrigger aria-label="Sair do caixa">
                        <SelectValue placeholder="Selecione o caixa" />
                      </SelectTrigger>
                      <SelectContent>
                        {caixasParaLancar(caixas).map((c) => (
                          <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
                        ))}
                        <SelectItem value={SEM_CAIXA}>Nenhum (já estava aplicado)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {cofrinhoFormData.tipo === 'cdi' && (
                  <div className="space-y-2">
                    <Label htmlFor="percentual-cdi">% do CDI</Label>
                    <Input
                      id="percentual-cdi"
                      type="number"
                      min="0"
                      max="200"
                      value={cofrinhoFormData.percentualCDI}
                      onChange={(e) => setCofrinhoFormData(prev => ({ ...prev, percentualCDI: e.target.value }))}
                      placeholder="Ex: 100 (100% do CDI)"
                      required
                    />
                  </div>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="cor">Cor</Label>
                    <Input
                      id="cor"
                      type="color"
                      value={cofrinhoFormData.cor}
                      onChange={(e) => setCofrinhoFormData(prev => ({ ...prev, cor: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Histórico de Movimentos do mês */}
                {editingCofrinho && (
                  <div className="space-y-3">
                    <Separator />
                    <div>
                      <h4 className="font-medium mb-2">Movimentos de {selectedMonth}</h4>
                      <div className="space-y-2 max-h-48 overflow-y-auto bg-gray-50 dark:bg-gray-800 rounded p-3">
                        {cofrinhoMovimentos.length === 0 ? (
                          <div className="text-xs text-muted-foreground">Nenhum movimento neste mês.</div>
                        ) : cofrinhoMovimentos.map((m, index) => (
                          <div key={`mov-${m.id || index}`} className="flex justify-between items-center text-sm">
                            <div className="flex flex-col flex-1">
                              <span className="font-medium">{m.tipo === 'retirada' ? 'Retirada' : 'Aporte'}</span>
                              <span className="text-muted-foreground text-xs">
                                {m.hora ? `${m.hora} em ${new Date(m.data + 'T00:00:00').toLocaleDateString('pt-BR')}` : new Date(m.data + 'T00:00:00').toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`font-medium ${m.tipo === 'retirada' ? 'text-red-600' : 'text-green-600'}`}>
                                {m.tipo === 'retirada' ? '-' : '+'}R$ {Number(m.valor).toFixed(2).replace('.', ',')}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Histórico de Aportes (legado) */}
                {editingCofrinho && editingCofrinho.aportes && editingCofrinho.aportes.length > 0 && (
                  <div className="space-y-3">
                    <Separator />
                    <div>
                      <h4 className="font-medium mb-2">Histórico de Aportes</h4>
                      <div className="space-y-2 max-h-48 overflow-y-auto bg-gray-50 dark:bg-gray-800 rounded p-3">
                        {editingCofrinho.aportes.map((aporte, index) => (
                          <div key={`aporte-${index}`} className="flex justify-between items-center text-sm">
                            <div className="flex flex-col flex-1">
                              <span className="font-medium">
                                {aporte.valor >= 0 ? 'Aporte' : 'Retirada'}
                              </span>
                              <span className="text-muted-foreground text-xs">
                                {aporte.hora ? `${aporte.hora} em ${new Date(aporte.data + 'T00:00:00').toLocaleDateString('pt-BR')}` : new Date(aporte.data + 'T00:00:00').toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`font-medium ${aporte.valor >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                {aporte.valor >= 0 ? '+' : ''}R$ {aporte.valor.toFixed(2).replace('.', ',')}
                              </span>
                              <Button
                                variant="ghost"
                                size="sm"
                                type="button"
                                aria-label={`Excluir ${aporte.valor >= 0 ? 'aporte' : 'retirada'} de ${aporte.data.split('-').reverse().join('/')}`}
                                onClick={async () => {
                                  let plano;
                                  try {
                                    plano = planejarDesfazerAporte(editingCofrinho, index, transacoes, caixas);
                                  } catch (erro) {
                                    toast.error(erro instanceof ErroDeInvestimento ? erro.message : 'Não foi possível desfazer.');
                                    return;
                                  }
                                  const nomeCaixa = plano.transacao ? caixas.find(c => c.id === plano.transacao!.caixaId)?.nome : undefined;
                                  const tipo = aporte.valor >= 0 ? 'aporte' : 'retirada';
                                  const aviso = plano.transacao
                                    ? `Excluir esta ${tipo}? O lançamento de R$ ${plano.transacao.valor.toFixed(2).replace('.', ',')} em ${nomeCaixa ?? 'seu caixa'} também será apagado.`
                                    : `Excluir esta ${tipo}? Nenhum caixa é alterado.`;
                                  if (!(await confirm(aviso))) return;
                                  const atualizado = plano.cofrinho;
                                  await saveCofrinho(atualizado);
                                  setCofrinhos(prev => prev.map(c => c.id === atualizado.id ? atualizado : c));
                                  // Só atualiza a edição se ela ainda estiver aberta (não reabre o modal).
                                  setEditingCofrinho(prev => (prev && prev.id === atualizado.id ? atualizado : prev));
                                  if (plano.transacao) await deleteTransacao(plano.transacao.id);
                                  if (plano.movimentoId && currentUser?.uid) {
                                    const svc = await import('../services/firebaseService');
                                    await svc.deleteCofrinhoMovimento(currentUser.uid, atualizado.id, plano.movimentoId, aporte.data.slice(0, 7)).catch(() => undefined);
                                  }
                                }}
                                className="h-6 w-6 p-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                              >
                                ×
                              </Button>
                            </div>
                          </div>
                        ))}
                        <div className="border-t pt-2 mt-2">
                          <div className="flex justify-between items-center font-medium">
                            <span>Total Aportes:</span>
                            <span className="text-green-600">
                              R$ {editingCofrinho.aportes.reduce((sum, a) => sum + a.valor, 0).toFixed(2).replace('.', ',')}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={resetCofrinhoForm}>
                    Cancelar
                  </Button>
                <Button type="submit" disabled={isSubmittingCofrinho}>
                  {isSubmittingCofrinho ? 'Salvando...' : (editingCofrinho ? 'Salvar' : 'Criar')}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {/* Lista de cofrinhos */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
          {cofrinhos.map((cofrinho) => {
            const cdiCalc = computeCdiRendimento(cofrinho);
            const mostrarIOF = cofrinho.tipo === 'cdi' && (() => {
              const base = cofrinho.dataAplicacao || hojeEmBrasilia();
              const days = Math.max(0, Math.floor((new Date().getTime() - new Date(base + 'T00:00:00').getTime())/86400000));
              return days < 30;
            })();
            return (
              <Card key={cofrinho.id} className="relative">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <div 
                        className="w-4 h-4 rounded-full" 
                        style={{ backgroundColor: cofrinho.cor }}
                      />
                      <CardTitle className="text-lg">{cofrinho.nome}</CardTitle>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs">
                        {elapsedLabel(cofrinho)}
                      </Badge>
                      {cofrinho.tipo === 'cdi' && (
                    <Badge variant="outline" className="flex items-center">
                      <Percent className="h-3 w-3 mr-1" />
                      {cofrinho.percentualCDI}% CDI
                    </Badge>
                      )}
                    </div>
                  </div>
                </CardHeader>
                
                <CardContent>
                  <div className="space-y-4">
                    <div>
                      <p className="text-sm text-muted-foreground">Saldo Líquido Atual</p>
                      <p className="text-2xl font-bold text-green-600">
                        R$ {formatBR2.format(Number(cofrinho.tipo === 'cdi' ? cdiCalc.saldoLiquido : cofrinho.saldo))}
                      </p>
                    </div>
                    
                    {cofrinho.tipo === 'cdi' ? (
                      <div className="space-y-1">
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">Rendimento líquido</span>
                          <span className="font-medium text-green-600">+R$ {cdiCalc.rendimentoLiquido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                    </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">Rentabilidade</span>
                          <div className="text-right">
                            <div className="font-medium">{cdiCalc.principal > 0 ? ((cdiCalc.rendimentoLiquido / cdiCalc.principal) * 100).toFixed(2) : '0.00'}%</div>
                            <div className="text-xs text-muted-foreground">IR: R$ {cdiCalc.totalIR.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
                        </div>
                        </div>
                        {mostrarIOF && (
                          <div className="flex justify-between text-xs text-muted-foreground">
                            <span>IOF (até D+30)</span>
                            <span>R$ {cdiCalc.totalIOF.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      (() => {
                        const manualCalc = computeManualRendimento(cofrinho);
                        return (
                          <div className="space-y-1">
                            <div className="flex justify-between text-sm">
                              <span className="text-muted-foreground">Total investido</span>
                              <span className="font-medium">R$ {manualCalc.totalInvestido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                            </div>
                            <div className="flex justify-between text-sm">
                              <span className="text-muted-foreground">Rentabilidade</span>
                              <span className={`font-medium ${manualCalc.rendimentoPercentual >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                {manualCalc.rendimentoPercentual >= 0 ? '+' : ''}{manualCalc.rendimentoPercentual.toFixed(2)}%
                              </span>
                            </div>
                          </div>
                        );
                      })()
                    )}
                    
                    <div className="flex space-x-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleEditCofrinho(cofrinho)}
                        className="flex-1"
                      >
                        <Edit className="h-4 w-4 md:mr-1" />
                        <span className="hidden md:inline">Editar</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => abrirAporte(cofrinho)}
                        className="flex-1"
                      >
                        <DollarSign className="h-4 w-4 md:mr-1" />
                        <span className="hidden md:inline">Aporte</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDeleteCofrinho(cofrinho.id)}
                        aria-label={`Excluir investimento ${cofrinho.nome}`}
                        className="text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {cofrinhos.length === 0 && (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-8">
              <PiggyBank className="h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">Nenhum cofrinho cadastrado</h3>
              <p className="text-muted-foreground text-center mb-4">
                Crie cofrinhos para organizar seus investimentos com rendimento automático.
              </p>
              <Button onClick={() => { resetCofrinhoForm(); setIsCofrinhoDialogOpen(true); }}>
                <Plus className="h-4 w-4 mr-2" />
                Criar primeiro cofrinho
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Modal de seleção de caixa e data para receita */}
      <Dialog open={isReceitaPagamentoOpen} onOpenChange={(o) => { if (isSavingReceitaPagamento) return; setIsReceitaPagamentoOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Receber receita</DialogTitle>
            <DialogDescription>
              Defina o caixa e a data deste recebimento: {receitaSelecionada?.descricao}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {caixas && caixas.length > 0 && (
              <div className="space-y-2">
                <Label>Selecionar Caixa</Label>
                <select 
                  className="w-full border rounded h-9 px-2 bg-background" 
                  value={caixaReceita || ''} 
                  onChange={(e) => setCaixaReceita(e.target.value)}
                >
                  <option value="" disabled>Selecione um caixa</option>
                  {caixasParaLancar(caixas).map((c: any) => {
                    const { y: ano, m: mes } = parseYM(selectedMonth);
                    const valorInicial = computeInitialForMonth(c as Caixa, selectedMonth);
                    const totalMes = monthlyTotalFor(c.id, ano, mes);
                    const saldoFinalMes = valorInicial + totalMes;
                    return (
                      <option key={c.id} value={c.id}>
                        {c.nome} - Saldo: R$ {saldoFinalMes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Data do recebimento</Label>
                <Input
                  type="date"
                  value={dataRecebimento}
                  onChange={(e) => setDataRecebimento(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Hora do recebimento</Label>
                <Input
                  type="time"
                  value={horaRecebimento}
                  onChange={(e) => setHoraRecebimento(e.target.value)}
                  required
                />
              </div>
            </div>

            {receitaSelecionada && (
              <div className="text-sm text-muted-foreground">
                Valor: <strong>R$ {receitaSelecionada.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { if (isSavingReceitaPagamento) return; setIsReceitaPagamentoOpen(false); }}>
              Cancelar
            </Button>
            <Button 
              onClick={confirmarReceitaPagamento}
              disabled={!caixaReceita || !dataRecebimento || !horaRecebimento || isSavingReceitaPagamento}
            >
              {isSavingReceitaPagamento ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Processando...
                </>
              ) : 'Confirmar Recebimento'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

  {/* Modal de Aporte */}
  <Dialog open={isAporteOpen} onOpenChange={setIsAporteOpen}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Novo aporte</DialogTitle>
        <DialogDescription>
          {cofrinhoAporte ? `Adicionar aporte em ${cofrinhoAporte.nome}` : ''}
        </DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label>Data</Label>
          <Input type="date" value={aporteData} onChange={(e) => setAporteData(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label>Hora</Label>
          <Input type="time" value={aporteHora} onChange={(e) => setAporteHora(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label>Valor (negativo para retirada)</Label>
          <Input type="number" step="0.01" value={aporteValor} onChange={(e) => setAporteValor(e.target.value)} placeholder="0.00" required />
        </div>
      </div>
      <div className="space-y-2">
        <Label>{aporteValor.trim().startsWith('-') ? 'Voltar para o caixa' : 'Sair do caixa'}</Label>
        <Select value={aporteCaixaId} onValueChange={setAporteCaixaId}>
          <SelectTrigger aria-label="Caixa do aporte">
            <SelectValue placeholder="Selecione o caixa" />
          </SelectTrigger>
          <SelectContent>
            {caixasParaLancar(caixas).map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
            ))}
            <SelectItem value={SEM_CAIXA}>Nenhum (não mexer em caixa)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => setIsAporteOpen(false)}>Cancelar</Button>
        <Button onClick={confirmarAporte} disabled={!aporteData || !aporteValor || isSalvandoAporte}>Confirmar</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  {/* Excluir investimento com saldo */}
  <Dialog open={!!cofrinhoExcluindo} onOpenChange={(aberto) => { if (!aberto) setCofrinhoExcluindo(null); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Excluir {cofrinhoExcluindo?.nome}</DialogTitle>
        <DialogDescription>
          Este investimento ainda tem {cofrinhoExcluindo ? `R$ ${formatBR2.format(saldoAtualDoCofrinho(cofrinhoExcluindo))}` : ''}. Para onde vai esse dinheiro?
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label>Voltar para o caixa</Label>
        <Select value={resgateCaixaId} onValueChange={setResgateCaixaId}>
          <SelectTrigger aria-label="Caixa do resgate">
            <SelectValue placeholder="Selecione o caixa" />
          </SelectTrigger>
          <SelectContent>
            {caixasParaLancar(caixas).map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
            ))}
            <SelectItem value={SEM_CAIXA}>Nenhum (o dinheiro saiu por fora)</SelectItem>
          </SelectContent>
        </Select>
        {resgateCaixaId === SEM_CAIXA && (
          <p className="text-xs text-muted-foreground">O valor deixa de aparecer no sistema.</p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => setCofrinhoExcluindo(null)}>Cancelar</Button>
        <Button variant="destructive" onClick={confirmarExclusaoCofrinho} disabled={isExcluindoCofrinho}>
          {isExcluindoCofrinho ? 'Excluindo...' : 'Excluir'}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
    </div>
  );
}