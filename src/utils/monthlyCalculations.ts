import { Divida, CompraCartao, CartaoCredito, Transacao } from '../App';
import { parseYYYYMM, parseYYYYMMDDtoYM, ymToIndex } from './datas';

// Reexportados por compatibilidade: a definição única vive em ./datas.
export { parseYYYYMM, parseYYYYMMDDtoYM, ymToIndex };

/**
 * Uma dívida, ou uma compra de cartão já convertida em dívida por
 * mapPurchasesAsDividas. A união com CompraCartao que havia aqui era enganosa:
 * CompraCartao não tem `tipo` nem `dataVencimento`, e nenhum chamador passa uma
 * compra crua — todos convertem antes.
 */
export type DividaOuCompra = Divida & { startMonth?: string };

// Função para calcular valor devido no mês
export const getMonthlyDue = (d: DividaOuCompra, selectedMonth: string): number => {
  // Estrutura nova: um documento por competência. O período é a resposta final —
  // se não é o mês pedido, não há nada devido. Cair no fallback abaixo faria uma
  // parcela de 48 meses responder por todos os 48, e não só pelo seu mês.
  if ((d as any).periodo) {
    if ((d as any).periodo !== selectedMonth) return 0;
    if (d.tipo === 'parcelada') {
      // Para parceladas, usar valorParcela diretamente
      return (d.valorParcela || 0);
    }
    // Para não parceladas, usar valorTotal
    return (d.valorTotal || 0);
  }

  // Fallback: lógica antiga para dívidas sem período (compatibilidade)
  if (d.tipo === 'parcelada') {
    const startYM = parseYYYYMMDDtoYM(d.dataVencimento);
    const selectedYM = parseYYYYMM(selectedMonth);
    const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(startYM.y, startYM.m);
    if (idx < 0 || idx >= d.parcelas) return 0;
    const base = d.valorParcela;
    const delta = Math.round(d.valorTotal * 100) - Math.round(base * 100) * d.parcelas;
    const isLast = idx === d.parcelas - 1;
    const valor = base + (isLast ? delta / 100 : 0);
    return Math.max(0, valor);
  }
  
  // Para dívidas não parceladas, verificar se vence no mês selecionado.
  // Lê a competência do próprio texto: construir um Date aqui jogaria uma
  // dívida do dia 1 para o mês anterior.
  const { y: anoVencimento, m: mesVencimento } = parseYYYYMMDDtoYM(d.dataVencimento);
  const [anoSelecionado, mesSelecionado] = selectedMonth.split('-').map(Number);
  if (mesVencimento === mesSelecionado && anoVencimento === anoSelecionado) {
    return d.valorTotal;
  }
  return 0;
};

