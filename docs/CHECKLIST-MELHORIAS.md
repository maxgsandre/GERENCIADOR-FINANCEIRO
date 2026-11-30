# Checklist de melhorias — Gerenciador Financeiro

Levantamento feito em 05/10/2026 a partir de uma análise do código e dos dados reais
(backup de 10/09/2026). Cada item aponta onde está o problema e como validar a correção.

A ordem é proposital: a **Fase 1 monta a rede de segurança** antes de mexer em regra de
negócio. O bug que motivou essa revisão — parcelas inativas somadas no Dashboard — teria
sido pego por um teste de dez linhas.

**Legenda de prioridade:** 🔴 crítico · 🟡 relevante · 🔵 dívida técnica

## Estado

| | |
| --- | --- |
| Testes de unidade | 93 |
| Testes end-to-end | 28 |
| Erros de TypeScript | 0 (eram 84) |
| Avisos de ESLint | 42 (eram 258) |
| Modo `strict` | ativo |

Fases 1 a 5 concluídas. Na fase 6 restam dois itens parciais (6.2 e 6.4) e um
adiado por decisão (6.5), todos documentados com o motivo.

---

## Fase 1 — Rede de segurança (testes e CI)

Referência: o projeto `fichas-onprime` já usa Vitest para unidade, Playwright para
end-to-end e GitHub Actions encadeando os dois. O padrão é reaproveitável aqui.

### 1.1 Vitest para a lógica pura 🔴 — ✅ concluído

- [x] Instalar `vitest` e criar `vitest.config.ts` (ambiente `node`, sem jsdom por ora).
- [x] Adicionar os scripts `test` (`vitest run`) e `test:watch` (`vitest`) no `package.json`.
- [x] Cobrir `src/utils/monthlyCalculations.ts`:
  - `getDividasDoMes` ignora parcelas com `inativa: true`.
  - `getDividasDoMes` respeita `periodo` e também o caminho legado sem `periodo`.
  - `getMonthlyDue` devolve `valorParcela` para parcelada e `valorTotal` para esporádica.
  - `getMonthlyDue` ajusta os centavos na última parcela.
- [x] Cobrir `src/utils/cofrinhoCalculations.ts`:
  - `initialForMonth` propaga o saldo quando o mês não tem valor inicial cadastrado.
  - `caixaSaldoNoMes` = inicial + extrato do mês.
- [x] Cobrir `src/utils/exportXlsx.ts`:
  - O total de "dívidas em aberto" soma `valorParcela`, nunca `valorTotal`
    (regressão do bug que inflava o número para R$ 841 mil).
- [x] Criar um teste de fuso dedicado, no espírito do `timezone.test.ts` do
  `fichas-onprime`, fixando `TZ=America/Sao_Paulo` e travando a regra de que data
  `YYYY-MM-DD` sempre vira `T00:00:00` local.

**Por que primeiro:** essas quatro áreas concentram todos os bugs de cálculo já
encontrados e nenhuma delas toca o Firebase — dá pra testar sem infraestrutura nenhuma.

### 1.2 CI no GitHub Actions 🔴 — ✅ concluído

- [x] Criar `.github/workflows/ci.yml` disparando em push e PR para `main` e `homolog`.
- [x] Job de verificação: `npm ci` → `npm run lint` → `npm test` → `npm run build`.
- [x] Usar `concurrency` com `cancel-in-progress` para um push novo cancelar o anterior.
- [x] ~~Definir as variáveis `VITE_FIREBASE_*` como valores de fachada no CI.~~
  Verificado: não é necessário. O Vite substitui `import.meta.env.VITE_*` por
  `undefined` quando a variável não existe e o build conclui normalmente. O passo
  valida que o projeto compila, não a configuração de produção.

### 1.3 Emulador do Firebase (pré-requisito do E2E) 🟡 — ✅ concluído

- [x] Adicionar `firebase.json` configurando os emuladores de Auth (9099) e Firestore (8080).
- [x] ~~Adicionar `firebase-tools` como dependência de desenvolvimento.~~
  Decidido não adicionar: carrega centenas de MB em dependências transitivas e o CI
  não usa o emulador, então pesaria todo `npm ci` sem contrapartida. O requisito
  (instalação global, Java 11+) ficou documentado no README. Quando o E2E entrar,
  ele passa a viver no pacote `e2e/`, como no `fichas-onprime`.
- [x] Criar um script de seed que popule o emulador com um cenário conhecido
  (um caixa, uma dívida parcelada, uma quitação antecipada).
