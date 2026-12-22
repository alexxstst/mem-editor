import { createContext, useContext } from 'react'

export type Language = 'ru' | 'en'
export const Locale = createContext<Language>('ru')

const labels = {
  Закрыть: 'Close',
  'Все записи': 'All entries',
  Избранное: 'Favorites',
  'Сохранено. Предыдущая версия доступна внизу записи.':
    'Saved. The previous version is available at the bottom of the note.',
  'Заметка создана': 'Note created',
  'Сохранено без резервной копии': 'Saved without a backup',
  'Заметка удалена. Копия сохранена в ': 'Note deleted. Backup saved to ',
  'Заметка удалена без резервной копии': 'Note deleted without a backup',
  'Обновление установлено. Можно перезапустить редактор.':
    'Update installed. You can now restart the editor.',
  'Установлена последняя версия.': 'You’re up to date.',
  'Обновление доступно в готовой сборке.': 'Updates are available in the packaged app.',
  'Дождитесь завершения операции': 'Wait for the current operation to finish.',
  'Демонстрация перезапуска. Storybook остаётся открытым.': 'Restart simulated. Storybook stays open.',
  'Демонстрация обновления. Storybook остаётся открытым.': 'Update simulated. Storybook stays open.',
  'Демонстрация выхода. Storybook остаётся открытым.': 'Quit simulated. Storybook stays open.',
  Перезапустить: 'Restart',
  'Установить обновление': 'Install update',
  'Проверяем обновления…': 'Checking for updates…',
  'Проверить обновления': 'Check for updates',
  'Этот компьютер': 'This computer',
  Библиотека: 'Library',
  Источники: 'Sources',
  'Развернуть ': 'Expand ',
  'Свернуть ': 'Collapse ',
  'Чтение…': 'Reading…',
  'Нет записей': 'No entries',
  'Перезапустить · v': 'Restart · v',
  Версия: 'Version',
  готова: 'is ready',
  Светлая: 'Light',
  Тёмная: 'Dark',
  Системная: 'System',
  ' тема': ' theme',
  Зависимости: 'Dependencies',
  'Настройки и справка': 'Settings and help',
  Настройки: 'Settings',
  'Есть пропущенные файлы · Подробнее': 'Some files were skipped · Details',
  Обновить: 'Refresh',
  'Новая заметка': 'New note',
  'Поиск по памяти': 'Search memory',
  'Очистить поиск': 'Clear search',
  'По названию': 'By name',
  'По дате': 'By date',
  Фильтр: 'Filter',
  Хранилище: 'Storage',
  'Все хранилища': 'All locations',
  'Показать ещё': 'Show more',
  'Читаем память…': 'Reading memory…',
  'Нет совпадений': 'No matches',
  'Сбросить фильтры': 'Reset filters',
  'Загружаем записи': 'Loading entries',
  'Записи не найдены': 'No entries found',
  'Память не найдена': 'No memory found',
  'Подождите немного': 'Please wait',
  'Попробуйте другой запрос или выберите другое хранилище.':
    'Try another search or choose a different location.',
  'Проверьте папки памяти или выберите компьютер с помощью SSH.':
    'Check your memory folders or connect to a computer over SSH.',
  'Окно свёрнуто в трей': 'Minimized to the system tray',
  'В Storybook системный трей показан условно.': 'Storybook simulates the system tray.',
  'Показать Mem Editor': 'Show Mem Editor',
  Выйти: 'Quit',
  'Выбор компьютера': 'Choose a computer',
  'Удалить заметку?': 'Delete note?',
  'Это общие инструкции Claude для всех проектов.': 'These instructions apply to all Claude projects.',
  'Это файл реестра. Отдельные заметки останутся на диске.':
    'This is an index. Individual notes will remain on disk.',
  'Сохранить резервную копию': 'Save a backup',
  'Копия останется в ~/.mem-editor/backups/ на ': 'A backup will be saved in ~/.mem-editor/backups/ on ',
  'сервере.': 'the server.',
  'этом компьютере.': 'this computer.',
  ' Если копию создать не удастся, файл останется на месте.':
    ' If the backup fails, the file will stay in place.',
  'Файл будет удалён с диска без корзины и резервной копии. Отменить удаление нельзя.':
    'This permanently deletes the file without a backup or the recycle bin. You can’t undo this action.',
  Отмена: 'Cancel',
  'Удаляем…': 'Deleting…',
  Удалить: 'Delete',
  Заголовок: 'Title',
  'Например, правила для проекта': 'For example, project guidelines',
  Папка: 'Folder',
  'Если запись нужна в индексе Claude, добавьте ссылку на неё в MEMORY.md проекта.':
    'To include this note in Claude’s index, link to it from the project’s MEMORY.md.',
  'Создать черновик': 'Create draft',
  'Отменить правки?': 'Discard changes?',
  'Несохранённые изменения будут потеряны.': 'Your unsaved changes will be lost.',
  'Продолжить правку': 'Keep editing',
  'Отменить правки': 'Discard changes',
  'Язык интерфейса': 'Interface language',
  'Сворачивать в трей кнопкой «−»': 'Minimize to the tray with the “−” button',
  'Ctrl+Shift+M скрывает окно. Нажмите на значок Mem Editor в трее или запустите программу ещё раз, чтобы вернуться к работе.':
    'Ctrl+Shift+M hides the window. Click the tray icon or launch Mem Editor again to resume.',
  'Свернуть в трей': 'Minimize to tray',
  'Выйти из приложения': 'Quit application',
  'Поиск работает по заголовкам, путям и содержимому Markdown в выбранном разделе. Для поиска по всему компьютеру выберите «Все записи».':
    'Search matches titles, paths and Markdown in the selected section. Choose “All entries” to search this computer.',
  'Сводки и реестры могут обновляться агентом. Для новых правил создайте заметку через «+». Копии сохраняются на выбранном компьютере, только если поставить флажок перед операцией.':
    'Agents may update summaries and indexes. Use “+” to create a note for new rules. Select the backup option before each operation to keep a copy on the selected computer.',
  'По памяти': 'Library',
  'В тексте': 'Find',
  Сохранить: 'Save',
  'Закрыть Mem Editor?': 'Close Mem Editor?',
  'В трее редактор останется запущенным. Открытая заметка и несохранённые правки сохранятся в окне.':
    'Minimizing to the tray keeps the app running with your note and unsaved edits open.',
  'При выходе установится загруженное обновление.': 'The downloaded update will be installed when you quit.',
  'Обновление Mem Editor': 'Updating Mem Editor',
  'Устанавливаем версию': 'Installing version',
  'Пропущенные файлы': 'Skipped files',
  Ключ: 'Key',
  Пароль: 'Password',
  'Недавние серверы': 'Recent servers',
  'Забыть ': 'Forget ',
  'Linux по SSH': 'Linux over SSH',
  'Адрес или алиас SSH': 'Host or SSH alias',
  'Адрес сервера': 'Server address',
  Порт: 'Port',
  Авто: 'Auto',
  Логин: 'Login',
  'Из конфигурации SSH': 'From SSH config',
  'Имя пользователя': 'Username',
  'Закрытый ключ': 'Private key',
  'Полный путь к ключу': 'Full path to key',
  'Выбрать файл': 'Choose file',
  'Пароль ключа': 'Key passphrase',
  'Пароль сервера': 'Server password',
  'Если ключ зашифрован': 'If the key is encrypted',
  'Введите пароль': 'Enter password',
  'Демонстрация на тестовых записях. Не вводите реальные пароли.':
    'Demo with sample data. Do not enter real passwords.',
  'Используется OpenSSH с настройками и ключами текущего пользователя.':
    'Uses OpenSSH with your current SSH settings and keys.',
  'Используйте адрес сервера и логин. Пароли в истории не сохраняются.':
    'Enter the server address and login. Passwords are never saved in history.',
  'Для подключения нужен проверенный ключ сервера в known_hosts и подсистема SFTP на Linux.':
    'The server must have a trusted key in known_hosts and support SFTP on Linux.',
  'Подключаемся…': 'Connecting…',
  Подключиться: 'Connect',
  'Только для режима OpenSSH': 'Only for OpenSSH mode',
  Есть: 'Installed',
  Нет: 'Missing',
  'Выполняется проверка или установка…': 'Checking or installing dependencies…',
  'Для установки выбраны': 'Selected for installation',
  'Системный установщик загрузит указанные пакеты. Может потребоваться подтверждение прав администратора.':
    'The system installer will download these packages. Administrator approval may be required.',
  'Демонстрация. Системные пакеты не меняются.': 'This demo leaves your system packages unchanged.',
  'Для удалённого Linux запустите на сервере скрипт dependencies.sh с параметрами --server --check или --server --install.':
    'For a remote Linux host, run dependencies.sh on the server with --server --check or --server --install.',
  Проверить: 'Check',
  'Подтвердить установку': 'Confirm installation',
  Установить: 'Install',
  'Скопировать код': 'Copy code',
  Совпадение: 'Match',
  из: 'of',
  'Предыдущее совпадение': 'Previous match',
  'Следующее совпадение': 'Next match',
  'Служебные поля Grok': 'Grok metadata',
  'Скопировано в буфер обмена': 'Copied to clipboard',
  'Нет доступа к буферу обмена': 'Clipboard access denied',
  'Найти в тексте (Ctrl+F)': 'Find in text (Ctrl+F)',
  Найти: 'Find',
  'Убрать из избранного': 'Remove from favorites',
  'В избранное': 'Add to favorites',
  'Скопировать Markdown': 'Copy Markdown',
  Изменить: 'Edit',
  'К исходнику': 'Source',
  Предпросмотр: 'Preview',
  'Правила для всех проектов Claude': 'Rules for all Claude projects',
  'Агент может перезаписать этот файл': 'The agent may overwrite this file',
  Форматирование: 'Formatting',
  Полужирный: 'Bold',
  Курсив: 'Italic',
  Код: 'Code',
  Список: 'List',
  Цитата: 'Quote',
  'стр.': 'lines',
  'Путь к копии': 'Backup path',
  'Вернуть в редактор': 'Restore to editor',
  'Скопировать путь · ': 'Copy path · ',
  'Поиск в черновике': 'Find in draft',
  'Найти в тексте': 'Find in text',
  'Не найдено': 'No matches',
  ' из ': ' of ',
  'Предыдущее совпадение (Shift+Enter)': 'Previous match (Shift+Enter)',
  'Следующее совпадение (Enter)': 'Next match (Enter)',
  'Закрыть поиск (Esc)': 'Close search (Esc)',
  'Текст Markdown': 'Markdown text',
  'При запуске и каждые 6 часов. Новая версия установится при выходе из приложения.':
    'Check at startup and every 6 hours. New versions install when you quit.',
  'Автообновление выключено.': 'Automatic updates are off.',
  'Проверяем последнюю версию на GitHub…': 'Checking the latest release on GitHub…',
  'Загружаем и проверяем версию ': 'Downloading and verifying version ',
  'Версия ': 'Version ',
  ' проверена. Обновление установится при выходе. Сворачивание в трей оставит редактор открытым.':
    ' is verified and will install when you quit. Minimizing to the tray keeps the app running.',
  ' установлена. Перезапустите редактор, когда будете готовы.': ' is installed. Restart when you’re ready.',
  'Доступна версия ': 'Version ',
  '. После загрузки она установится при выходе.': ' is available. It will install on exit after download.',
  'Устанавливаем обновление…': 'Installing update…',
  Обновления: 'Updates',
  'Обновлять автоматически с GitHub': 'Update automatically from GitHub',
  'Установить и выйти': 'Install and quit',
  'Загрузить обновление': 'Download update',
  Инструкции: 'Instructions',
  Сводки: 'Summaries',
  Реестры: 'Indexes',
  Сессии: 'Sessions',
  Заметки: 'Notes',
  Навыки: 'Skills',
  Темы: 'Topics',
  Наблюдения: 'Observations',
  Архив: 'Archive',
  Прочее: 'Other',
} as const