// Função para calcular valor pago no mês (baseado em valorPago quando disponível, senão parcelasPagas)
export const getMonthlyPaid = (d: DividaOuCompra, transacoes: any[], selectedMonth: string, _cartoes?: any[]): number => {
  // Se tem valorPago, usar ele (prioridade para compras de cartão e dívidas com valorPago)
  const valorPagoTotal = (d as any).valorPago;
  const hasValorPago = valorPagoTotal !== undefined && valorPagoTotal !== null;
  
  // Para dívidas parceladas: usar valorPago se disponível, senão calcular baseado em parcelasPagas
  if (d.tipo === 'parcelada' && d.parcelas > 1) {
    const totalParcelas = d.parcelas || 1;
    const valorParcela = d.valorParcela || (d.valorTotal / totalParcelas);
    
    // Para o mês selecionado, calcular o valor devido da parcela deste mês
    const startYM = parseYYYYMMDDtoYM(d.dataVencimento);
    const selectedYM = parseYYYYMM(selectedMonth);
    const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(startYM.y, startYM.m);
    
    // Se não tem parcela neste mês, retornar 0
    if (idx < 0 || idx >= totalParcelas) {
      return 0;
    }
    
    // Calcular valor da parcela deste mês
    const base = valorParcela;
    const isLast = idx === totalParcelas - 1;
    const delta = Math.round(d.valorTotal * 100) - Math.round(valorParcela * 100) * totalParcelas;
    const valorParcelaMes = base + (isLast ? delta / 100 : 0);
    
    // Se tem valorPago, usar ele para calcular quanto foi pago desta parcela
    if (hasValorPago) {
      // Calcular quanto foi pago até esta parcela (incluindo)
      let valorPagoAteEstaParcela = 0;
      for (let i = 0; i <= idx && i < totalParcelas; i++) {
        const isLastParcela = i === totalParcelas - 1;
        const valorParcelaI = base + (isLastParcela ? delta / 100 : 0);
        valorPagoAteEstaParcela += valorParcelaI;
      }
      
      // Se o valorPago é suficiente para pagar até esta parcela, retornar o valor da parcela
      if (valorPagoTotal >= valorPagoAteEstaParcela) {
        return valorParcelaMes;
      }
      
      // Se o valorPago é suficiente para pagar parcialmente esta parcela
      const valorPagoAteParcelaAnterior = valorPagoAteEstaParcela - valorParcelaMes;
      if (valorPagoTotal > valorPagoAteParcelaAnterior) {
        return valorPagoTotal - valorPagoAteParcelaAnterior;
      }
      
      // Parcela não foi paga
      return 0;
    }
    
    // Fallback: usar parcelasPagas (compatibilidade com dados antigos)
    const parcelasPagas = d.parcelasPagas || 0;
    
    // Se a parcela deste mês foi paga (idx < parcelasPagas), retornar valor da parcela
    if (idx < parcelasPagas) {
      return valorParcelaMes;
    }
    
    return 0;
  }
  
  // Para compras de cartão mapeadas como dívidas: usar valorPago
  if ((d.id && d.id.includes('purchase:')) || (d as any).cardId) {
    const valorPago = (d as any).valorPago || 0;
    const totalParcelas = d.parcelas || 1;
    const valorParcela = d.valorParcela || (d.valorTotal / totalParcelas);
    
    // Para o mês selecionado, calcular o valor devido da parcela deste mês
    // Usar startMonth se disponível, senão usar dataVencimento
    let startYM;
    if ((d as any).startMonth) {
      startYM = parseYYYYMM((d as any).startMonth);
    } else {
      startYM = parseYYYYMMDDtoYM(d.dataVencimento);
    }
    const selectedYM = parseYYYYMM(selectedMonth);
    const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(startYM.y, startYM.m);
    
    // Se não tem parcela neste mês, retornar 0
    if (idx < 0 || idx >= totalParcelas) {
      return 0;
    }
    
    // Calcular valor da parcela deste mês
    const base = valorParcela;
    const isLast = idx === totalParcelas - 1;
    const delta = Math.round(d.valorTotal * 100) - Math.round(valorParcela * 100) * totalParcelas;
    const valorParcelaMes = base + (isLast ? delta / 100 : 0);
    
    // Calcular quanto foi pago até esta parcela (incluindo)
    let valorPagoAteEstaParcela = 0;
    for (let i = 0; i <= idx && i < totalParcelas; i++) {
      const isLastParcela = i === totalParcelas - 1;
      const valorParcelaI = base + (isLastParcela ? delta / 100 : 0);
      valorPagoAteEstaParcela += valorParcelaI;
    }
    
    // Se o valorPago é suficiente para pagar até esta parcela, retornar o valor da parcela
    if (valorPago >= valorPagoAteEstaParcela) {
      return valorParcelaMes;
    }
    
    // Se o valorPago é suficiente para pagar parcialmente esta parcela
    const valorPagoAteParcelaAnterior = valorPagoAteEstaParcela - valorParcelaMes;
    if (valorPago > valorPagoAteParcelaAnterior) {
      return valorPago - valorPagoAteParcelaAnterior;
    }
    
    // Parcela não foi paga
    return 0;
  }
  
  // Para dívidas à vista (tipo 'total'): usar valorPago diretamente
  const valorPago = (d as any).valorPago || 0;
  const valorDue = getMonthlyDue(d, selectedMonth);
  
  // Se o valor pago é maior ou igual ao valor devido, retornar o valor devido
  if (valorPago >= valorDue) {
    return valorDue;
  }
  
  // Caso contrário, retornar o valor pago (pagamento parcial)
  return valorPago;
};

/**
 * Parcela de uma compra de cartão que cai no mês (à vista conta como parcela
 * única). Paga ou não, é gasto do mês: quitar a fatura não tira a compra da
 * conta. A diferença de arredondamento vai na última parcela.
 */
