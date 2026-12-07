import { expect, test, type Page } from '@playwright/test';

import { ESPERADO, MES, MES_APOS_QUITACAO } from '../support/ambiente';
import { card, entrar, esperarValorDoCard, selecionarMes } from '../support/acoes';

/**
 * Arquivar um caixa pela tela: ele some do mês do arquivamento em diante, os
 * meses anteriores continuam iguais e reativar devolve tudo.
 *
 * Usa a Carteira do seed (R$ 150 em setembro, sem movimento em outubro) e
 * arquiva a partir de outubro.
 */
const SALDO_CARTEIRA = 150;

const irPara = async (page: Page, aba: 'Caixas' | 'Dashboard') => {
  await page.getByRole('button', { name: aba, exact: true }).first().click();
};

const reativarCarteiraSePreciso = async (page: Page) => {
  await irPara(page, 'Caixas');
  await selecionarMes(page, MES_APOS_QUITACAO);
  const reativar = page.getByRole('button', { name: 'Reativar' });
  if (await reativar.count()) await reativar.first().click();
};

test('arquivar e reativar um caixa sem perder o historico', async ({ page }) => {
  await entrar(page);

  try {
    await irPara(page, 'Caixas');
    await selecionarMes(page, MES_APOS_QUITACAO);
    await expect(card(page, 'Carteira')).toBeVisible();

    await card(page, 'Carteira').getByTitle('Arquivar (mantém o histórico nos meses anteriores)').click();
    await page.getByRole('button', { name: 'Arquivar', exact: true }).click();

    // Some da lista do mês e aparece na seção de arquivados.
    await expect(card(page, 'Carteira')).toHaveCount(0);
    await expect(card(page, 'Caixas arquivados')).toContainText('Carteira');

    // Dashboard de outubro: o total perde o saldo da Carteira.
    await irPara(page, 'Dashboard');
    await selecionarMes(page, MES_APOS_QUITACAO);
    await esperarValorDoCard(page, 'Total em Caixas', ESPERADO.totalEmCaixas - SALDO_CARTEIRA);

    // Setembro, antes do arquivamento, continua igual.
    await selecionarMes(page, MES);
    await esperarValorDoCard(page, 'Total em Caixas', ESPERADO.totalEmCaixas);
    await irPara(page, 'Caixas');
    await expect(card(page, 'Carteira')).toBeVisible();
    await expect(card(page, 'Carteira')).toContainText('Arquivado');

    // Reativar devolve o caixa e o total.
    await selecionarMes(page, MES_APOS_QUITACAO);
    await page.getByRole('button', { name: 'Reativar' }).click();
    await expect(card(page, 'Carteira')).toBeVisible();
    await expect(card(page, 'Caixas arquivados')).toHaveCount(0);

    await irPara(page, 'Dashboard');
    await selecionarMes(page, MES_APOS_QUITACAO);
    await esperarValorDoCard(page, 'Total em Caixas', ESPERADO.totalEmCaixas);
  } finally {
    // O emulador é compartilhado pela suíte: nunca deixar a Carteira arquivada.
    await reativarCarteiraSePreciso(page);
  }
});
