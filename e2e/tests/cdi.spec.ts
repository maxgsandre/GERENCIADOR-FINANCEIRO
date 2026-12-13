import { expect, test } from '@playwright/test';

import { entrar } from '../support/acoes';

/** O CDI anual é informado na tela de Caixas e fica salvo para a conta. */
test('o CDI anual e salvo pela tela de caixas', async ({ page }) => {
  await entrar(page);
  await page.getByRole('button', { name: 'Caixas', exact: true }).first().click();

  const campo = page.getByLabel('CDI atual (% a.a.)');
  await campo.fill('14,15');
  await page.getByRole('button', { name: 'Salvar CDI' }).click();
  await expect(page.getByText(/^Informado em \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();

  // Continua lá depois de recarregar.
  await page.reload();
  await page.getByRole('button', { name: 'Caixas', exact: true }).first().click();
  await expect(page.getByLabel('CDI atual (% a.a.)')).toHaveValue('14,15');
});