export const parcelaDaCompraNoMes = (
  c: CompraCartao,
  mes: string
): { idx: number; valor: number; paga: boolean } | null => {
  if (!c.startMonth) return null;
  const { y, m } = parseYYYYMM(mes);
  const [sy, sm] = c.startMonth.split('-').map(Number);
  const idx = ymToIndex(y, m) - ymToIndex(sy, sm);
  const total = c.parcelas || 1;
  if (idx < 0 || idx >= total) return null;
  const base = c.valorParcela || c.valorTotal / total;
  const delta = Math.round(c.valorTotal * 100) - Math.round(base * 100) * total;
  const valor = Math.round((base + (idx === total - 1 ? delta / 100 : 0)) * 100) / 100;
  return { idx, valor, paga: idx < (c.parcelasPagas || 0) };
};

/** Total do cartão no mês: soma das parcelas que caem nele, à vista incluída. */
export const totalCartaoNoMes = (compras: CompraCartao[], mes: string): number =>
  compras.reduce((s, c) => s + (parcelaDaCompraNoMes(c, mes)?.valor || 0), 0);

const mesDoIndice = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

/**
 * Quanto já foi pago de cada compra de cartão. Pagar a fatura grava um
 * lançamento (referenceCardId + referencePeriod), não mexe na compra; então a
 * parte paga de cada fatura é repartida entre as parcelas daquele mês. Vale o
 * maior entre isso e o que a própria compra registra (dados antigos).
 */
export const pagoDasCompras = (compras: CompraCartao[], transacoes: Transacao[] = []): Map<string, number> => {
  const chave = (cardId: string, mes: string) => `${cardId}|${mes}`;
  const pagoNaFatura = new Map<string, number>();
  transacoes.forEach((t) => {
    if (t.tipo !== 'saida' || !t.referenceCardId || !t.referencePeriod) return;
    const k = chave(t.referenceCardId, t.referencePeriod);
    pagoNaFatura.set(k, (pagoNaFatura.get(k) || 0) + (t.valor || 0));
  });

  const parcelasDe = (c: CompraCartao) => {
    if (!c.startMonth) return [];
    const [sy, sm] = c.startMonth.split('-').map(Number);
    const inicio = ymToIndex(sy, sm);
    return Array.from({ length: c.parcelas || 1 }, (_, i) => {
      const mes = mesDoIndice(inicio + i);
      return { mes, valor: parcelaDaCompraNoMes(c, mes)?.valor || 0 };
    });
  };

  const totalDaFatura = new Map<string, number>();
  compras.forEach((c) =>
    parcelasDe(c).forEach(({ mes, valor }) => {
      const k = chave(c.cardId, mes);
      totalDaFatura.set(k, (totalDaFatura.get(k) || 0) + valor);
    })
  );

  const resultado = new Map<string, number>();
  compras.forEach((c) => {
    const total = c.valorTotal || 0;
    const n = c.parcelas || 1;
    const pelaFatura = parcelasDe(c).reduce((s, { mes, valor }) => {
      const k = chave(c.cardId, mes);
      const fatura = totalDaFatura.get(k) || 0;
      const fracao = fatura > 0 ? Math.min(1, (pagoNaFatura.get(k) || 0) / fatura) : 0;
      return s + valor * fracao;
    }, 0);
    const peloRegistro = Math.max(c.valorPago || 0, (c.parcelasPagas || 0) * (c.valorParcela || total / n));
    resultado.set(c.id, Math.min(total, Math.round(Math.max(pelaFatura, peloRegistro) * 100) / 100));
  });
  return resultado;
};

/**
 * Quanto do limite do cartão está tomado: o que falta pagar de todas as compras
 * dele, como num cartão de verdade. Pagar a fatura libera o limite.
 */
export const limiteUsadoDoCartao = (cardId: string, compras: CompraCartao[], transacoes: Transacao[] = []): number => {
  const doCartao = compras.filter((c) => c.cardId === cardId);
  const pagos = pagoDasCompras(doCartao, transacoes);
  const usado = doCartao.reduce((s, c) => s + Math.max(0, (c.valorTotal || 0) - (pagos.get(c.id) || 0)), 0);
  return Math.round(usado * 100) / 100;
};

