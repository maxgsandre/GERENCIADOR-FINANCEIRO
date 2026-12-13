import { useConfirm } from '../contexts/ConfirmContext';
import { toast } from 'sonner';
import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Badge } from './ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Trash2, Plus, ArrowUp, ArrowDown, Filter, Tag, Edit, ArrowLeftRight, Search } from 'lucide-react';
import { Switch } from './ui/switch';
import { Cofrinho, Transacao, useFinanceiro } from '../App';
import CategoriasManager from './CategoriasManager';
import { caixasDoMes, caixasParaLancar } from '../utils/caixasArquivados';
import { hojeEmBrasilia, horaEmBrasilia } from '../utils/datas';
import { ehGastoEsporadico } from '../utils/esporadicos';
import { PREFIXO_RECEITA_RECEBIDA, ehRecebimentoDa } from '../utils/receitas';
import { comPagamentoAtualizado, pagamentoDaTransacao, semPagamento } from '../utils/pagamentosFixos';

/**
 * Aporte e retirada de investimento: desfazer pelo cofrinho, que acerta os dois
 * lados. Reconhece pelo vínculo gravado no cofrinho (sobrevive a renomear) ou,
 * nos antigos, pelo nome. Investimento já excluído não trava mais nada.
 */
const ehMovimentoDeInvestimento = (t: Transacao, cofrinhos: Cofrinho[]) =>
  cofrinhos.some(
    (c) =>
      c.transacaoAplicacaoId === t.id ||
      (c.aportes || []).some((a) => a.transacaoId === t.id) ||
      (/^(Aporte|Retirada) investimento: /.test(t.descricao || '') && (t.descricao || '').endsWith(`: ${c.nome}`))
  );

/** Lançamento ligado a outra coisa (receita, fatura, investimento): valor e tipo não mudam por aqui. */
const vinculoQueTravaValor = (t: Transacao, cofrinhos: Cofrinho[]): string | null => {
  if (t.receitaId || (t.tipo === 'entrada' && (t.descricao || '').startsWith(PREFIXO_RECEITA_RECEBIDA))) {
    return 'uma receita prevista';
  }
  if (t.referenceCardId) return 'uma fatura de cartão';
  if (ehMovimentoDeInvestimento(t, cofrinhos)) return 'um investimento';
  return null;
};


