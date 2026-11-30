import { expect, test } from '@playwright/test';

import { MES } from '../support/ambiente';
import { entrar, esperarValorDoCard, linhaDaDivida, selecionarMes } from '../support/acoes';

/**
 * Exercita o caminho que gerou o bug original, em vez de partir de um cenário
 * já pronto: criar uma dívida parcelada pela interface e conferir o reflexo no
 * Dashboard.
 *
 * Roda em série e cria dados próprios, com descrição que não colide com o seed.
 */

const DESCRICAO = 'Notebook E2E';
const VALOR_PARCELA = 250;
const PARCELAS = 4;

test.describe.configure({ mode: 'serial' });

const abrirDividas = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'Dívidas' }).click();
  await expect(page.getByRole('heading', { name: 'Dívidas e Cartões' })).toBeVisible();
};

test('cria uma divida parcelada pela interface', async ({ page }) => {
  await entrar(page);
  await abrirDividas(page);
  await selecionarMes(page, MES);

  await page.getByRole('button', { name: 'Nova Dívida' }).first().click();

  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toBeVisible();

  await dialogo.locator('#descricao').fill(DESCRICAO);

  // O tipo já nasce em "parcelada"; o seletor é um combobox, não um <select>.
  await dialogo.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'Parcelada' }).click();

  await dialogo.locator('#valorTotal').fill(String(VALOR_PARCELA * PARCELAS));
  await dialogo.locator('#parcelas').fill(String(PARCELAS));
  await dialogo.locator('#dataVencimento').fill(`${MES}-15`);

  await dialogo.getByRole('button', { name: 'Criar' }).click();

  await expect(dialogo).toBeHidden();
  await expect(linhaDaDivida(page, DESCRICAO)).toBeVisible();
});

test('a parcela criada aparece no Dashboard do mes', async ({ page }) => {
  await entrar(page);
  await selecionarMes(page, MES);

  // 500 da parcela do seed + 250 da parcela recém-criada.
  await esperarValorDoCard(page, 'Dívidas Parceladas do Mês', 500 + VALOR_PARCELA);
});

test('a divida criada se espalha pelos meses seguintes', async ({ page }) => {
  await entrar(page);
  await abrirDividas(page);

  // Mês seguinte: o seed só tem parcela inativa, então o que aparece é a nova.
  await selecionarMes(page, '2026-10');

  await expect(linhaDaDivida(page, DESCRICAO)).toBeVisible();
});

test('a ultima parcela e a quarta, e nao ha quinta', async ({ page }) => {
  await entrar(page);
  await abrirDividas(page);

  await selecionarMes(page, '2026-12');
  await expect(linhaDaDivida(page, DESCRICAO)).toBeVisible();

  await selecionarMes(page, '2027-01');
  await expect(linhaDaDivida(page, DESCRICAO)).toHaveCount(0);
});
