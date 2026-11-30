import { expect, test } from '@playwright/test';

import { entrar, linhaDaDivida, selecionarMes, valorDoCard } from '../support/acoes';

/**
 * Quita uma dívida parcelada pela própria interface e confere que as parcelas
 * seguintes somem — o caminho exato que originou o bug das parcelas inativas.
 *
 * Usa uma dívida criada aqui, com descrição própria, para não interferir no
 * cenário do seed.
 */

const DESCRICAO = 'Geladeira E2E';
const VALOR_PARCELA = 300;
const PARCELAS = 5;
const MES_INICIAL = '2026-09';
const MES_SEGUINTE = '2026-10';

test.describe.configure({ mode: 'serial' });

/**
 * Total de parceladas em outubro antes da quitação. Medido em vez de fixado:
 * outros arquivos da suíte criam dívidas no mesmo banco, então um valor
 * absoluto aqui dependeria da ordem de execução.
 */
let parceladasAntes = 0;

const abrirDividas = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'Dívidas' }).click();
  await expect(page.getByRole('heading', { name: 'Dívidas e Cartões' })).toBeVisible();
};

test('cria a divida que sera quitada', async ({ page }) => {
  await entrar(page);
  await abrirDividas(page);
  await selecionarMes(page, MES_INICIAL);

  await page.getByRole('button', { name: 'Nova Dívida' }).first().click();
  const dialogo = page.getByRole('dialog');

  await dialogo.locator('#descricao').fill(DESCRICAO);
  await dialogo.locator('#valorTotal').fill(String(VALOR_PARCELA * PARCELAS));
  await dialogo.locator('#parcelas').fill(String(PARCELAS));
  await dialogo.locator('#dataVencimento').fill(`${MES_INICIAL}-15`);
  await dialogo.getByRole('button', { name: 'Criar' }).click();

  await expect(dialogo).toBeHidden();
  await expect(linhaDaDivida(page, DESCRICAO)).toBeVisible();

  // A parcela do mês seguinte existe antes da quitação.
  await selecionarMes(page, MES_SEGUINTE);
  await expect(linhaDaDivida(page, DESCRICAO)).toBeVisible();

  await page.getByRole('button', { name: 'Dashboard' }).click();
  parceladasAntes = await valorDoCard(page, 'Dívidas Parceladas do Mês');
  expect(parceladasAntes).toBeGreaterThanOrEqual(VALOR_PARCELA);
});

test('quitar antecipadamente some com as parcelas seguintes', async ({ page }) => {
  await entrar(page);
  await abrirDividas(page);
  await selecionarMes(page, MES_INICIAL);

  await linhaDaDivida(page, DESCRICAO).getByTitle('Registrar Pagamento').click();

  const pagamento = page.getByRole('dialog');
  await expect(pagamento).toBeVisible();

  // Data é obrigatória, e o caixa precisa ter saldo: há bloqueio de saldo
  // negativo, e a Carteira do seed tem apenas R$ 150,00.
  await pagamento.locator('input[type="date"]').fill(`${MES_INICIAL}-15`);
  await pagamento.locator('input[type="time"]').fill('10:00');
  await pagamento.locator('select').selectOption({ label: 'Conta Corrente' });

  await pagamento.locator('#quitarDivida').check();
  await pagamento.getByRole('button', { name: 'Confirmar Pagamento' }).click();

  await expect(pagamento).toBeHidden();

  // O mês seguinte não pode mais mostrar a dívida.
  await selecionarMes(page, MES_SEGUINTE);
  await expect(linhaDaDivida(page, DESCRICAO)).toHaveCount(0);
});

test('o Dashboard do mes seguinte desconta exatamente a parcela quitada', async ({ page }) => {
  await entrar(page);
  await selecionarMes(page, MES_SEGUINTE);

  await expect
    .poll(() => valorDoCard(page, 'Dívidas Parceladas do Mês'), { timeout: 15_000 })
    .toBeCloseTo(parceladasAntes - VALOR_PARCELA, 2);
});