- [x] Documentar no README como subir o ambiente com `VITE_USE_FIREBASE_EMULATOR=true`.

O gancho `VITE_USE_FIREBASE_EMULATOR` já existia em [`src/lib/firebase.ts`](../src/lib/firebase.ts);
faltava a configuração, que agora está em `firebase.json` e `scripts/seed-emulator.mjs`.

### 1.4 Playwright end-to-end 🔵 — ✅ concluído

Rodar E2E contra o Firebase de produção poluiria os dados reais, então a suíte só
sobe contra o emulador, em porta própria, e nunca reaproveita um servidor já aberto.
Um dos testes falha se qualquer requisição sair para os domínios de produção.

- [x] Criar o pacote `e2e/` com `package.json` próprio, como no `fichas-onprime`.
- [x] `playwright.config.ts` com `locale: 'pt-BR'` e `timezoneId: 'America/Sao_Paulo'`
  (essencial dado o histórico de bugs de fuso).
- [x] Login, carregamento do Dashboard e conferência dos totais do mês.
- [x] Confirmar que as parcelas inativadas por quitação antecipada não entram nos
  totais dos meses seguintes, nem no Dashboard nem na aba de Dívidas.
- [x] Exportar o `.xlsx` e validar o nome do arquivo, o formato e o tamanho.
- [x] Lançar uma dívida parcelada **pela interface** e conferir o valor no Dashboard
  (`e2e/tests/divida-pela-interface.spec.ts`).
- [x] Quitar antecipadamente **pela interface** (`e2e/tests/quitacao-pela-interface.spec.ts`).
  Esse teste revelou que o diálogo de pagamento validava um saldo diferente do que
  exibia — corrigido.
- [x] Encadear no CI com `needs: verificacao` e publicar o relatório em caso de falha.

### 1.5 Regras do Firestore versionadas 🔴 — ✅ concluído

- [x] Criar `firestore.rules` e `firestore.indexes.json` versionados.
- [x] Validar que cada usuário só lê e escreve sob o próprio `userId` — verificado
  contra o emulador: leitura de outro usuário, escrita em outro usuário e acesso
  fora de `users/` retornam `permission-denied`.
- [x] Comparar com as regras publicadas no console. Conferido em 05/10/2026 contra a
  versão de 07/10/2025: o arquivo reproduz exatamente as regras em produção. A
  estrutura foi alinhada à do console para que a comparação futura seja uma leitura
  direta, e o isolamento foi revalidado no emulador depois da mudança.
- [x] ~~Preencher `firestore.indexes.json` com os índices que o projeto realmente usa.~~
  Verificado: não é necessário. As 16 consultas do projeto são leituras simples de
  coleção, sem `where`, `orderBy` ou `limit`. O Firestore só exige índice composto
  para consultas compostas, e cria sozinho os de campo único. O arquivo vazio está
  correto e pode ir para deploy.

Até aqui as regras de um aplicativo financeiro existiam apenas no console, sem
histórico, sem revisão e sem forma de restaurar se fossem alteradas por engano. Agora
o repositório é a cópia fiel, e o emulador roda com as mesmas regras de produção.

O `firestore.indexes.json` fica vazio de propósito — ver o item acima.

---

## Fase 2 — Correções críticas

### 2.1 Exclusão de cartão sem confirmação 🔴 — ✅ concluído

- [x] Corrigir `handleArquivarCard` (arquivar cartão).
- [x] Corrigir `handleDeleteCard` (excluir cartão).

O `confirm` do projeto é o [`ConfirmContext`](../src/contexts/ConfirmContext.tsx), que
devolve uma `Promise`. Sem `await`, o `if` testa o objeto da Promise — sempre verdadeiro —
e o `return` nunca executa. Na prática o cartão e **todas as compras** são apagados no
clique, enquanto o diálogo aparece e é ignorado.

As outras 14 chamadas do projeto usam `await` corretamente. A correção é trocar
`if (!confirm(...))` por `if (!(await confirm(...)))`.

- [x] Remover o `for` de corpo vazio logo abaixo, em `handleDeleteCard`.
- [x] Cobrir com teste end-to-end (`e2e/tests/cartoes.spec.ts`): cancelar mantém o
  cartão, confirmar remove, e o diálogo avisa que a ação é irreversível.

As duas chamadas passaram a usar a forma de opções do `ConfirmContext`, com título
e rótulo próprio no botão ("Excluir", "Arquivar") em vez de um "Confirmar" genérico.

