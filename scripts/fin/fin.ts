/**
 * fin — consulta e lança dados do sistema financeiro pela linha de comando.
 *
 *   npx tsx scripts/fin/fin.ts <comando> --ambiente <emulador|homolog|producao> [opções]
 *
 * O ambiente é sempre obrigatório: nunca há um padrão que possa apontar para
 * produção sem querer. A saída é JSON em stdout; a linha de identificação do
 * ambiente vai para stderr.
 *
 * Comandos:
 *   quem                                    quem está conectado e em qual projeto
 *   resumo        [--mes AAAA-MM]           os números do Dashboard
 *   caixas        [--mes AAAA-MM]           caixas com o saldo do mês
 *   categorias
 *   transacoes    [--mes] [--texto] [--tipo entrada|saida] [--caixa] [--categoria]
 *   gastos        [--mes]                   gastos fixos do mês
 *   dividas       [--mes]                   dívidas do mês (sem as inativas)
 *   receitas      [--mes]                   receitas previstas do mês
 *   cartoes
 *   lancar        --tipo entrada|saida --valor 80,50 --descricao "..." --caixa <nome>
 *                 [--categoria <nome>] [--data AAAA-MM-DD] [--hora HH:MM]
 *                 [--fora-do-dashboard] [--simular]
 *
 * Operações (todas aceitam --simular, que mostra o que seria gravado):
 *   pagar-fixo       --descricao <gasto> --caixa <nome> [--valor] [--data] [--hora] [--mes]
 *   alterar-fixo     --descricao <gasto> --valor 146,69 [--mes]          só gasto ainda sem pagamento
 *   criar-fixo       --descricao "..." --valor 500 --categoria <nome> --dia 10 [--mes]
 *   receber          --descricao <receita> --caixa <nome> [--data] [--hora] [--mes]
 *   renomear-receita --descricao <receita> --para "Novo nome" [--mes]
 *   pagar-fatura     --cartao <nome> --valor 350,55 --caixa <nome> [--competencia AAAA-MM] [--data] [--hora]
 *   investir         --investimento <nome> --valor 1000 (negativo = retirada) [--caixa <nome> | --sem-caixa] [--data] [--hora]
 *   excluir          --id <transação> [--mes] --confirmar                 sem --confirmar só mostra
 *   cdi              [--valor 13,65]                                      sem --valor só mostra
 */
import { randomUUID } from 'node:crypto';

import type { Caixa, Categoria } from '../../src/App';
import { AMBIENTES, conectar, encerrar, type Ambiente, type Sessao } from './conexao';

type Opcoes = Record<string, string | true>;

class ErroDeUso extends Error {}

const lerArgumentos = (argv: string[]): { comando: string; opcoes: Opcoes } => {
  const [comando, ...resto] = argv;
  const opcoes: Opcoes = {};
  for (let i = 0; i < resto.length; i++) {
    const atual = resto[i];
    if (!atual.startsWith('--')) throw new ErroDeUso(`Argumento solto: "${atual}".`);
    const chave = atual.slice(2);
    const proximo = resto[i + 1];
    if (proximo === undefined || proximo.startsWith('--')) opcoes[chave] = true;
    else {
      opcoes[chave] = proximo;
      i++;
    }
  }
  return { comando: comando ?? '', opcoes };
};

const texto = (o: Opcoes, chave: string): string | undefined =>
  typeof o[chave] === 'string' ? (o[chave] as string) : undefined;

const obrigatorio = (o: Opcoes, chave: string): string => {
  const v = texto(o, chave);
  if (!v) throw new ErroDeUso(`Falta --${chave}.`);
  return v;
};

