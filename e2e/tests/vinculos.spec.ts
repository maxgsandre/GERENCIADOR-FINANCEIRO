import { expect, test, type Page } from '@playwright/test';

import { card, entrar, esperarValorDoCard, valorDoCard } from '../support/acoes';

/**
 * Regressões achadas no QA de dez/2026: lançamentos ligados a outra coisa
 * (receita, investimento, gasto fixo) não podem deixar o dinheiro em dois
 * lugares, nem sumir, quando um dos lados é editado ou apagado.
 *
 * Tudo acontece no mês corrente, para não mexer no cenário de setembro que os
 * outros testes conferem.
 */
const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

const irPara = async (page: Page, aba: 'Caixas' | 'Transações' | 'Gastos Fixos' | 'Dashboard') => {
  await page.getByRole('button', { name: aba, exact: true }).first().click();
};

const confirmar = async (page: Page) => {
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
};

test('editar a hora do recebimento nao desmarca a receita', async ({ page }) => {
  await entrar(page);
  await irPara(page, 'Caixas');

  await page.getByRole('button', { name: 'Nova Receita' }).click();
  await page.getByPlaceholder('Ex: Salário Principal, Freelance, etc.').fill('Receita E2E');
  await page.getByRole('dialog').getByPlaceholder('0.00').fill('1000');
  await page.getByLabel('Data de Vencimento').fill(hoje());
  await page.getByRole('button', { name: 'Criar', exact: true }).click();

  await page.getByRole('button', { name: 'Marcar como recebida Receita E2E' }).click();
  await page.getByRole('button', { name: 'Confirmar Recebimento' }).click();
  await expect(page.getByRole('button', { name: 'Desmarcar recebimento de Receita E2E' })).toBeVisible();

  await irPara(page, 'Transações');
  await page.getByRole('button', { name: 'Editar Receita recebida: Receita E2E' }).click();
  await page.getByLabel('Hora').fill('07:00');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await irPara(page, 'Caixas');
  // A verificação que desmarcava a receita roda depois de um intervalo.
  await page.waitForTimeout(2500);
  await expect(page.getByRole('button', { name: 'Desmarcar recebimento de Receita E2E' })).toBeVisible();
});

test('desfazer aporte e excluir investimento devolvem o dinheiro ao caixa', async ({ page }) => {
  await entrar(page);
  await irPara(page, 'Caixas');
  await expect.poll(() => valorDoCard(page, 'Total Geral')).toBeGreaterThan(0);
  const totalAntes = await valorDoCard(page, 'Total Geral');

  // Investimento novo de 100, saindo do primeiro caixa.
  await page.getByRole('button', { name: 'Novo Cofrinho' }).click();
  await page.getByLabel('Nome do Cofrinho').fill('Reserva E2E');
  await page.getByLabel('Valor aplicado').fill('100');
  await page.getByLabel('% do CDI').fill('100');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(card(page, 'Reserva E2E')).toBeVisible();
  await esperarValorDoCard(page, 'Total Geral', totalAntes);

  // Aporte de 50 e depois desfeito pelo histórico.
  await card(page, 'Reserva E2E').getByRole('button', { name: 'Aporte' }).click();
  await page.getByRole('dialog').getByPlaceholder('0.00').fill('50');
  await confirmar(page);
  await expect(card(page, 'Reserva E2E')).toContainText('150,00');
  await esperarValorDoCard(page, 'Total Geral', totalAntes);

  await card(page, 'Reserva E2E').getByRole('button', { name: 'Editar' }).click();
  // A aplicação saiu de um caixa: valor e data ficam travados.
  await expect(page.getByLabel('Valor aplicado')).toBeDisabled();
  await page.getByRole('button', { name: /^Excluir aporte de / }).click();
  await confirmar(page);
  // O cartão fica atrás do modal; toContainText não exige que esteja visível.
  await expect(card(page, 'Reserva E2E')).toContainText('100,00');
  // A confirmação também tem "Cancelar": espera ela sumir e clica no da edição.
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await page.getByRole('dialog', { name: 'Editar Cofrinho' }).getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(card(page, 'Reserva E2E')).toContainText('100,00');
  await esperarValorDoCard(page, 'Total Geral', totalAntes);

  // Excluir com saldo: o valor volta para o caixa escolhido.
  await page.getByRole('button', { name: 'Excluir investimento Reserva E2E' }).click();
  await expect(page.getByRole('dialog')).toContainText('Para onde vai esse dinheiro?');
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(card(page, 'Reserva E2E')).toHaveCount(0);
  await esperarValorDoCard(page, 'Total Geral', totalAntes);
});

test('apagar o pagamento de um gasto fixo deixa o gasto em aberto', async ({ page }) => {
  await entrar(page);
  await irPara(page, 'Gastos Fixos');

  await page.getByRole('button', { name: 'Novo Gasto Fixo' }).first().click();
  await page.getByPlaceholder('Ex: Aluguel, Internet, Academia, etc.').fill('Gasto E2E');
  await page.getByRole('dialog').getByPlaceholder('0.00').fill('40');
  await page.getByPlaceholder('Ex: 5, 15, 30').fill('5');
  await page.getByRole('dialog').getByRole('combobox').click();
  await page.getByRole('option').first().click();
  await page.getByRole('button', { name: 'Criar', exact: true }).click();

  const linha = page.getByRole('row').filter({ hasText: 'Gasto E2E' });
  await linha.getByRole('button', { name: 'Definir valor pago' }).click();
  await confirmar(page);
  await expect(linha).toContainText('Pago');

  await irPara(page, 'Transações');
  await page.getByRole('button', { name: 'Excluir Gasto Fixo: Gasto E2E' }).click();
  await confirmar(page);

  await irPara(page, 'Gastos Fixos');
  await expect(page.getByRole('row').filter({ hasText: 'Gasto E2E' })).toContainText('Pendente');
});