**Validação:** com a correção revertida, os três testes falham; com ela aplicada,
passam. O seed ganhou um cartão sem compras só para exercitar esse fluxo.

### 2.2 Data exibida um dia antes 🟡 — ✅ concluído

- [x] Corrigir [`CaixasManager.tsx:1177`](../src/components/CaixasManager.tsx#L1177).

`new Date('2026-09-05')` é interpretado como meia-noite **UTC**; no fuso de Brasília
isso exibe `04/09/2026`. A ordenação no mesmo arquivo (linha 802) já usa `+ 'T00:00:00'`
e acerta — só a exibição ficou para trás.

- [x] Revisar o mesmo padrão em [`monthlyCalculations.ts:45`](../src/utils/monthlyCalculations.ts#L45).
  Atinge apenas o caminho legado (dívidas sem `periodo`), hoje sem ocorrências nos dados,
  mas é uma armadilha latente.
- [x] Centralizar a conversão num helper único (`src/utils/datas.ts`) e cobrir com testes.
- [x] Corrigir mais dois pontos achados na varredura: a data da compra na aba de
  Dívidas, e o mês inicial da série de parcelas em `firebaseService.ts`, que para
  uma compra feita no dia 1 começava um mês antes.

---

## Fase 3 — Dados inconsistentes

### 3.1 Parcelas órfãs do Financiamento Carro 🟡 — ✅ concluído

- [x] Inativar as parcelas 45/48 e 46/48 (competências 2027-08 e 2027-09).
  **Não foram alteradas à mão:** o auto-heal corrigido faz isso sozinho na próxima
  vez que a aba de Dívidas for aberta.

A quitação antecipada inativou as parcelas 33 a 46, mas duas sobreviveram porque têm
`debtId` diferente (`b1bf6e04…` em vez de `82016075…`). Vão reaparecer como cobrança de
R$ 479,92 nesses dois meses.

- [x] Ajustar o auto-heal do [`DividasManager.tsx:122`](../src/components/DividasManager.tsx#L122)
  para também agrupar por descrição + valor, e não só por `debtId`.

### 3.2 Agrupamento com perda na aba Dívidas 🟡 — ✅ concluído

- [x] Decidir o destino da deduplicação em `DividasManager`.

**Decisão tomada:** o agrupamento por descrição e valor foi removido; o
agrupamento por `debtId` continua. Dois documentos com o mesmo `debtId` na mesma
competência são de fato a mesma parcela gravada duas vezes, e colapsá-los é
correto. Já dois almoços de R$ 9,00 no mesmo mês são dois gastos reais — a regra
antiga escondia um deles da tela sem deixar rastro.

Efeito prático: os 8 lançamentos que estavam ocultos voltam a aparecer na aba de
Dívidas, e ela passa a bater com o Dashboard e com a exportação nesses meses.

A regra agrupa lançamentos com mesma descrição, mesmo valor e mesmo mês, mantendo só um.
Dois almoços de R$ 9,00 no mesmo mês viram um. Foram encontrados 8 casos no histórico.
O Dashboard e o Excel **não** aplicam essa regra, então os dois divergem nesses meses.

Opções: remover a deduplicação (os lançamentos são legítimos) ou aplicá-la também no
Dashboard. A primeira parece correta; a segunda ao menos deixa tudo coerente.

---

## Fase 4 — Ajustes visuais

### 4.1 Valor negativo em verde 🟡 — ✅ concluído

- [x] [`Dashboard.tsx:264`](../src/components/Dashboard.tsx#L264) — "Total em Caixas" tem
  `text-green-600` fixo. Um saldo de `-R$ 3.987,43` é exibido em verde, lendo-se como
  positivo. O "Balanço do Mês" (linha 401) já troca a cor pelo sinal.
- [x] Extrair o helper `corPorSinal(valor)` (`src/utils/formato.ts`).

Aplicado só aos **saldos** — "Total em Caixas", "Total Geral" em Caixas (que tinha
o mesmo defeito) e o saldo de cada cofrinho. Entradas, saídas e gastos continuam
com cor fixa de propósito: ali o valor é sempre positivo e a cor indica a natureza
do lançamento, não o sinal.

### 4.2 Gráfico de pizza 🟡 — ✅ concluído

- [x] Corrigir o título: o card se chama "Gastos Fixos por Categoria", mas
  [`dadosGastos`](../src/components/Dashboard.tsx#L186) soma gastos fixos **mais** dívidas
  esporádicas.
- [x] Resolver a contagem dupla: as esporádicas aparecem nesse gráfico e de novo no gráfico
  próprio logo abaixo.
- [x] Agrupar fatias abaixo de 2% em "Outros", só na pizza. O gráfico de barras ao
  lado continua mostrando todas as categorias, com rolagem.

A composição agora é a mesma da aba Resumo da exportação — fixos, parcelados,
cartão e esporádicos — para os dois números baterem. O gráfico de esporádicas
abaixo virou explicitamente um detalhamento do que já está na pizza.

### 4.3 Interface morta nos cofrinhos 🔵 — ✅ concluído

- [x] Remover a barra de progresso de "Objetivo" em
  [`Dashboard.tsx:649`](../src/components/Dashboard.tsx#L649) — ou implementar o campo.

`cofrinho.objetivo` não existe na interface `Cofrinho`, nenhum formulário grava o campo e
nenhum cofrinho o possui. O bloco nunca renderiza. Só compila porque o `tsconfig` está com
`"strict": false`.

---

## Fase 5 — Atrito operacional

### 5.1 O mês não acompanha a navegação 🟡 — ✅ concluído

- [x] Mover `selectedMonth` para o `FinanceiroContext` em `App.tsx`.
- [x] Remover o estado local de Dashboard, Caixas, Dívidas e Gastos Fixos.
- [x] Usar o mesmo valor como padrão no diálogo de exportação.

As quatro telas mantêm cópias independentes, todas iniciadas no mês atual. Escolher
setembro no Dashboard e navegar para Dívidas volta para o mês corrente.

A gambiarra que o teste end-to-end precisava — reselecionar o mês depois de trocar
de aba — saiu, e virou asserção: dois testes agora provam que o mês acompanha a
navegação nos dois sentidos. O diálogo de exportação também passou a abrir no mês
que está na tela, em vez de sempre no mês corrente.

---

## Fase 6 — Dívida técnica

### 6.1 Helpers de data duplicados 🔵 — ✅ concluído

- [x] Importar de `monthlyCalculations.ts` em vez de redefinir localmente.

`ymToIndex` está reescrito em 8 arquivos, `parseYM` em 6 e `nextYM` em 4, embora os três
já sejam exportados. É a mesma classe de duplicação que fez o Dashboard divergir da aba
de Dívidas.

- [x] `src/utils/cofrinhoCalculations.ts` (linhas 3-8) redefine os três.
- [x] `src/components/Dashboard.tsx:17` tem um `ymToIndex` órfão, sem uso.

Há também uma **terceira** implementação de `getMonthlyDue`, local em
[`DividasManager.tsx:1471`](../src/components/DividasManager.tsx#L1471), que devolve
`valorParcela` para qualquer tipo — inclusive esporádicas, para as quais a versão
compartilhada usa `valorTotal`.

- [x] Unificar com a versão de `monthlyCalculations.ts`.

Hoje as duas coincidem porque as 490 esporádicas do banco têm `valorParcela` igual a
`valorTotal`. Basta um lançamento sem `valorParcela` para a aba de Dívidas divergir do
Dashboard de novo.

### 6.2 Código morto 🔵 — ⚠️ parcial

- [x] Remover `migrateDividaToSubcollection` e o bloco comentado que a invocava (79 linhas).
- [x] Reduzir os avisos do ESLint de **258 para 42**: imports sem uso, parâmetros de
  `catch` ignorados, desestruturações mortas e um `useTheme` sem leitura.
- [ ] Os 42 avisos restantes, que precisam de análise caso a caso.

**Por que parou em 42.** Tentei remover as ~15 funções locais sem uso com um script
que acha o fim do bloco contando chaves. Ele apagou 656 linhas e levou junto uma
função **em uso** (`monthlyTotalFor` em `CaixasManager`). O typecheck pegou, e eu
reverti tudo. Deletar código por script num arquivo de 3.000 linhas não é confiável;
isso precisa ser feito função a função, conferindo cada uma.

O que sobra: ~15 funções locais órfãs (a maioria em `DividasManager`, como
`handleEstorno`, `confirmarPagamento` e um `getMonthlyPaid` que duplica o
compartilhado), 10 avisos de `react-refresh` em `components/ui`, 5 de
`exhaustive-deps` — estes últimos mudam comportamento se mexidos — e um
`no-unused-expressions`.

### 6.3 Checagem de tipos quebrada há tempo 🟡 — ✅ concluído

O `tsc` nunca chegou a checar este projeto. O `tsconfig.json` usava `baseUrl`, descontinuado
no TypeScript 7, e esse erro de **configuração** fazia o compilador abortar antes de
analisar os arquivos — reportando um único erro e dando a impressão de projeto limpo.

Ao silenciar a descontinuação com `ignoreDeprecations`, aparecem **84 erros reais**:

| Tipo | Qtd | Causa |
| --- | --- | --- |
| TS2307 + TS2503 | 73 | Imports com versão (`'lucide-react@0.487.0'`) em `components/ui`, resolvidos só por alias do `vite.config.ts` |
| TS2339 | 9 | `monthlyCalculations.ts` acessa `tipo` e `dataVencimento` na união `Divida \| CompraCartao`, e `CompraCartao` não tem esses campos |
| TS5097 | 1 | `main.tsx` importa com a extensão `.tsx` explícita |
| TS2322 | 1 | `ThemeProvider` em `App.tsx:713` não aceita `children` no tipo |

- [x] Resolver os 73 imports versionados: espelhar os aliases do Vite em `paths`, ou
  reescrever os imports sem a versão. É a correção de maior volume e menor risco.
- [x] Corrigir os 9 erros de `monthlyCalculations.ts` — são um buraco de tipagem real
  no módulo mais crítico do sistema.
- [x] Corrigir `main.tsx` e o `ThemeProvider`.
- [x] Adicionar o script `typecheck` (`tsc --noEmit`) e incluí-lo no CI.
- [x] Remover `baseUrl` do `tsconfig.json`, aposentando o `ignoreDeprecations`.

**Resultado: de 84 erros para zero.** A causa raiz dos 73 primeiros eram os imports
versionados; removê-los também aposentou os 38 aliases do `vite.config.ts`, que
quebrariam em silêncio ao atualizar qualquer pacote. O projeto também não tinha
`@types/react` instalado — era o que causava o erro do `ThemeProvider`.

O `npm run typecheck` agora roda no CI, antes dos testes.

### 6.4 TypeScript permissivo 🔵 — ⚠️ parcial

- [x] Ativar `"strict": true` no `tsconfig.json`. **Zero erros.**
- [ ] Reduzir os usos de `any` (368 → 358).

Ativar o strict acusou 49 erros, e 48 tinham a mesma raiz: os componentes liam o
contexto com `= context as any`, então todo callback sobre dívidas, gastos e
transações recebia parâmetro implícito. Removido o cast, sobraram 4 erros reais —
campos que o código já usava sem declarar (`referenceCardId`, `referencePeriod`,
`atualizarSomenteEsteMes`).

Os 358 `any` restantes são explícitos e estão concentrados em três arquivos grandes.
Reduzi-los é um trabalho longo, mas o risco está contido: com o strict ligado e o
typecheck no CI, código novo não entra mais sem tipo.

### 6.5 Componentes grandes demais 🔵 — adiado conscientemente

- [ ] Avaliar a quebra de `DividasManager.tsx` (3.214 linhas), `firebaseService.ts` (2.136)
  e `GastosFixosManager.tsx` (2.010).

**Decisão: adiar.** A rede de segurança já existe, mas ela cobre a lógica de cálculo
(`src/utils/`) e os fluxos pela interface — não o interior desses componentes. Quebrar
um arquivo de 3.000 linhas sem testes de unidade sobre ele é mover código no escuro,
e a tentativa de remoção automática de código morto na seção 6.2 mostrou como isso
sai errado.

Se for encarado, o caminho de menor risco é extrair primeiro a lógica pura que ainda
vive dentro desses componentes para `src/utils/`, cobrindo cada pedaço com teste na
saída — como já foi feito com `quitacao.ts`, `datas.ts` e `cofrinhoCalculations.ts`.
A divisão dos componentes em si vem depois, e aí já com rede.

---

## Ordem sugerida de execução

1. **Fase 1.1 e 1.2** — Vitest e CI. Sem rede, todo o resto é feito no escuro.
2. **Fase 2.1** — o bug do `confirm`, por ser destrutivo e de duas linhas.
3. **Fase 4.1 e 4.2** — visual, barato e de efeito imediato.
4. **Fase 3** — decidir o destino dos dados inconsistentes.
5. **Fase 5** — o mês compartilhado, que é o que mais muda o dia a dia.
6. **Fase 1.3 a 1.5** — emulador, E2E e regras do Firestore.
7. **Fase 6** — dívida técnica, com os testes já protegendo.
