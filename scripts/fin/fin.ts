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
 *                 [--fora-do-dashboard] [--sem-divida] [--simular]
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

  const { uid } = sessao;
  const mes = texto(o, 'mes') ?? hojeEmBrasilia().slice(0, 7);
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
          adicionarDivida: !o['sem-divida'],
        },
        { caixas, transacoes },
        randomUUID
      );

      const simular = o.simular === true;
      if (!simular) {
        await executarLancamento(plano, {
          saveCaixa: (c) => servico.saveCaixa(uid, c),
          saveTransacao: (t) => servico.saveTransacao(uid, t),
          saveDivida: (d) => servico.saveDivida(uid, d),
        });
      }

      const t = plano.transacao;
      return imprimir({
        gravado: !simular,
        ambiente: sessao.ambiente,
        mes: periodoDe(t.data),
        transacao: t,
        divida: plano.divida ?? null,
        caixa: caixa.nome,
        saldoDoCaixaNoMes: Math.round(plano.saldoDepois * 100) / 100,
        frase:
          `${simular ? '[SIMULAÇÃO] ' : ''}${t.tipo === 'saida' ? 'Saída' : 'Entrada'} de ${brl(t.valor)} ` +
          `"${t.descricao}"${t.categoria ? ` em ${t.categoria}` : ''}, ${caixa.nome}, ${t.data} ${t.hora}. ` +
          `Saldo de ${caixa.nome} no mês: ${brl(plano.saldoDepois)}.`,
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
