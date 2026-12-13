import { expect, test } from '@playwright/test';

import { MES } from '../support/ambiente';
import { entrar } from '../support/acoes';

/**
 * O filtro "Gastos esporádicos" de Transações lista as saídas não previstas —
 * as mesmas que somam no card do Dashboard. No seed de setembro, a saída
 * "Mercado" é esporádica e a entrada "Salário" não.
 */
test('o filtro de gastos esporadicos mostra so as saidas nao previstas', async ({ page }) => {
  await entrar(page);
  await page.getByRole('button', { name: 'Transações', exact: true }).first().click();

  const datas = page.locator('input[type="date"]');
  await datas.nth(0).fill(`${MES}-01`);
  await datas.nth(1).fill(`${MES}-30`);

  const lista = page.getByText('Histórico de Transações').locator('xpath=ancestor::*[@data-slot="card"][1]');
  await expect(lista).toContainText('Salário');
  await expect(lista).toContainText('Mercado');

  await page.getByRole('combobox', { name: 'Tipo de transação' }).click();
  await page.getByRole('option', { name: 'Gastos esporádicos' }).click();

  await expect(lista).toContainText('Mercado');
  await expect(lista).not.toContainText('Salário');
  await expect(lista).toContainText('1 transação(ões) encontrada(s)');
});
