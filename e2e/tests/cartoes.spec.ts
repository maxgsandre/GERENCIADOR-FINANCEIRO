import { expect, test } from '@playwright/test';

import { entrar } from '../support/acoes';

const NOME_DO_CARTAO = 'Cartão Teste';

const abrirDividas = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'Dívidas' }).click();
  await expect(page.getByRole('heading', { name: 'Dívidas e Cartões' })).toBeVisible();
};

/**
 * Exclusão de cartão é destrutiva e irreversível: apaga o cartão e todas as
 * compras. O diálogo de confirmação precisa realmente barrar a ação.
 *
 * Regressão: as chamadas usavam `confirm(...)` sem `await`. Como o confirm do
 * projeto devolve uma Promise, e toda Promise é "truthy", a guarda
 * `if (!confirm(...)) return;` nunca disparava — o cartão era apagado no clique
 * enquanto o diálogo aparecia na tela e era ignorado.
 *
 * Os testes rodam em ordem: cancelar antes de confirmar, porque o segundo
 * remove o cartão do cenário.
 */
test.describe('exclusao de cartao', () => {
  test('cancelar o dialogo mantem o cartao', async ({ page }) => {
    await entrar(page);
    await abrirDividas(page);
    await expect(page.getByText(NOME_DO_CARTAO)).toBeVisible();

    await page.getByTitle('Excluir definitivamente').click();

    const dialogo = page.getByRole('alertdialog');
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();

    await expect(dialogo).toBeHidden();
    await expect(page.getByText(NOME_DO_CARTAO)).toBeVisible();

    // Recarregar prova que o cartão continua no banco, e não só na tela.
    await page.reload();
    await abrirDividas(page);
    await expect(page.getByText(NOME_DO_CARTAO)).toBeVisible();
  });

  test('o dialogo explica o que sera apagado', async ({ page }) => {
    await entrar(page);
    await abrirDividas(page);

    await page.getByTitle('Excluir definitivamente').click();

    const dialogo = page.getByRole('alertdialog');
    await expect(dialogo).toContainText('não pode ser desfeita');
    await expect(dialogo.getByRole('button', { name: 'Excluir' })).toBeVisible();

    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
  });

  test('confirmar remove o cartao', async ({ page }) => {
    await entrar(page);
    await abrirDividas(page);
    await expect(page.getByText(NOME_DO_CARTAO)).toBeVisible();

    await page.getByTitle('Excluir definitivamente').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click();

    await expect(page.getByText(NOME_DO_CARTAO)).toHaveCount(0);

    await page.reload();
    await abrirDividas(page);
    await expect(page.getByText(NOME_DO_CARTAO)).toHaveCount(0);
  });
});