export function useLocale() {
  const language = useContext(Locale)
  const t = (key: keyof typeof labels) => (language === 'en' ? labels[key] : key)
  const localError = (message: string) => (language === 'en' ? translateError(message) : message)
  return { language, t, localError }
}

const errors: Record<string, string> = {
  'Не удалось проверить подпись обновления. Установка отменена.':
    'The update signature could not be verified. Installation canceled.',
  'Повреждён пакет обновления. Установка отменена.': 'The update package is damaged. Installation canceled.',
  'Обновление ещё не установлено.': 'The update is not installed yet.',
  'Для этой системы нет пакета обновления.': 'No update package is available for this system.',
  'Не удалось связаться с GitHub. Проверьте подключение и повторите попытку.':
    'Could not reach GitHub. Check your connection and try again.',
  'GitHub не вернул файл обновления. Повторите попытку позже.':
    'GitHub did not return the update file. Try again later.',
  'Размер обновления превышает допустимый.': 'The update exceeds the size limit.',
  'Автообновление доступно только для x64.': 'Automatic updates are only available on x64.',
  'Неизвестная версия программы.': 'Unknown application version.',
  'Для проверки нужна готовая сборка.': 'Checking for updates requires a packaged build.',
  'Перезапустите редактор, чтобы продолжить.': 'Restart the editor to continue.',
  'Повторите проверку версии.': 'Check for updates again.',
  'Нужно заново загрузить обновление.': 'Download the update again.',
  'Не найден файл программы.': 'Application file not found.',
  'Не удалось завершить установку.': 'Could not finish installing the update.',
  'Не удалось заменить программу. Проверьте права на запись в её папку и свободное место.':
    'Could not replace the application. Check the folder permissions and available space.',
  'Подключение изменилось. Обновите список.': 'The connection changed. Refresh the list.',
  'Не удалось создать значок в трее. Окно осталось открытым.':
    'Could not create the tray icon. The window is still open.',
  'Включите поддержку значков StatusNotifier в панели рабочего стола. Окно осталось открытым.':
    'Enable StatusNotifier support in your desktop panel. The window is still open.',
  'Окно не найдено': 'Window not found',
  'Сервер не ответил на запрос SFTP': 'No response to the SFTP request',
  'Путь должен быть в UTF-8': 'The path must be UTF-8',
  'Не определён домашний каталог SFTP': 'SFTP home directory unavailable',
  'Нужен обычный каталог без ссылок': 'A regular directory without links is required',
  'Ожидался обычный файл': 'Expected a regular file',
  'Больше 4 МиБ': 'Over 4 MiB',
  'Превышено время чтения SFTP': 'SFTP read timed out',
  'Хранилище недоступно': 'Storage unavailable',
  'Каталог недоступен': 'Directory unavailable',
  'Файл доступен только для чтения': 'Read-only file',
  'Сервер SFTP не поддерживает posix-rename. Файл не изменён.':
    'The SFTP server does not support posix-rename. The file is unchanged.',
  'Нет домашнего каталога': 'Home directory unavailable',
  'Ссылки и точки перенаправления запрещены': 'Symbolic links and reparse points are not allowed',
  'Нужна кодировка UTF-8': 'UTF-8 encoding required',
  'Двоичный файл': 'Binary file',
  'Проверьте адрес и порт SSH': 'Check the SSH host and port',
  'Укажите логин и адрес сервера': 'Enter the username and server address',
  'Выберите файл закрытого ключа': 'Select a private key file',
  'Укажите полный путь к файлу ключа': 'Enter the full path to the key file',
  'Лишний путь к ключу': 'Unexpected key path',
  'Не удалось прочитать servers.json': 'Could not read servers.json',
  'Нужен логин': 'Username required',
  'Ключ сервера отсутствует в ~/.ssh/known_hosts или отличается. Проверьте его через OpenSSH перед подключением.':
    'Server key missing from ~/.ssh/known_hosts or changed. Verify it with OpenSSH before connecting.',
  'Выберите ключ': 'Select a key',
  'Указанный файл ключа не найден': 'Key file not found',
  'Не удалось открыть ключ. Проверьте формат файла и пароль ключа.':
    'Could not open the key. Check its format and passphrase.',
  'Введите пароль': 'Enter a password',
  'Автоматический режим использует OpenSSH': 'Automatic mode uses OpenSSH',
  'Сервер отклонил вход. Проверьте логин и способ аутентификации.':
    'The server rejected the login. Check the username and authentication method.',
  'Превышено время подключения SSH': 'SSH connection timed out',
  'Подключитесь к серверу заново.': 'Reconnect to the server.',
  'Не удалось прочитать результат проверки': 'Could not read the check result',
  'Введите адрес вида user@server или алиас из SSH config': 'Enter user@server or an SSH config alias',
  'Файл изменился на диске. Скопируйте свой черновик и обновите список.':
    'The file changed on disk. Copy your draft and refresh the list.',
  'Удалять можно только существующие Markdown-файлы памяти':
    'Only existing Markdown memory files can be deleted',
  'Размер файла с переводами строк превышает 4 МиБ': 'File size including line endings exceeds 4 MiB',
  'Недопустимый путь к записи памяти': 'Invalid memory entry path',
  'Нужен текст UTF-8 без NUL размером до 4 МиБ': 'Use UTF-8 text without NUL characters, up to 4 MiB',
  'Запись отсутствует или изменилась. Обновите список.':
    'The entry is missing or has changed. Refresh the list.',
  'Укажите заголовок длиной от 1 до 70 символов': 'Enter a title of 1 to 70 characters',
  'Недоступная папка заметок': 'Note folder unavailable',
  'Недопустимый путь': 'Invalid path',
  'Такой файл уже есть': 'File already exists',
  'Недопустимая граница выделения': 'Invalid selection boundary',
  'Проверьте размер текста и выделение': 'Check the selection and text length',
  'Размер превышает 4 МиБ': 'Size exceeds 4 MiB',
  'Для поиска введите до 512 символов': 'Search text is limited to 512 characters',
  'Не удалось выполнить поиск': 'Search failed',
}
const messagesWithDetails = [
  [
    'Не удалось вернуть предыдущую версию. Её файл остался в {}',
    'Could not restore the previous version. The file is in {}',
  ],
  [
    'SFTP · {}. Не удалось подтвердить запись. Скопируйте черновик и перечитайте файл перед повторной попыткой.',
    'SFTP · {}. Could not confirm the write. Copy the draft and reload the file before trying again.',
  ],
  ['Проверьте доступ к подсистеме SFTP · {}', 'Check access to the SFTP subsystem · {}'],
  ['{} · больше 4 МиБ', '{} · over 4 MiB'],
  ['{} · лимит 5000 файлов или 32 МиБ', '{} · limit of 5,000 files or 32 MiB'],
  ['{} · лимит 32 МиБ', '{} · 32 MiB limit'],
  [
    'SFTP · {}. Не удалось подтвердить удаление. Обновите список.',
    'SFTP · {}. Could not confirm deletion. Refresh the list.',
  ],
  ['{} · нет доступа или это ссылка', '{} · access denied or symbolic link'],
  ['Ошибка SSH · {}', 'SSH error · {}'],
  ['Список серверов не сохранён · {}', 'Could not save server history · {}'],
  ['Не удалось выполнить операцию. {}', 'Operation failed. {}'],
  ['Не удалось запустить OpenSSH · {}', 'Could not launch OpenSSH · {}'],
]

// Translate only messages from the application. Paths, remote details and file contents
// are never passed through the interface dictionary.
function translateError(message: string): string {
  if (Object.hasOwn(errors, message)) return errors[message]
  for (const [pattern, translated] of messagesWithDetails) {
    const [before, after] = pattern.split('{}')
    if (message.startsWith(before) && message.endsWith(after)) {
      const detail = message.slice(before.length, message.length - after.length)
      return translated.replace('{}', () => detail)
    }
  }
  const i = message.lastIndexOf(' · ')
  if (i >= 0 && Object.hasOwn(errors, message.slice(i + 3)))
    return message.slice(0, i + 3) + errors[message.slice(i + 3)]
  return message
}
