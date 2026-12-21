import { test, expect, type Page } from '@playwright/test'

async function open(page: Page, story = 'light') {
  await page.goto('/iframe.html?id=mem-editor--' + story + '&viewMode=story')
  await expect(page.locator('.app')).toBeVisible()
}

test('Восемь сценариев и переключение темы', async ({ page }) => {
  const index = await (await page.request.get('/index.json')).json()
  expect(Object.keys(index.entries).length).toBeGreaterThanOrEqual(8)
  await open(page, 'dark')
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark')
  await page.getByTitle('Светлая тема').click()
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.getByTitle('Системная тема').click()
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark')
})

test('Поиск по тексту и пути без учёта регистра', async ({ page }) => {
  await open(page)
  const search = page.getByPlaceholder('Поиск по памяти')
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await search.fill('КАРТЫ')
  await expect(page.locator('.entry')).toHaveCount(3)
  await expect(page.locator('article mark')).toHaveCount(2)
  await page.getByTitle('Следующее совпадение').click()
  await expect(page.locator('.hits')).toContainText('2 из 2')
  await search.fill('MEMORIES_V2/')
  await expect(page.locator('.entry')).toHaveCount(3)
  await search.fill('неизвестный[.*?')
  await expect(page.getByText('Нет совпадений')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.entry')).toHaveCount(15)
})

test('Тема Grok, фильтр и избранное', async ({ page }) => {
  await open(page, 'grok')
  await expect(page.locator('.entry')).toHaveCount(6)
  await page.getByLabel('Хранилище').selectOption({ label: 'Grok · atlas' })
  await expect(page.locator('.entry')).toHaveCount(3)
  await page.getByTitle('В избранное', { exact: true }).click()
  await page.locator('nav').getByText('Избранное').click()
  await expect(page.locator('.entry')).toHaveCount(4)
  await page.locator('.source').filter({ hasText: 'Grok' }).getByText('Реестры').click()
  await expect(page.locator('.entry')).toHaveCount(1)
  await expect(page.locator('article h1')).toHaveText('Общая память Grok')
})

test('Черновик, предпросмотр, сохранение и возврат старого текста', async ({ page }) => {
  await open(page, 'editor')
  const editor = page.getByLabel('Текст Markdown')
  const original = await editor.inputValue()
  await editor.fill('# Проверка\n\nТекст *заметки*')
  await page.getByText('Предпросмотр').click()
  await expect(page.locator('article em')).toHaveText('заметки')
  await page.locator('.entry').nth(1).click()
  await page.getByText('Продолжить правку').click()
  await page.getByText('К исходнику').click()
  await page.keyboard.press('Control+s')
  await expect(page.locator('article h1')).toHaveText('Проверка')
  await page.locator('.toast button').click()
  await page.getByText('Вернуть в редактор').click()
  await expect(editor).toHaveValue(original)
})

test('Создание темы и изоляция SSH-демо', async ({ page }) => {
  await open(page, 'ssh')
  await page.getByPlaceholder('user@server').fill('qa@demo')
  await page.getByRole('button', { name: 'Подключиться' }).click()
  await expect(page.locator('.machine')).toContainText('qa@demo')
  await page.getByTitle('Новая заметка').click()
  await page.getByPlaceholder('Например, правила для проекта').fill('Новая тема')
  await page.locator('form select').selectOption('memory-v2/global/topics')
  await page.getByText('Создать черновик').click()
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.locator('article h1')).toHaveText('Новая тема')
  await page.locator('.machine').click()
  await page.getByRole('button', { name: 'Этот компьютер' }).click()
  await expect(page.locator('.entry')).toHaveCount(15)
  await expect(page.getByText('Новая тема')).toHaveCount(0)
})

test('Markdown не загружает внешние ресурсы', async ({ page }) => {
  await open(page, 'editor')
  let loaded = false
  await page.route('https://example.invalid/**', (r) => {
    loaded = true
    return r.abort()
  })
  await page
    .getByLabel('Текст Markdown')
    .fill(
      '# Тест\n![image](https://example.invalid/test.png)\n\n<script>throw "oops"</script>\n\n[ссылка](https://example.invalid/link)',
    )
  await page.getByText('Предпросмотр').click()
  await expect(page.locator('article')).toContainText('ссылка')
  await expect(page.locator('article img, article script, article a')).toHaveCount(0)
  expect(loaded).toBe(false)
})