/** "80", "80,5", "1.234,56" ou "1234.56". */
const lerValor = (bruto: string): number => {
  const limpo = bruto.replace(/R\$|\s/g, '');
  const normalizado = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo;
  const valor = Number(normalizado);
  if (!Number.isFinite(valor)) throw new ErroDeUso(`Valor inválido: "${bruto}".`);
  return valor;
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const imprimir = (dados: unknown) => process.stdout.write(`${JSON.stringify(dados, null, 2)}\n`);

// ---------------------------------------------------------------------------

const executar = async (sessao: Sessao, comando: string, o: Opcoes) => {
  // Imports depois de conectar: src/lib/firebase lê a configuração ao carregar.
  const leituras = await import('../../src/services/leituras');
  const servico = await import('../../src/services/firebaseService');
  const { calcularResumoDoMes } = await import('../../src/utils/resumoDoMes');
  const { caixaSaldoNoMes } = await import('../../src/utils/cofrinhoCalculations');
  const { caixasDoMes } = await import('../../src/utils/caixasArquivados');
  const { getDividasDoMes } = await import('../../src/utils/monthlyCalculations');
  const { hojeEmBrasilia, horaEmBrasilia, periodoDe } = await import('../../src/utils/datas');
  const { resolverPorNome } = await import('../../src/operacoes/resolver');
  const { planejarLancamento, executarLancamento } = await import('../../src/operacoes/lancamento');
  const contas = await import('../../src/operacoes/contas');
  const investimento = await import('../../src/operacoes/investimento');
  const { ehRecebimentoDa } = await import('../../src/utils/receitas');
  const { PREFIXOS_DE_PAGAMENTO_PREVISTO } = await import('../../src/utils/esporadicos');
  const pagamentosFixos = await import('../../src/utils/pagamentosFixos');

  const { uid } = sessao;
  const mes = texto(o, 'mes') ?? hojeEmBrasilia().slice(0, 7);
  // O saldo do mês depende do histórico desde o valor inicial: mesma janela do app.
  const historicoDeTransacoes = () =>
    leituras.lerTransacoes(uid, leituras.periodosAoRedor(new Date(), leituras.JANELA_MESES.transacoes));
  const arredondar = (v: number) => Math.round(v * 100) / 100;
  /** Campos que a leitura acrescenta para a tela e que não vão de volta ao banco. */
  const semCamposDeTela = <T extends object>(r: T): T => {
    const { dataVencimentoAjustada: _d, ...resto } = r as T & { dataVencimentoAjustada?: unknown };
    return resto as T;
  };
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new ErroDeUso(`Mês inválido: "${mes}". Use AAAA-MM.`);

  switch (comando) {
    case 'quem':
      return imprimir(sessao);

    case 'resumo': {
      const dados = await leituras.carregarDadosFinanceiros(uid);
      return imprimir(calcularResumoDoMes(dados, mes));
    }

    case 'caixas': {
      const dados = await leituras.carregarDadosFinanceiros(uid);
      // Como a tela: arquivados somem do mês do arquivamento em diante.
      return imprimir(
        caixasDoMes(dados.caixas, mes, dados.transacoes).map((c) => ({
          id: c.id,
          nome: c.nome,
          tipo: c.tipo,
          saldoNoMes: Math.round(caixaSaldoNoMes(c, mes, dados.transacoes) * 100) / 100,
        }))
      );
    }

    case 'categorias':
      return imprimir((await leituras.lerCategorias(uid)).map((c) => ({ id: c.id, nome: c.nome })));

    case 'transacoes': {
      const [lista, caixas] = await Promise.all([leituras.lerTransacoes(uid, [mes]), leituras.lerCaixas(uid)]);
      const nomeDoCaixa = new Map(caixas.map((c) => [c.id, c.nome]));
      const tipo = texto(o, 'tipo');
      const termo = texto(o, 'texto')?.toLowerCase();
      const caixa = texto(o, 'caixa') ? resolverPorNome(caixas, texto(o, 'caixa') as string, (c) => c.nome) : undefined;
      const categoria = texto(o, 'categoria')?.toLowerCase();

      const filtradas = lista
        .filter((t) => !tipo || t.tipo === tipo)
        .filter((t) => !termo || t.descricao?.toLowerCase().includes(termo))
        .filter((t) => !caixa || t.caixaId === caixa.id)
        .filter((t) => !categoria || t.categoria?.toLowerCase().includes(categoria))
        .sort((a, b) => `${b.data} ${b.hora ?? ''}`.localeCompare(`${a.data} ${a.hora ?? ''}`));

      const soma = (t: 'entrada' | 'saida') =>
        filtradas.filter((x) => x.tipo === t).reduce((s, x) => s + x.valor, 0);

      return imprimir({
        mes,
        quantidade: filtradas.length,
        totalEntradas: soma('entrada'),
        totalSaidas: soma('saida'),
        transacoes: filtradas.map((t) => ({
          id: t.id,
          data: t.data,
          hora: t.hora,
          tipo: t.tipo,
          valor: t.valor,
          descricao: t.descricao,
          categoria: t.categoria,
          caixa: nomeDoCaixa.get(t.caixaId) ?? t.caixaId,
          ...(t.ignorarDashboard ? { foraDoDashboard: true } : {}),
        })),
      });
    }

    case 'gastos': {
      const lista = await leituras.lerGastosFixos(uid, [mes]);
      return imprimir(
        lista.map((g) => ({
          id: g.id,
          descricao: g.descricao,
          valor: g.valor,
          categoria: g.categoria,
          diaVencimento: g.diaVencimento,
          pago: !!g.pago,
          valorPago: g.valorPago,
        }))
      );
    }

    case 'dividas': {
      const lista = await leituras.lerDividas(uid, leituras.periodosAoRedor(new Date(), leituras.JANELA_MESES.dividas));
      return imprimir(getDividasDoMes(lista, mes));
    }

    case 'receitas':
      return imprimir(await leituras.lerReceitasPrevistas(uid, [mes]));

    case 'cartoes':
      return imprimir(await leituras.lerCartoes(uid));

    case 'lancar': {
      const tipo = obrigatorio(o, 'tipo');
      if (tipo !== 'entrada' && tipo !== 'saida') throw new ErroDeUso('--tipo deve ser entrada ou saida.');

      const [caixas, categorias] = await Promise.all([leituras.lerCaixas(uid), leituras.lerCategorias(uid)]);
      const caixa: Caixa = resolverPorNome(caixas, obrigatorio(o, 'caixa'), (c) => c.nome);
      const categoria: Categoria | undefined = texto(o, 'categoria')
        ? resolverPorNome(categorias, texto(o, 'categoria') as string, (c) => c.nome)
        : undefined;

      const data = texto(o, 'data') ?? hojeEmBrasilia();
      // O saldo do mês depende do histórico desde o valor inicial: mesma janela do app.
      const transacoes = await leituras.lerTransacoes(
        uid,
        leituras.periodosAoRedor(new Date(), leituras.JANELA_MESES.transacoes)
      );

      const plano = planejarLancamento(
        {
          caixaId: caixa.id,
          tipo,
          valor: lerValor(obrigatorio(o, 'valor')),
          descricao: obrigatorio(o, 'descricao'),
          categoria: categoria?.nome,
          data,
          hora: texto(o, 'hora') ?? horaEmBrasilia(),
          incluirNoDashboard: !o['fora-do-dashboard'],
        },
        { caixas, transacoes },
        randomUUID
      );

      const simular = o.simular === true;
      if (!simular) {
        await executarLancamento(plano, {
          saveTransacao: (t) => servico.saveTransacao(uid, t),
        });
      }

      const t = plano.transacao;
      return imprimir({
        gravado: !simular,
        ambiente: sessao.ambiente,
        mes: periodoDe(t.data),
        transacao: t,
        caixa: caixa.nome,
        saldoDoCaixaNoMes: Math.round(plano.saldoDepois * 100) / 100,
        frase:
          `${simular ? '[SIMULAÇÃO] ' : ''}${t.tipo === 'saida' ? 'Saída' : 'Entrada'} de ${brl(t.valor)} ` +
          `"${t.descricao}"${t.categoria ? ` em ${t.categoria}` : ''}, ${caixa.nome}, ${t.data} ${t.hora}. ` +
          `Saldo de ${caixa.nome} no mês: ${brl(plano.saldoDepois)}.`,
      });
    }

    case 'pagar-fixo': {
      const [gastos, caixas, transacoes] = await Promise.all([
        leituras.lerGastosFixos(uid, [mes]),
        leituras.lerCaixas(uid),
        historicoDeTransacoes(),
      ]);
      const gasto = resolverPorNome(gastos, obrigatorio(o, 'descricao'), (g) => g.descricao);
      const caixa = resolverPorNome(caixas, obrigatorio(o, 'caixa'), (c) => c.nome);
      const plano = contas.planejarPagamentoFixo(
        {
          gasto,
          caixaId: caixa.id,
          data: texto(o, 'data') ?? hojeEmBrasilia(),
          hora: texto(o, 'hora') ?? horaEmBrasilia(),
          valor: texto(o, 'valor') ? lerValor(texto(o, 'valor') as string) : undefined,
        },
        { caixas, transacoes },
        randomUUID
      );
      const simular = o.simular === true;
      if (!simular) {
        await servico.saveGastoFixo(uid, plano.gasto);
        await servico.saveTransacao(uid, plano.transacao);
      }
      return imprimir({
        gravado: !simular,
        ambiente: sessao.ambiente,
        gasto: { id: plano.gasto.id, descricao: plano.gasto.descricao, valor: plano.gasto.valor, valorPago: plano.gasto.valorPago, pago: plano.gasto.pago },
        transacao: plano.transacao,
        saldoDoCaixaNoMes: arredondar(plano.saldoDepois),
        frase: `${simular ? '[SIMULAÇÃO] ' : ''}Pago ${brl(plano.transacao.valor)} de "${gasto.descricao}" no ${caixa.nome}, ${plano.transacao.data} ${plano.transacao.hora}. Saldo de ${caixa.nome} no mês: ${brl(plano.saldoDepois)}.`,
      });
    }

    case 'alterar-fixo': {
      const gastos = await leituras.lerGastosFixos(uid, [mes]);
      const gasto = resolverPorNome(gastos, obrigatorio(o, 'descricao'), (g) => g.descricao);
      if (gasto.pago || (gasto.valorPago ?? 0) > 0) {
        throw new ErroDeUso(`${gasto.descricao} já tem pagamento; altere pela tela para não desencontrar o que foi pago.`);
      }
      const valor = lerValor(obrigatorio(o, 'valor'));
      if (valor <= 0) throw new ErroDeUso('O valor precisa ser maior que zero.');
      const atualizado = { ...gasto, valor };
      if (o.simular !== true) await servico.saveGastoFixo(uid, atualizado);
      return imprimir({ gravado: o.simular !== true, ambiente: sessao.ambiente, mes, descricao: gasto.descricao, de: gasto.valor, para: valor });
    }

    case 'criar-fixo': {
      const [gastos, categorias] = await Promise.all([leituras.lerGastosFixos(uid, [mes]), leituras.lerCategorias(uid)]);
      const descricao = obrigatorio(o, 'descricao').trim();
      if (gastos.some((g) => g.descricao.toLowerCase() === descricao.toLowerCase())) {
        throw new ErroDeUso(`Já existe "${descricao}" em ${mes}.`);
      }
      const categoria = resolverPorNome(categorias, obrigatorio(o, 'categoria'), (c) => c.nome);
      const dia = Number(obrigatorio(o, 'dia'));
      if (!Number.isInteger(dia) || dia < 1 || dia > 31) throw new ErroDeUso('--dia deve ser de 1 a 31.');
      const valor = lerValor(obrigatorio(o, 'valor'));
      if (valor <= 0) throw new ErroDeUso('O valor precisa ser maior que zero.');
      const gasto = { id: randomUUID(), descricao, valor, categoria: categoria.nome, diaVencimento: dia, pago: false, fracionado: false, pagamentos: [], valorPago: 0, periodo: mes };
      if (o.simular !== true) await servico.saveGastoFixo(uid, gasto);
      return imprimir({ gravado: o.simular !== true, ambiente: sessao.ambiente, gasto });
    }

    case 'receber': {
      const [receitas, caixas, transacoes] = await Promise.all([
        leituras.lerReceitasPrevistas(uid, [mes]),
        leituras.lerCaixas(uid),
        historicoDeTransacoes(),
      ]);
      const receita = resolverPorNome(receitas, obrigatorio(o, 'descricao'), (r) => r.descricao);
      const caixa = resolverPorNome(caixas, obrigatorio(o, 'caixa'), (c) => c.nome);
      const plano = contas.planejarRecebimento(
        { receita, caixaId: caixa.id, data: texto(o, 'data') ?? hojeEmBrasilia(), hora: texto(o, 'hora') ?? horaEmBrasilia() },
        { caixas, transacoes },
        randomUUID
      );
      const simular = o.simular === true;
      if (!simular) {
        await servico.saveTransacao(uid, plano.transacao);
        await servico.saveReceitaPrevista(uid, semCamposDeTela(plano.receita));
      }
      const saldo = caixaSaldoNoMes(caixa, periodoDe(plano.transacao.data), [...transacoes, plano.transacao]);
      return imprimir({
        gravado: !simular,
        ambiente: sessao.ambiente,
        transacao: plano.transacao,
        saldoDoCaixaNoMes: arredondar(saldo),
        frase: `${simular ? '[SIMULAÇÃO] ' : ''}Recebida "${receita.descricao}", ${brl(receita.valor)} no ${caixa.nome}, ${plano.transacao.data} ${plano.transacao.hora}. Saldo de ${caixa.nome} no mês: ${brl(saldo)}.`,
      });
    }

    case 'renomear-receita': {
      const receitas = await leituras.lerReceitasPrevistas(uid, [mes]);
      const receita = resolverPorNome(receitas, obrigatorio(o, 'descricao'), (r) => r.descricao);
      const para = obrigatorio(o, 'para').trim();
      if (receitas.some((r) => r.id !== receita.id && r.descricao.toLowerCase() === para.toLowerCase())) {
        throw new ErroDeUso(`Já existe a receita "${para}" em ${mes}.`);
      }
      // Recebida antes do receitaId: liga a transação pelo id antes de trocar o
      // nome, senão o app deixaria de reconhecer o recebimento.
      let transacaoLigada: string | null = null;
      if (receita.recebido) {
        const candidatas = (await leituras.lerTransacoes(uid, [mes])).filter((t) => ehRecebimentoDa(receita, t));
        if (candidatas.length !== 1) {
          throw new ErroDeUso(`Achei ${candidatas.length} recebimentos de "${receita.descricao}" em ${mes}; renomeie pela tela.`);
        }
        const t = candidatas[0];
        if (!t.receitaId) {
          transacaoLigada = t.id;
          if (o.simular !== true) await servico.saveTransacao(uid, { ...t, receitaId: receita.id });
        }
      }
      if (o.simular !== true) await servico.saveReceitaPrevista(uid, semCamposDeTela({ ...receita, descricao: para }));
      return imprimir({ gravado: o.simular !== true, ambiente: sessao.ambiente, mes, de: receita.descricao, para, transacaoLigada });
    }

    case 'pagar-fatura': {
      const [cartoes, caixas, transacoes] = await Promise.all([leituras.lerCartoes(uid), leituras.lerCaixas(uid), historicoDeTransacoes()]);
      const cartao = resolverPorNome(cartoes, obrigatorio(o, 'cartao'), (c) => c.nome);
      const caixa = resolverPorNome(caixas, obrigatorio(o, 'caixa'), (c) => c.nome);
      const plano = contas.planejarPagamentoFatura(
        {
          cartao,
          periodo: texto(o, 'competencia') ?? mes,
          valor: lerValor(obrigatorio(o, 'valor')),
          caixaId: caixa.id,
          data: texto(o, 'data') ?? hojeEmBrasilia(),
          hora: texto(o, 'hora') ?? horaEmBrasilia(),
        },
        { caixas, transacoes },
        randomUUID
      );
      const simular = o.simular === true;
      if (!simular) await servico.saveTransacao(uid, plano.transacao);
      return imprimir({
        gravado: !simular,
        ambiente: sessao.ambiente,
        transacao: plano.transacao,
        saldoDoCaixaNoMes: arredondar(plano.saldoDepois),
        frase: `${simular ? '[SIMULAÇÃO] ' : ''}Fatura ${cartao.nome} (${plano.transacao.referencePeriod}) paga: ${brl(plano.transacao.valor)} do ${caixa.nome}. Saldo de ${caixa.nome} no mês: ${brl(plano.saldoDepois)}.`,
      });
    }

    case 'investir': {
      const [cofrinhos, caixas, transacoes] = await Promise.all([leituras.lerCofrinhos(uid), leituras.lerCaixas(uid), historicoDeTransacoes()]);
      const cofrinho = resolverPorNome(cofrinhos, obrigatorio(o, 'investimento'), (c) => c.nome);
      let caixaId: string | null = null;
      if (o['sem-caixa'] !== true) caixaId = resolverPorNome(caixas, obrigatorio(o, 'caixa'), (c) => c.nome).id;
      const plano = investimento.planejarMovimentoInvestimento(
        {
          cofrinho,
          valor: lerValor(obrigatorio(o, 'valor')),
          data: texto(o, 'data') ?? hojeEmBrasilia(),
          hora: texto(o, 'hora') ?? horaEmBrasilia(),
          caixaId,
        },
        { caixas, transacoes },
        randomUUID
      );
      const simular = o.simular === true;
      if (!simular) {
        await investimento.executarMovimentoInvestimento(plano, {
          saveTransacao: (t) => servico.saveTransacao(uid, t),
          saveCofrinho: (c) => servico.saveCofrinho(uid, c),
          saveCofrinhoMovimento: (id, m) => servico.saveCofrinhoMovimento(uid, id, m),
        });
      }
      return imprimir({ gravado: !simular, ambiente: sessao.ambiente, investimento: { nome: plano.cofrinho.nome, saldo: plano.cofrinho.saldo }, movimento: plano.movimento, transacao: plano.transacao ?? null });
    }

    case 'cdi': {
      const { CDI_ANUAL_PADRAO } = await import('../../src/utils/cofrinhoCalculations');
      const atual = await leituras.lerConfiguracoes(uid);
      const bruto = texto(o, 'valor');
      if (!bruto) {
        return imprimir({
          ambiente: sessao.ambiente,
          cdiAnual: atual.cdiAnual ?? CDI_ANUAL_PADRAO,
          informadoEm: atual.cdiAnual != null ? atual.cdiAtualizadoEm ?? null : null,
          padrao: atual.cdiAnual == null,
        });
      }
      const valor = lerValor(bruto);
      if (valor <= 0 || valor > 100) throw new ErroDeUso('O CDI vai em % ao ano, por exemplo 13,65.');
      const simular = o.simular === true;
      if (!simular) await servico.saveConfiguracoes(uid, { cdiAnual: valor, cdiAtualizadoEm: hojeEmBrasilia() });
      return imprimir({ gravado: !simular, ambiente: sessao.ambiente, de: atual.cdiAnual ?? null, para: valor });
    }

    case 'excluir': {
      const id = obrigatorio(o, 'id');
      const periodo = texto(o, 'mes') ?? mes;
      const t = (await leituras.lerTransacoes(uid, [periodo])).find((x) => x.id === id);
      if (!t) throw new ErroDeUso(`Transação ${id} não encontrada em ${periodo}.`);
      // Pagamento de gasto fixo: desfeito junto, como na tela.
      const pagamentoFixo = pagamentosFixos.pagamentoDaTransacao(await leituras.lerGastosFixos(uid, [periodo]), t);
      const ehOutroVinculo =
        !pagamentoFixo &&
        (t.transferenciaId || t.referenceCardId || t.receitaId || t.descricao?.startsWith('Receita recebida:') ||
          (await leituras.lerCofrinhos(uid)).some(
            (c) =>
              c.transacaoAplicacaoId === t.id ||
              (c.aportes || []).some((a) => a.transacaoId === t.id) ||
              (/^(Aporte|Retirada) investimento: /.test(t.descricao || '') && (t.descricao || '').endsWith(`: ${c.nome}`))
          ) ||
          PREFIXOS_DE_PAGAMENTO_PREVISTO.some((p) => t.descricao?.startsWith(p)));
      if (ehOutroVinculo) {
        throw new ErroDeUso('Essa transação é pagamento, recebimento, investimento ou transferência: desfaça pela tela, que ajusta a conta ligada a ela.');
      }
      // Gêmea antiga (dívida esporádica criada junto com a transação).
      const gemeas = (await leituras.lerDividas(uid, [periodo])).filter(
        (d) => d.criadaViaTransacao && d.descricao === t.descricao && Math.abs(d.valorTotal - t.valor) < 0.005 && d.dataVencimento === t.data
      );
      const confirmar = o.confirmar === true;
      if (confirmar) {
        await servico.deleteTransacao(uid, t.id, periodo);
        if (gemeas.length === 1) await servico.deleteDivida(uid, gemeas[0].id, periodo);
        if (pagamentoFixo) {
          await servico.saveGastoFixo(uid, pagamentosFixos.semPagamento(pagamentoFixo.gasto, pagamentoFixo.pagamento.id));
        }
      }
      // A cópia completa vai na saída, para poder restaurar.
      return imprimir({
        excluido: confirmar,
        ambiente: sessao.ambiente,
        copia: {
          transacao: t,
          dividaGemea: gemeas.length === 1 ? gemeas[0] : null,
          gastoFixoAntes: pagamentoFixo ? pagamentoFixo.gasto : null,
        },
      });
    }

    default:
      throw new ErroDeUso(comando ? `Comando desconhecido: "${comando}".` : 'Informe um comando.');
  }
};

const principal = async () => {
  let conectado = false;
  try {
    const { comando, opcoes } = lerArgumentos(process.argv.slice(2));
    const ambiente = texto(opcoes, 'ambiente');
    if (!ambiente || !(AMBIENTES as readonly string[]).includes(ambiente)) {
      throw new ErroDeUso(`Informe --ambiente (${AMBIENTES.join(' | ')}).`);
    }

    const sessao = await conectar(ambiente as Ambiente);
    conectado = true;
    process.stderr.write(`[fin] ${sessao.ambiente} · ${sessao.projeto} · ${sessao.email}\n`);

    await executar(sessao, comando, opcoes);
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    process.stdout.write(`${JSON.stringify({ erro: mensagem }, null, 2)}\n`);
    process.exitCode = 1;
  } finally {
    if (conectado) await encerrar().catch(() => undefined);
  }
  // O SDK do Firebase mantém timers vivos; sair explicitamente.
  process.exit(process.exitCode ?? 0);
};

void principal();