// Função para mapear compras de cartão como dívidas
export const mapPurchasesAsDividas = (
  comprasCartao: CompraCartao[], 
  cartoes: CartaoCredito[], 
  selectedMonth: string
): Divida[] => {
  const [anoSelecionado, mesSelecionado] = selectedMonth.split('-').map(Number);
  
  return comprasCartao.map((c) => {
    const card = cartoes.find(x => x.id === c.cardId);
    const dueDay = (card?.diaVencimento ?? c.startDay ?? 5);
    const parcelasPagasAtualizadas = c.parcelasPagas || 0;
    const totalParcelas = c.parcelas || 1;
    const valorParcelaBase = c.valorParcela || (c.valorTotal / totalParcelas);
    const valorTotalCalculado = Math.max(
      c.valorTotal || 0,
      // proteção contra arredondamento: soma das parcelas
      (valorParcelaBase * totalParcelas)
    );
    // Valor pago real: considera tanto o campo salvo quanto o que seria pago pelas parcelasPagas
    const valorPagoAtual = Math.max(
      c.valorPago || 0,
      parcelasPagasAtualizadas * valorParcelaBase
    );
    const isFullyPaid =
      parcelasPagasAtualizadas >= totalParcelas ||
      Math.round((valorPagoAtual || 0) * 100) >= Math.round(valorTotalCalculado * 100);
    
    // Verificar se esta compra tem parcela no mês selecionado
    const selectedYM = parseYYYYMM(selectedMonth);
    const [sy, sm] = c.startMonth.split('-').map(Number);
    const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(sy, sm);
    const temParcelaNoMes = idx >= 0 && idx < totalParcelas;
    
    // Se não tem parcela no mês ou a compra já foi totalmente quitada,
    // retornar dívida com valor 0 (será filtrada dos totais do mês)
    if (!temParcelaNoMes || isFullyPaid) {
      return {
        id: `purchase:${c.id}`,
        descricao: `Cartão ${card?.nome || 'Desconhecido'}: ${c.descricao}`,
        valorTotal: 0,
        valorPago: valorPagoAtual,
        parcelasPagas: parcelasPagasAtualizadas,
        parcelas: c.parcelas,
        valorParcela: 0,
        dataVencimento: `${anoSelecionado}-${String(mesSelecionado).padStart(2,'0')}-${String(dueDay).padStart(2,'0')}`,
        categoria: 'Cartão de Crédito',
        tipo: c.parcelas > 1 ? 'parcelada' : 'total',
        pago: false,
        cardId: c.cardId,
        startMonth: c.startMonth, // Preservar startMonth original
      } as any;
    }
    
    // Ajustar data de vencimento para o mês selecionado
    const dataVencimentoAjustada = `${anoSelecionado}-${String(mesSelecionado).padStart(2,'0')}-${String(dueDay).padStart(2,'0')}`;
    
    return {
      id: `purchase:${c.id}`,
      descricao: `Cartão ${card?.nome || 'Desconhecido'}: ${c.descricao}`,
      valorTotal: c.valorTotal, // Manter valorTotal completo para cálculo correto
      valorPago: valorPagoAtual, // Usar valorPago diretamente da compra
      parcelasPagas: parcelasPagasAtualizadas,
      parcelas: c.parcelas,
      valorParcela: c.valorParcela,
      dataVencimento: dataVencimentoAjustada,
      categoria: 'Cartão de Crédito',
      tipo: c.parcelas > 1 ? 'parcelada' : 'total',
      pago: false, // Adicionar campo pago para compatibilidade
      cardId: c.cardId, // Incluir cardId para referência
      startMonth: c.startMonth, // Preservar startMonth original para cálculo correto
    } as any;
  });
};