type FiltroTipo = 'todos' | 'entrada' | 'saida' | 'esporadico';
export default function TransacoesManager() {
  const confirm = useConfirm();
  const context = useFinanceiro();

  const { caixas, transacoes, categorias, saveTransacao, deleteTransacao, saveCategoria, selectedCaixaId, setSelectedCaixaId, dividas, setDividas, saveDivida, deleteDivida, comprasCartao, setComprasCartao, saveCompraCartao, gastosFixos, saveGastoFixo, receitasPrevistas, cofrinhos } = context;
  
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingTransacao, setEditingTransacao] = useState<Transacao | null>(null);
  const [isCategoriaDialogOpen, setIsCategoriaDialogOpen] = useState(false);
  // 'esporadico': só as saídas não previstas, as mesmas do card do Dashboard.
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>('todos');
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

  // Helpers para cálculo de saldo inicial mensal por caixa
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
  const monthlyTotalFor = (caixaId: string, y: number, m: number) => {
    return transacoes
      .filter(t => t.caixaId === caixaId)
      .filter(t => {
        const d = new Date(t.data + 'T00:00:00');
        return d.getFullYear() === y && d.getMonth() === (m - 1);
      })
      .reduce((s, t) => s + (t.tipo === 'entrada' ? t.valor : -t.valor), 0);
  };
  // Usa initialByMonth quando existir; senão propaga a partir do último mês conhecido
  const computeInitialForMonth = (caixa: any, ym: string) => {
    const init = (caixa as any).initialByMonth as Record<string, number> | undefined;
    if (init && Object.prototype.hasOwnProperty.call(init, ym)) {
      return (init as any)[ym] ?? 0;
    }
    const { y: ty, m: tm } = parseYM(ym);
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
    let cy = sy, cm = sm;
    while (!(cy === ty && cm === tm)) {
      const total = monthlyTotalFor(caixa.id, cy, cm);
      const n = nextYM(cy, cm);
      currentInitial = currentInitial + total;
      cy = n.y; cm = n.m;
    }
    return currentInitial;
  };
  const [filtroDe, setFiltroDe] = useState('');
  const [filtroAte, setFiltroAte] = useState('');
  const [filtroDescricao, setFiltroDescricao] = useState('');
  const getDataAtual = () =>
    hojeEmBrasilia();
  const getHoraAtual = () =>
    horaEmBrasilia();

  // Preencher automaticamente o período do mês atual APENAS quando vazio (do 1º ao último dia do mês).
  // Antes ia até "hoje", ocultando lançamentos futuros no mesmo mês (ex.: pagamento no dia do vencimento).
  useEffect(() => {
    if (!filtroDe && !filtroAte) {
      const tz = 'America/Sao_Paulo';
      const todayStr = new Date()
        .toLocaleDateString('pt-BR', { timeZone: tz })
        .split('/')
        .reverse()
        .join('-'); // YYYY-MM-DD
      const [y, m] = todayStr.split('-');
      const firstDay = `${y}-${m}-01`;
      const yi = Number(y);
      const mi = Number(m);
      const lastDayNum = new Date(yi, mi, 0).getDate();
      const ultimoDia = `${y}-${m}-${String(lastDayNum).padStart(2, '0')}`;
      setFiltroDe(firstDay);
      setFiltroAte(ultimoDia);
    }
  }, [filtroDe, filtroAte]);
  const [novaCategoria, setNovaCategoria] = useState('');
  const [isTransferDialogOpen, setIsTransferDialogOpen] = useState(false);
  const [isTransferSubmitting, setIsTransferSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    caixaId: '',
    tipo: 'entrada' as 'entrada' | 'saida',
    valor: '',
    descricao: '',
    categoria: '',
    data: getDataAtual(),
    hora: getHoraAtual(),
    incluirNoDashboard: true,
  });
  const [transferFormData, setTransferFormData] = useState({
    caixaOrigemId: '',
    caixaDestinoId: '',
    valor: '',
    descricao: '',
    data: getDataAtual(),
    hora: getHoraAtual(),
  });


  const gerarId = () =>
    (typeof crypto !== 'undefined' && (crypto as any).randomUUID)
      ? (crypto as any).randomUUID()
      : Date.now().toString();

  const getSaldoRealParaData = (caixa: any, data: string) => {
    const dataTransacao = new Date(data + 'T00:00:00');
    const anoTransacao = dataTransacao.getFullYear();
    const mesTransacao = dataTransacao.getMonth() + 1;
    const ymTransacao = `${anoTransacao}-${String(mesTransacao).padStart(2, '0')}`;
    const valorInicial = computeInitialForMonth(caixa, ymTransacao);
    const totalMes = monthlyTotalFor(caixa.id, anoTransacao, mesTransacao);
    return valorInicial + totalMes;
  };

  const resetTransferForm = () => {
    setTransferFormData({
      caixaOrigemId: '',
      caixaDestinoId: '',
      valor: '',
      descricao: '',
      data: getDataAtual(),
      hora: getHoraAtual(),
    });
    setIsTransferDialogOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!formData.caixaId || !formData.valor || !formData.descricao) return;
    setIsSubmitting(true);
    const novaTransacao: Transacao = {
      id: gerarId(),
      caixaId: formData.caixaId,
      tipo: formData.tipo,
      valor: parseFloat(formData.valor.replace(',', '.')),
      descricao: formData.descricao,
      categoria: formData.categoria || undefined,
      data: formData.data,
      hora: formData.hora,
      ignorarDashboard: !formData.incluirNoDashboard,
    };

    const caixaAtual = caixas.find(c => c.id === formData.caixaId);
    if (caixaAtual) {
      // Calcular saldo real do mês usando initialByMonth + transações
      const dataTransacao = new Date(novaTransacao.data + 'T00:00:00');
      const anoTransacao = dataTransacao.getFullYear();
      const mesTransacao = dataTransacao.getMonth() + 1;
      const ymTransacao = `${anoTransacao}-${String(mesTransacao).padStart(2, '0')}`;
      
      const valorInicial = computeInitialForMonth(caixaAtual, ymTransacao);
      const totalMes = monthlyTotalFor(caixaAtual.id, anoTransacao, mesTransacao);
      const saldoRealAtual = valorInicial + totalMes;
      
      // Calcular novo saldo considerando a transação que será adicionada
      const novoSaldo = formData.tipo === 'entrada' 
        ? saldoRealAtual + novaTransacao.valor
        : saldoRealAtual - novaTransacao.valor;
        
      if (novoSaldo < 0) {
        toast.error('Saldo insuficiente no caixa selecionado. A operação foi bloqueada.');
        setIsSubmitting(false);
        return;
      }
    }

    // Saídas não previstas já contam como gasto esporádico (utils/esporadicos):
    // não se cria mais a "dívida esporádica" gêmea de cada transação.
    await saveTransacao(novaTransacao);

    resetForm();
    setIsSubmitting(false);
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isTransferSubmitting) return;
    if (!transferFormData.caixaOrigemId || !transferFormData.caixaDestinoId || !transferFormData.valor) return;

    if (transferFormData.caixaOrigemId === transferFormData.caixaDestinoId) {
      toast.info('Selecione caixas diferentes para a transferência.');
      return;
    }

    const valorTransferencia = parseFloat(transferFormData.valor.replace(',', '.'));
    if (isNaN(valorTransferencia) || valorTransferencia <= 0) {
      toast.info('Informe um valor válido para a transferência.');
      return;
    }

    const caixaOrigem = caixas.find((caixa) => caixa.id === transferFormData.caixaOrigemId);
    const caixaDestino = caixas.find((caixa) => caixa.id === transferFormData.caixaDestinoId);

    if (!caixaOrigem || !caixaDestino) {
      toast.info('Selecione o caixa de origem e o de destino.');
      return;
    }

    const saldoOrigem = getSaldoRealParaData(caixaOrigem, transferFormData.data);
    if ((saldoOrigem - valorTransferencia) < 0) {
      toast.error('Saldo insuficiente no caixa de origem para concluir a transferência.');
      return;
    }

    setIsTransferSubmitting(true);

    try {
      const transferenciaId = gerarId();
      const descricaoBase = transferFormData.descricao.trim() || 'Transferência entre caixas';
      const categoriaTransferencia = 'Transferência entre caixas';

      const transacaoSaida: Transacao = {
        id: gerarId(),
        caixaId: caixaOrigem.id,
        tipo: 'saida',
        valor: valorTransferencia,
        descricao: `${descricaoBase} para ${caixaDestino.nome}`,
        categoria: categoriaTransferencia,
        data: transferFormData.data,
        hora: transferFormData.hora,
        ignorarDashboard: true,
        transferenciaId,
        caixaTransferenciaId: caixaDestino.id,
        transferenciaDirecao: 'origem',
      };

      const transacaoEntrada: Transacao = {
        id: gerarId(),
        caixaId: caixaDestino.id,
        tipo: 'entrada',
        valor: valorTransferencia,
        descricao: `${descricaoBase} de ${caixaOrigem.nome}`,
        categoria: categoriaTransferencia,
        data: transferFormData.data,
        hora: transferFormData.hora,
        ignorarDashboard: true,
        transferenciaId,
        caixaTransferenciaId: caixaOrigem.id,
        transferenciaDirecao: 'destino',
      };

      await saveTransacao(transacaoSaida);
      await saveTransacao(transacaoEntrada);
      resetTransferForm();
    } finally {
      setIsTransferSubmitting(false);
    }
  };

  const resetForm = () => {
    setFormData({
      caixaId: '',
      tipo: 'entrada',
      valor: '',
      descricao: '',
      categoria: '',
      data: getDataAtual(),
      hora: getHoraAtual(),
      incluirNoDashboard: true,
    });
    setIsDialogOpen(false);
    setEditingTransacao(null);
  };

  const handleAdicionarCategoria = async () => {
    if (novaCategoria.trim() && !categorias.some(cat => cat.nome.toLowerCase() === novaCategoria.trim().toLowerCase())) {
      const novaId = (Math.max(...categorias.map(c => parseInt(c.id))) + 1).toString();
      await saveCategoria({ id: novaId, nome: novaCategoria.trim() });
      setFormData(prev => ({ ...prev, categoria: novaCategoria.trim() }));
      setNovaCategoria('');
      setIsCategoriaDialogOpen(false);
    }
  };

  const isTransferencia = (transacao: Transacao) => Boolean(transacao.transferenciaId);
  const getTransacoesRelacionadasTransferencia = (transacao: Transacao) => {
    if (!transacao.transferenciaId) return [transacao];
    const relacionadas = transacoes.filter((item) => item.transferenciaId === transacao.transferenciaId);
    return relacionadas.length > 0 ? relacionadas : [transacao];
  };

  const openTransferDialog = () => {
    setTransferFormData({
      caixaOrigemId: selectedCaixaId ?? '',
      caixaDestinoId: '',
      valor: '',
      descricao: '',
      data: getDataAtual(),
      hora: getHoraAtual(),
    });
    setIsTransferDialogOpen(true);
  };

  const renderTipoBadge = (transacao: Transacao, className = '') => {
    const badgeClassName = ['flex items-center', className].filter(Boolean).join(' ');

    if (isTransferencia(transacao)) {
      return (
        <Badge variant="outline" className={badgeClassName}>
          <ArrowLeftRight className="h-3 w-3 mr-1" />
          Transferência
        </Badge>
      );
    }

    return (
      <Badge
        variant={transacao.tipo === 'entrada' ? 'default' : 'destructive'}
        className={badgeClassName}
      >
        {transacao.tipo === 'entrada' ? (
          <ArrowUp className="h-3 w-3 mr-1" />
        ) : (
          <ArrowDown className="h-3 w-3 mr-1" />
        )}
        {transacao.tipo === 'entrada' ? 'Entrada' : 'Saída'}
      </Badge>
    );
  };

  // Função para reversão instantânea de dívidas
  const reverterDividaInstantaneamente = async (transacao: Transacao) => {
    const nomeDivida = transacao.descricao.replace('Pagamento dívida: ', '').replace('Pagamento cartão: ', '').trim();
    
    const periodoTransacao =
      (transacao as any).periodo ||
      (transacao.data
        ? `${new Date(transacao.data + 'T00:00:00').getFullYear()}-${String(new Date(transacao.data + 'T00:00:00').getMonth() + 1).padStart(2, '0')}`
        : undefined);

    const mesmaDescricao = (d: any) => (d.descricao || '').trim() === nomeDivida;
    const candidatas = (dividas || []).filter(mesmaDescricao);

    // Parcelada: várias linhas com o mesmo nome (uma por mês). Precisamos da parcela do MÊS DA TRANSAÇÃO.
    // find() só pela descrição pegava a primeira (ex.: março) e saveDivida apagava fev/jan/…
    let dividaEncontrada: any = undefined;
    if (candidatas.length > 0) {
      if (periodoTransacao) {
        dividaEncontrada = candidatas.find((d) => (d as any).periodo === periodoTransacao);
      }
      if (!dividaEncontrada && candidatas.length === 1) {
        dividaEncontrada = candidatas[0];
      }
      if (!dividaEncontrada) {
        dividaEncontrada = candidatas[0];
      }
    }

    if (dividaEncontrada) {
      
      const novoValorPago = Math.max(0, (dividaEncontrada.valorPago || 0) - transacao.valor);
      let novasParcelasPagas = dividaEncontrada.parcelasPagas || 0;
      
      if (dividaEncontrada.tipo === 'total') {
        if (novoValorPago < dividaEncontrada.valorTotal) {
          novasParcelasPagas = 0;
        }
      } else {
        const vp = dividaEncontrada.valorParcela || 1;
        if (transacao.valor >= vp - 0.01) {
          novasParcelasPagas = Math.max(0, novasParcelasPagas - 1);
        } else {
          novasParcelasPagas = Math.floor(novoValorPago / vp);
        }
      }

      const parceladaVarias =
        dividaEncontrada.tipo === 'parcelada' &&
        (dividaEncontrada.parcelas || 0) > 1 &&
        !!(dividaEncontrada as any).periodo;

      const dividaAtualizada: any = {
        ...dividaEncontrada,
        valorPago: novoValorPago,
        parcelasPagas: Math.min(novasParcelasPagas, dividaEncontrada.parcelas),
      };
      
      if (dividaAtualizada.quitadaEm && novoValorPago < dividaAtualizada.valorTotal) {
        dividaAtualizada.quitadaEm = null;
        
        // Em vez de deixar o firebaseService recriar, vamos apenas reativar as parcelas
        // que foram inativadas no soft delete.
        dividaAtualizada.atualizarSomenteEsteMes = true;
        
        if (parceladaVarias) {
          try {
            const debtIdBase = dividaAtualizada.debtId || (dividaAtualizada.id.includes('-') ? dividaAtualizada.id.substring(0, dividaAtualizada.id.lastIndexOf('-')) : dividaAtualizada.id);
            const currentIdx = dividaAtualizada.parcelaIndex || 1;
            const parcelasTotal = dividaAtualizada.parcelas || 1;
            const currentY = parseInt((dividaAtualizada as any).periodo.split('-')[0]);
            const currentM = parseInt((dividaAtualizada as any).periodo.split('-')[1]);
            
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
                  inativa: false,
                  atualizarSomenteEsteMes: true
                } as any).catch(() => {});
              } else {
                await saveDivida({
                  id: docIdP,
                  inativa: false,
                  atualizarSomenteEsteMes: true,
                  tipo: 'parcelada',
                  parcelas: parcelasTotal,
                  periodo: periodoP,
                  dataVencimento: `${periodoP}-${dividaAtualizada.dataVencimento.split('-')[2] || '01'}`
                } as any).catch(() => {});
              }
            }
          } catch (e) {
            console.error("Erro ao reativar meses futuros", e);
          }
        }
      } else if (parceladaVarias) {
        dividaAtualizada.atualizarSomenteEsteMes = true;
      }
      
      await saveDivida(dividaAtualizada);
      setDividas(prev => prev.map(d => d.id === dividaAtualizada.id ? dividaAtualizada : d));
      return;
    }
    
    // Procurar compra de cartão correspondente
    const compraEncontrada = comprasCartao.find(c => 
      c.descricao === nomeDivida || c.descricao.includes(nomeDivida)
    );
    if (compraEncontrada) {
      
      const novoValorPago = Math.max(0, ((compraEncontrada as any).valorPago || 0) - transacao.valor);
      let novasParcelasPagas = compraEncontrada.parcelasPagas || 0;
      
      if (compraEncontrada.parcelas === 1) {
        if (novoValorPago < compraEncontrada.valorTotal) {
          novasParcelasPagas = 0;
        }
      } else {
        novasParcelasPagas = Math.floor(novoValorPago / compraEncontrada.valorParcela);
      }

      const compraAtualizada = {
        ...compraEncontrada,
        valorPago: novoValorPago,
        parcelasPagas: Math.min(novasParcelasPagas, compraEncontrada.parcelas),
      };
      
      await saveCompraCartao(compraAtualizada);
      setComprasCartao(prev => prev.map(c => c.id === compraAtualizada.id ? compraAtualizada : c));
    }
  };

  const handleDelete = async (transacao: Transacao) => {
    if (ehMovimentoDeInvestimento(transacao, cofrinhos || [])) {
      toast.info('Este lançamento é de um investimento. Desfaça em Caixas › Cofrinhos: aporte ou retirada pelo histórico do Editar, a aplicação inicial excluindo o investimento.');
      return;
    }
    const mensagemConfirmacao = isTransferencia(transacao)
      ? 'Tem certeza que deseja excluir esta transferência? A saída e a entrada vinculadas serão removidas.'
      : 'Tem certeza que deseja excluir esta transação?';

    if (!(await confirm(mensagemConfirmacao))) {
      return;
    }
    
    const isPagamentoDivida = transacao.descricao.includes('Pagamento dívida:') || transacao.descricao.includes('Pagamento cartão:');
    const transacoesParaExcluir = getTransacoesRelacionadasTransferencia(transacao);

    try {
      await Promise.all(
        transacoesParaExcluir.map((transacaoRelacionada) => deleteTransacao(transacaoRelacionada.id))
      );
      
      if (!isTransferencia(transacao) && isPagamentoDivida) {
        await reverterDividaInstantaneamente(transacao);
      }

      // Pagamento de gasto fixo: o gasto volta a ficar em aberto.
      const pagamentoFixo = pagamentoDaTransacao(gastosFixos || [], transacao);
      if (pagamentoFixo) {
        await saveGastoFixo(semPagamento(pagamentoFixo.gasto, pagamentoFixo.pagamento.id));
      }
      
      // Se a transação criou uma dívida automaticamente, apagar a dívida também
      if (!isTransferencia(transacao) && transacao.tipo === 'saida') {
        const dividaVinculada = dividas.find(d => 
          d.criadaViaTransacao && 
          d.descricao === transacao.descricao && 
          d.valorTotal === transacao.valor &&
          d.dataVencimento === transacao.data
        );
        
        if (dividaVinculada) {
          await deleteDivida(dividaVinculada.id);
        }
      }
    } catch (_error) {
      console.error('Erro ao excluir transação');
    }
  };

  const openEdit = (transacao: Transacao) => {
    if (isTransferencia(transacao)) {
      toast.info('Transferências entre caixas não podem ser editadas individualmente. Exclua a transferência e crie outra.');
      return;
    }

    setEditingTransacao(transacao);
    setFormData({
      caixaId: transacao.caixaId,
      tipo: transacao.tipo,
      valor: transacao.valor.toString(),
      descricao: transacao.descricao,
      categoria: transacao.categoria || '',
      data: transacao.data,
      hora: transacao.hora,
      incluirNoDashboard: !transacao.ignorarDashboard,
    });
    setIsDialogOpen(true);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!editingTransacao) return;
    if (!formData.caixaId || !formData.valor || !formData.descricao) return;
    setIsSubmitting(true);

    // Parte do que já existia: receitaId, referenceCardId e outros vínculos não
    // estão no formulário e se perdiam ao salvar.
    const { periodo: periodoAntigo, ...semPeriodo } = editingTransacao as Transacao & { periodo?: string };
    const transacaoAtualizada: Transacao = {
      ...semPeriodo,
      id: editingTransacao.id,
      caixaId: formData.caixaId,
      tipo: formData.tipo,
      valor: parseFloat(formData.valor.replace(',', '.')),
      descricao: formData.descricao,
      categoria: formData.categoria || undefined,
      data: formData.data,
      hora: formData.hora,
      ignorarDashboard: !formData.incluirNoDashboard,
    };

    const caixaAntiga = caixas.find(c => c.id === editingTransacao.caixaId);
    const caixaNova = caixas.find(c => c.id === transacaoAtualizada.caixaId);
    if (caixaNova) {
      // Calcular saldo real do mês usando initialByMonth + transações
      const dataTransacao = new Date(transacaoAtualizada.data + 'T00:00:00');
      const anoTransacao = dataTransacao.getFullYear();
      const mesTransacao = dataTransacao.getMonth() + 1;
      const ymTransacao = `${anoTransacao}-${String(mesTransacao).padStart(2, '0')}`;
      
      const valorInicial = computeInitialForMonth(caixaNova, ymTransacao);
      const totalMes = monthlyTotalFor(caixaNova.id, anoTransacao, mesTransacao);
      let saldoRealAtual = valorInicial + totalMes;
      
      // Se mudou de caixa, já revertemos o antigo acima, então só aplicar o novo
      // Se é o mesmo caixa, precisamos reverter a transação antiga primeiro
      if (caixaAntiga && caixaAntiga.id === caixaNova.id) {
        // Mesmo caixa: reverter transação antiga
        saldoRealAtual = editingTransacao.tipo === 'entrada' 
          ? saldoRealAtual - editingTransacao.valor
          : saldoRealAtual + editingTransacao.valor;
      }
      
      const saldoAplicado = transacaoAtualizada.tipo === 'entrada' 
        ? saldoRealAtual + transacaoAtualizada.valor
        : saldoRealAtual - transacaoAtualizada.valor;
        
      if (saldoAplicado < 0) {
        toast.error('Saldo insuficiente no caixa selecionado após a edição. A operação foi bloqueada.');
        setIsSubmitting(false);
        return;
      }
    }

    // Recebimento antigo (só pelo nome): grava o vínculo pelo id agora, para
    // uma mudança de descrição não desligar a receita.
    if (!transacaoAtualizada.receitaId && editingTransacao.tipo === 'entrada') {
      const receita = (receitasPrevistas || []).find(
        (r) => ehRecebimentoDa(r, editingTransacao) && (!r.periodo || r.periodo === editingTransacao.data.slice(0, 7))
      );
      if (receita) transacaoAtualizada.receitaId = receita.id;
    }

    const vinculo = vinculoQueTravaValor(editingTransacao, cofrinhos || []);
    // Investimento também não muda de nome: é por ele que os antigos são reconhecidos.
    const mudouNomeDeInvestimento =
      vinculo === 'um investimento' && transacaoAtualizada.descricao !== editingTransacao.descricao;
    if (
      vinculo &&
      (Math.abs(transacaoAtualizada.valor - editingTransacao.valor) >= 0.005 ||
        transacaoAtualizada.tipo !== editingTransacao.tipo ||
        mudouNomeDeInvestimento)
    ) {
      toast.error(
        `Este lançamento é de ${vinculo}: ${vinculo === 'um investimento' ? 'o valor, o tipo e a descrição' : 'o valor e o tipo'} não podem ser mudados aqui. Desfaça pela tela de origem e lance de novo.`
      );
      setIsSubmitting(false);
      return;
    }

    // Mudou de mês: o documento mora na pasta do mês, então o antigo precisa
    // sair, senão a transação passa a existir nos dois meses.
    const mesAntigo = periodoAntigo || editingTransacao.data.slice(0, 7);
    if (mesAntigo !== transacaoAtualizada.data.slice(0, 7)) {
      await deleteTransacao(editingTransacao.id);
    }
    await saveTransacao(transacaoAtualizada);

    // Pagamento de gasto fixo: o pagamento acompanha valor, data e hora.
    const pagamentoFixo = pagamentoDaTransacao(gastosFixos || [], editingTransacao);
    if (pagamentoFixo) {
      await saveGastoFixo(comPagamentoAtualizado(pagamentoFixo.gasto, pagamentoFixo.pagamento.id, transacaoAtualizada));
    }

    resetForm();
    setIsSubmitting(false);
  };

  // Filtrar transações (por tipo/período, descrição e, se houver, por caixa selecionada)
  const transacoesFiltradas = transacoes.filter(transacao => {
    const passaCaixa = !selectedCaixaId || transacao.caixaId === selectedCaixaId;
    const passaTipoFiltro =
      filtroTipo === 'todos' ||
      (filtroTipo === 'esporadico' ? ehGastoEsporadico(transacao) : transacao.tipo === filtroTipo);
    
    let passaPeriodo = true;
    const dataTransacao = new Date(transacao.data + 'T00:00:00');
    if (filtroDe) {
      const ini = new Date(filtroDe + 'T00:00:00');
      passaPeriodo = passaPeriodo && dataTransacao >= ini;
    }
    if (filtroAte) {
      const fim = new Date(filtroAte + 'T23:59:59');
      passaPeriodo = passaPeriodo && dataTransacao <= fim;
    }

    // Filtro por descrição (case-insensitive)
    const passaDescricao = !filtroDescricao || 
      (transacao.descricao && transacao.descricao.toLowerCase().includes(filtroDescricao.toLowerCase()));

    return passaCaixa && passaTipoFiltro && passaPeriodo && passaDescricao;
  });

  // Ordenar por data e hora (mais recentes primeiro)
  const transacoesOrdenadas = [...transacoesFiltradas].sort((a, b) => {
    const dataHoraA = new Date(`${a.data}T${a.hora}`);
    const dataHoraB = new Date(`${b.data}T${b.hora}`);
    const diferencaTempo = dataHoraB.getTime() - dataHoraA.getTime();

    if (diferencaTempo !== 0) {
      return diferencaTempo;
    }

    if (a.transferenciaId && a.transferenciaId === b.transferenciaId) {
      const prioridadeA = a.transferenciaDirecao === 'destino' ? 0 : 1;
      const prioridadeB = b.transferenciaDirecao === 'destino' ? 0 : 1;

      if (prioridadeA !== prioridadeB) {
        return prioridadeA - prioridadeB;
      }
    }

    return 0;
  });

  const totalEntradas = transacoesFiltradas
    .filter(t => t.tipo === 'entrada')
    .reduce((sum, t) => sum + t.valor, 0);

  const totalSaidas = transacoesFiltradas
    .filter(t => t.tipo === 'saida')
    .reduce((sum, t) => sum + t.valor, 0);

  // Saldo exibido: saldo inicial do mês (por caixa ou somado) + (entradas - saídas) do período filtrado
  const ymForSaldo = (filtroDe || hojeEmBrasilia()).slice(0,7); // YYYY-MM
  const initialSum = selectedCaixaId
    ? (() => {
        const cx = caixas.find(c => c.id === selectedCaixaId);
        return cx ? computeInitialForMonth(cx, ymForSaldo) : 0;
      })()
    : caixasDoMes(caixas, ymForSaldo, transacoes).reduce((sum, cx) => sum + computeInitialForMonth(cx as any, ymForSaldo), 0);
  const saldoComInicial = initialSum + (totalEntradas - totalSaidas);

  return (
    <div className="space-y-6">
      {/* Dialog de transação (compartilhado) */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={resetForm} className="hidden">
              <Plus className="h-4 w-4 mr-2" />
              Nova Transação
            </Button>
          </DialogTrigger>
          <DialogContent 
            className={isMobile ? "max-h-[90vh] overflow-y-auto overscroll-contain" : ""}
            style={isMobile ? { maxHeight: '90vh', overflowY: 'scroll' } : {}}
          >
            <DialogHeader>
              <DialogTitle>{editingTransacao ? 'Editar Transação' : 'Nova Transação'}</DialogTitle>
              <DialogDescription>
                Registre uma nova entrada ou saída de dinheiro.
              </DialogDescription>
            </DialogHeader>
            
            <form onSubmit={editingTransacao ? handleUpdate : handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="tipo">Tipo</Label>
                  <Select 
                    value={formData.tipo} 
                    onValueChange={(value: 'entrada' | 'saida') => {
                      setFormData(prev => ({ ...prev, tipo: value }));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="entrada">Entrada</SelectItem>
                      <SelectItem value="saida">Saída</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="caixa">Caixa</Label>
                  <Select 
                    value={formData.caixaId} 
                    onValueChange={(value) => setFormData(prev => ({ ...prev, caixaId: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione a caixa" />
                    </SelectTrigger>
                    <SelectContent>
                      {caixasParaLancar(caixas, editingTransacao?.caixaId).map(caixa => (
                        <SelectItem key={caixa.id} value={caixa.id}>
                          {caixa.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="descricao">Descrição</Label>
                <Input
                  id="descricao"
                  value={formData.descricao}
                  onChange={(e) => setFormData(prev => ({ ...prev, descricao: e.target.value }))}
                  placeholder="Ex: Compra no supermercado, Salário, etc."
                  required
                />
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="valor">Valor</Label>
                  <Input
                    id="valor"
                    type="number"
                    step="0.01"
                    value={formData.valor}
                    onChange={(e) => setFormData(prev => ({ ...prev, valor: e.target.value }))}
                    placeholder="0.00"
                    required
                  />
                </div>
                
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="categoria">Categoria</Label>
                    <div className="flex items-center space-x-2">
                      <Dialog open={isCategoriaDialogOpen} onOpenChange={setIsCategoriaDialogOpen}>
                        <DialogTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 px-2"
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </DialogTrigger>
                        <DialogContent className="sm:max-w-md">
                          <DialogHeader>
                            <DialogTitle>Nova Categoria</DialogTitle>
                            <DialogDescription>
                              Crie uma nova categoria personalizada para suas transações.
                            </DialogDescription>
                          </DialogHeader>
                          <div className="space-y-4">
                            <div className="space-y-2">
                              <Label htmlFor="nova-categoria">Nome da Categoria</Label>
                              <Input
                                id="nova-categoria"
                                value={novaCategoria}
                                onChange={(e) => setNovaCategoria(e.target.value)}
                                placeholder="Ex: Pets, Presentes, Hobbies..."
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAdicionarCategoria();
                                  }
                                }}
                              />
                            </div>
                          </div>
                          <DialogFooter>
                            <Button 
                              type="button" 
                              variant="outline" 
                              onClick={() => {
                                setNovaCategoria('');
                                setIsCategoriaDialogOpen(false);
                              }}
                            >
                              Cancelar
                            </Button>
                            <Button 
                              type="button" 
                              onClick={handleAdicionarCategoria}
                              disabled={!novaCategoria.trim()}
                            >
                              <Tag className="h-4 w-4 mr-2" />
                              Criar Categoria
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>
                      <CategoriasManager onCategoriaSelect={(categoria) => setFormData(prev => ({ ...prev, categoria }))} />
                    </div>
                  </div>
                  <Select 
                    value={formData.categoria} 
                    onValueChange={(value) => setFormData(prev => ({ ...prev, categoria: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione a categoria" />
                    </SelectTrigger>
                    <SelectContent>
                      {categorias.sort((a, b) => a.nome.localeCompare(b.nome)).map(categoria => (
                        <SelectItem key={categoria.id} value={categoria.nome}>
                          {categoria.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="data">Data</Label>
                  <Input
                    id="data"
                    type="date"
                    value={formData.data}
                    onChange={(e) => setFormData(prev => ({ ...prev, data: e.target.value }))}
                    required
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="hora">Hora</Label>
                  <Input
                    id="hora"
                    type="time"
                    value={formData.hora}
                    onChange={(e) => setFormData(prev => ({ ...prev, hora: e.target.value }))}
                    required
                  />
                </div>
              </div>
              
              {/* Flag: não contabilizar no Dashboard */}
              <div className="flex items-center space-x-2">
                <Switch
                  id="incluirNoDashboard"
                  checked={formData.incluirNoDashboard}
                  onCheckedChange={(v) => setFormData(prev => ({ ...prev, incluirNoDashboard: v }))}
                />
                <Label htmlFor="incluirNoDashboard" className="text-sm">
                  Contabilizar esta transação nas entradas/saídas do Dashboard
                </Label>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetForm}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Salvando...' : 'Salvar'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

      <Dialog
        open={isTransferDialogOpen}
        onOpenChange={(open) => {
          if (open) {
            setIsTransferDialogOpen(true);
            return;
          }

          resetTransferForm();
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nova Transferência</DialogTitle>
            <DialogDescription>
              Crie automaticamente uma saída no caixa de origem e uma entrada no caixa de destino.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="caixa-origem">Caixa de Origem</Label>
                <Select
                  value={transferFormData.caixaOrigemId}
                  onValueChange={(value) =>
                    setTransferFormData((prev) => ({ ...prev, caixaOrigemId: value }))
                  }
                >
                  <SelectTrigger id="caixa-origem">
                    <SelectValue placeholder="Selecione a caixa de origem" />
                  </SelectTrigger>
                  <SelectContent>
                    {caixasParaLancar(caixas).map((caixa) => (
                      <SelectItem key={caixa.id} value={caixa.id}>
                        {caixa.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="caixa-destino">Caixa de Destino</Label>
                <Select
                  value={transferFormData.caixaDestinoId}
                  onValueChange={(value) =>
                    setTransferFormData((prev) => ({ ...prev, caixaDestinoId: value }))
                  }
                >
                  <SelectTrigger id="caixa-destino">
                    <SelectValue placeholder="Selecione a caixa de destino" />
                  </SelectTrigger>
                  <SelectContent>
                    {caixasParaLancar(caixas).map((caixa) => (
                      <SelectItem key={caixa.id} value={caixa.id}>
                        {caixa.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="descricao-transferencia">Descrição</Label>
              <Input
                id="descricao-transferencia"
                value={transferFormData.descricao}
                onChange={(e) =>
                  setTransferFormData((prev) => ({ ...prev, descricao: e.target.value }))
                }
                placeholder="Ex: Reserva do mês, reforço do caixa..."
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="valor-transferencia">Valor</Label>
              <Input
                id="valor-transferencia"
                type="number"
                step="0.01"
                min="0"
                value={transferFormData.valor}
                onChange={(e) =>
                  setTransferFormData((prev) => ({ ...prev, valor: e.target.value }))
                }
                placeholder="0.00"
                required
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="data-transferencia">Data</Label>
                <Input
                  id="data-transferencia"
                  type="date"
                  value={transferFormData.data}
                  onChange={(e) =>
                    setTransferFormData((prev) => ({ ...prev, data: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="hora-transferencia">Hora</Label>
                <Input
                  id="hora-transferencia"
                  type="time"
                  value={transferFormData.hora}
                  onChange={(e) =>
                    setTransferFormData((prev) => ({ ...prev, hora: e.target.value }))
                  }
                  required
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={resetTransferForm}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isTransferSubmitting}>
                {isTransferSubmitting ? 'Transferindo...' : 'Transferir'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cabeçalho compacto */}
      <div className="flex flex-col gap-3 pb-2 border-b">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-6 w-6 text-primary" />
            <div>
              <h2 className="text-2xl font-bold">Transações</h2>
              <p className="text-sm text-muted-foreground">Gerencie suas entradas e saídas</p>
            </div>
          </div>
          
          {/* Controles - Desktop/Tablet */}
          <div className="hidden md:flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={openTransferDialog}>
              <ArrowLeftRight className="h-4 w-4 mr-2" />
              Transferência
            </Button>
            <Button 
              size="sm"
              onClick={() => {
                resetForm();
                setIsDialogOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              Nova Transação
            </Button>
          </div>
        </div>
        
        {/* Controles - Mobile */}
        <div className="flex md:hidden items-center gap-2 flex-wrap">
          <Button variant="outline" onClick={openTransferDialog}>
            <ArrowLeftRight className="h-4 w-4 mr-2" />
            Transferência
          </Button>
          <Button 
            onClick={() => {
              resetForm();
              setIsDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4 mr-2" />
            Nova Transação
          </Button>
        </div>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Total Entradas</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              R$ {totalEntradas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Total Saídas</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">
              R$ {totalSaidas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Saldo</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-sm text-muted-foreground mb-1">
              {selectedCaixaId ? 'Saldo do mês (com inicial)' : 'Saldo do mês (todas as caixas)'}
            </div>
            <div className={`text-2xl font-bold ${
              saldoComInicial >= 0 ? 'text-green-600' : 'text-red-600'
            }`}>
              R$ {saldoComInicial.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filtros */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center">
            <Filter className="h-4 w-4 mr-2" />
            Filtros
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col md:flex-row gap-3 md:gap-4">
          {/* Caixa */}
          <Select
            value={selectedCaixaId ?? 'todos'}
            onValueChange={(value) => setSelectedCaixaId(value === 'todos' ? null : value)}
          >
            <SelectTrigger className="w-full md:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas as caixas</SelectItem>
              {caixas.map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filtroTipo} onValueChange={(value: FiltroTipo) => setFiltroTipo(value)}>
            <SelectTrigger className="w-full md:w-48" aria-label="Tipo de transação">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="entrada">Entradas</SelectItem>
              <SelectItem value="saida">Saídas</SelectItem>
              <SelectItem value="esporadico">Gastos esporádicos</SelectItem>
            </SelectContent>
          </Select>
          
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={filtroDe}
              onChange={(e) => setFiltroDe(e.target.value)}
              className="w-full md:w-[165px] md:min-w-[165px] md:max-w-[165px] md:flex-none"
              placeholder="De"
            />
            <span className="text-sm text-muted-foreground">até</span>
          <Input
              type="date"
              value={filtroAte}
              onChange={(e) => setFiltroAte(e.target.value)}
              className="w-full md:w-[165px] md:min-w-[165px] md:max-w-[165px] md:flex-none"
              placeholder="Até"
            />
          </div>
          
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              type="text"
              value={filtroDescricao}
              onChange={(e) => setFiltroDescricao(e.target.value)}
              placeholder="Buscar por descrição..."
              className="pl-10"
            />
          </div>
          
          <Button 
            variant="outline" 
            onClick={() => {
              setFiltroTipo('todos');
              setFiltroDe('');
              setFiltroAte('');
              setFiltroDescricao('');
              setSelectedCaixaId(null);
            }}
            className="w-full md:w-auto"
          >
            Limpar Filtros
          </Button>
        </CardContent>
      </Card>

      {/* Lista de transações */}
      <Card>
        <CardHeader>
          <CardTitle>Histórico de Transações</CardTitle>
          <CardDescription>
            {transacoesOrdenadas.length} transação(ões) encontrada(s)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Versão mobile - Lista de cards */}
          <div className="md:hidden space-y-3">
            {transacoesOrdenadas.map((transacao) => {
              const caixa = caixas.find(c => c.id === transacao.caixaId);
              
              return (
                <div key={transacao.id} className="border rounded-lg p-3 space-y-2">
                  <div className="flex justify-between items-start">
                    <div className="space-y-1">
                      <p className="font-medium">{transacao.descricao}</p>
                      <p className="text-sm text-muted-foreground">{transacao.categoria}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEdit(transacao)}
                        aria-label={`Editar ${transacao.descricao}`}
                        className="text-blue-600 hover:text-blue-700 p-1"
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(transacao)}
                      aria-label={`Excluir ${transacao.descricao}`}
                      className="text-red-600 hover:text-red-700 p-1"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                    </div>
                  </div>
                  
                  <div className="flex justify-between items-center">
                    <div className="flex items-center space-x-2">
                      {renderTipoBadge(transacao)}
                      <span className="text-sm text-muted-foreground">
                        {new Date(transacao.data + 'T00:00:00').toLocaleDateString('pt-BR')} às {transacao.hora}
                      </span>
                    </div>
                    
                    <div className="text-right">
                      <p className={`font-medium ${
                        transacao.tipo === 'entrada' ? 'text-green-600' : 'text-red-600'
                      }`}>
                        R$ {transacao.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {caixa?.nome || 'Caixa não encontrada'}
                      </p>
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
                  <TableHead>Data e Hora</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead>Categoria</TableHead>
                  <TableHead>Caixa</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transacoesOrdenadas.map((transacao) => {
                  const caixa = caixas.find(c => c.id === transacao.caixaId);
                  
                  return (
                    <TableRow key={transacao.id}>
                      <TableCell>
                        <div>
                          <div>{new Date(transacao.data + 'T00:00:00').toLocaleDateString('pt-BR')}</div>
                          <div className="text-sm text-muted-foreground">{transacao.hora}</div>
                        </div>
                      </TableCell>
                      <TableCell>
                        {renderTipoBadge(transacao, 'w-fit')}
                      </TableCell>
                      <TableCell>{transacao.descricao}</TableCell>
                      <TableCell>{transacao.categoria}</TableCell>
                      <TableCell>{caixa?.nome || 'Caixa não encontrada'}</TableCell>
                      <TableCell className={`text-right font-medium ${
                        transacao.tipo === 'entrada' ? 'text-green-600' : 'text-red-600'
                      }`}>
                        R$ {transacao.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(transacao)}
                            aria-label={`Editar ${transacao.descricao}`}
                            className="text-blue-600 hover:text-blue-700"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(transacao)}
                          aria-label={`Excluir ${transacao.descricao}`}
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
          
          {transacoesOrdenadas.length === 0 && (
            <div className="text-center py-8">
              <p className="text-muted-foreground">Nenhuma transação encontrada.</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
