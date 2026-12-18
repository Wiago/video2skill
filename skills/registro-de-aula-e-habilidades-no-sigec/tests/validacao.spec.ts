import { test, expect } from '@playwright/test';

// Smoke test gerado: abre o sistema e confirma que a página carrega.
// Ajuste a URL para o ambiente real antes de rodar.
test('sistema carrega', async ({ page }) => {
  const baseUrl = process.env.BASE_URL;
  test.skip(!baseUrl, 'Defina BASE_URL');
  await page.goto(baseUrl!);
  await expect(page).toHaveTitle(/.+/);
});