// Função para calcular restante do mês de um item individual
const getMonthlyRemaining = (d: DividaOuCompra, selectedMonth: string): number => {
  const valorDue = getMonthlyDue(d, selectedMonth);
  if (valorDue === 0) return 0;
  
  // Calcular valor da parcela do mês
  let valorParcelaMes = valorDue;
  
  // Para dívidas parceladas ou compras de cartão, calcular o valor exato da parcela do mês
  if (d.tipo === 'parcelada' && d.parcelas > 1) {
    const totalParcelas = d.parcelas || 1;
    const valorParcela = d.valorParcela || (d.valorTotal / totalParcelas);
    
    // Calcular índice da parcela do mês
    let startYM;
    if ((d as any).startMonth) {
      startYM = parseYYYYMM((d as any).startMonth);
    } else {
      startYM = parseYYYYMMDDtoYM(d.dataVencimento);
    }
    const selectedYM = parseYYYYMM(selectedMonth);
    const idx = ymToIndex(selectedYM.y, selectedYM.m) - ymToIndex(startYM.y, startYM.m);
    
    if (idx < 0 || idx >= totalParcelas) return 0;
    
    // Calcular valor da parcela deste mês
    const base = valorParcela;
    const isLast = idx === totalParcelas - 1;
    const delta = Math.round(d.valorTotal * 100) - Math.round(valorParcela * 100) * totalParcelas;
    valorParcelaMes = base + (isLast ? delta / 100 : 0);
  }
  
  // Obter valorPago (pode ser 0 se não tiver)
  const valorPago = (d as any).valorPago || 0;
  
  // Lógica simples: se valorPago >= valorParcelaMes, restante = 0
  // Caso contrário, restante = valorParcelaMes - valorPago
  if (valorPago >= valorParcelaMes) {
    return 0;
  }
  
  return valorParcelaMes - valorPago;
};

// Função principal para calcular totais mensais
/**
 * Dívidas que pertencem ao mês informado.
 * Exclui parcelas inativas (soft delete aplicado quando uma dívida é quitada
 * antecipadamente) — elas continuam no banco, mas não devem entrar em nenhum cálculo.
 */
export const getDividasDoMes = <T extends Divida>(dividas: T[], selectedMonth: string): T[] => {
  const { y: selY, m: selM } = parseYYYYMM(selectedMonth);
  return dividas.filter((d) => {
    if (d.inativa) return false;

    // Estrutura nova: um documento por período
    if (d.periodo) {
      return d.periodo === selectedMonth;
    }

    // Compatibilidade: dívidas antigas sem período
    if (d.tipo === 'parcelada') {
      const startYM = parseYYYYMMDDtoYM(d.dataVencimento);
      const idx = ymToIndex(selY, selM) - ymToIndex(startYM.y, startYM.m);
      return idx >= 0 && idx < d.parcelas;
    }

    const { y: y0, m: m0 } = parseYYYYMMDDtoYM(d.dataVencimento);
    return y0 === selY && m0 === selM;
  });
};

export const calculateMonthlyTotals = (
  dividas: Divida[],
  comprasCartao: CompraCartao[],
  cartoes: CartaoCredito[],
  selectedMonth: string,
  transacoes: any[] = []
) => {
  const activeDividas = dividas.filter(d => !d.inativa);
  const purchasesAsDividas = mapPurchasesAsDividas(comprasCartao, cartoes, selectedMonth);
  
  // Totais das dívidas originais
  const monthlyTotalDividas = activeDividas.reduce((sum, d) => sum + getMonthlyDue(d, selectedMonth), 0);
  const monthlyPaidDividas = activeDividas.reduce((sum, d) => sum + getMonthlyPaid(d, transacoes, selectedMonth, cartoes), 0);
  
  // Totais incluindo compras de cartão
  const monthlyTotal = monthlyTotalDividas + purchasesAsDividas.reduce((sum, d) => sum + getMonthlyDue(d, selectedMonth), 0);
  const monthlyPaid = monthlyPaidDividas + purchasesAsDividas.reduce((sum, d) => sum + getMonthlyPaid(d, transacoes, selectedMonth, cartoes), 0);
  
  // Calcular restante do mês somando o restante de cada item individual
  // Isso garante que o cálculo seja baseado em valorPago e valorParcela de cada item
  const remainingDividas = activeDividas.reduce((sum, d) => sum + getMonthlyRemaining(d, selectedMonth), 0);
  const remainingPurchases = purchasesAsDividas.reduce((sum, d) => sum + getMonthlyRemaining(d, selectedMonth), 0);
  const monthlyRemaining = remainingDividas + remainingPurchases;
  
  const monthlyCount = activeDividas.filter(d => getMonthlyDue(d, selectedMonth) > 0).length + 
    purchasesAsDividas.filter(d => getMonthlyDue(d, selectedMonth) > 0).length;

  return {
    monthlyTotal,
    monthlyPaid,
    monthlyRemaining,
    monthlyCount,
    purchasesAsDividas,
    monthlyTotalDividas,
    monthlyPaidDividas
  };
};
