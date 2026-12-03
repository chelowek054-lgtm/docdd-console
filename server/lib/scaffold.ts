import { PREFIX_BY_TYPE, RECORD_TYPES, SECTION_BY_TYPE, type LinkKind, type RecordType, type SectionKey } from './types';
import { journalLine, yamlSafe } from './write';
import type { DomainPart } from './domain-map';

export { PREFIX_BY_TYPE, SECTION_BY_TYPE };

/**
 * Заведение записей и формата: шаблоны, слаги, выдача номеров. Чистые функции
 * над строками — папки создаёт маршрут.
 */

/** Папки разделов по умолчанию: те же имена, что в примере контракта. */
export const DEFAULT_PATHS: Readonly<Record<SectionKey, string>> = {
  requirements: 'requirements',
  design: 'design',
  decisions: 'decisions',
  contracts: 'contracts',
  tasks: 'tasks',
  phases: 'phases',
  tests: 'tests',
  diagrams: 'diagrams',
  maps: 'maps',
  reference: 'reference',
  defects: 'defects', releases: 'releases'
};

const CYRILLIC: Readonly<Record<string, string>> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
};

/**
 * Слаг латиницей (docs/02-workspace-contract.md): кириллица в имени файла
 * работает не везде одинаково, а имя файла для процесса ничего не значит.
 */
export function slugify(title: string, limit = 48): string {
  const latin = [...title.toLowerCase()]
    .map((letter) => CYRILLIC[letter] ?? letter)
    .join('');

  const slug = latin
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, limit)
    .replace(/-+$/, '');

  // Заголовок мог не дать ни одной подходящей буквы — имя файла всё равно нужно.
  return slug || 'zapis';
}

/**
 * Следующий свободный номер. Номера не переиспользуются: удалённая запись
 * оставляет дыру, и занимать её нельзя — ссылка на прежнюю не должна вдруг
 * указать на другое.
 */
export function nextId(type: RecordType, taken: Iterable<string>): string {
  const prefix = PREFIX_BY_TYPE[type];
  let highest = 0;
  for (const id of taken) {
    const match = new RegExp(`^${prefix}-(\\d{4})$`).exec(id);
    if (match?.[1]) highest = Math.max(highest, Number(match[1]));
  }
  if (highest >= 9999) {
    throw new Error(`Свободных номеров для типа \`${type}\` не осталось: последний ${prefix}-9999.`);
  }
  return `${prefix}-${String(highest + 1).padStart(4, '0')}`;
}

export function fileNameFor(id: string, title: string): string {
  return `${id}-${slugify(title)}.md`;
}

export interface TemplateInput {
  id: string;
  type: RecordType;
  title: string;
  today: string;
  owner?: string;
  /** Запись прежнего курса, из которой перенесена эта (A-0001). */
  derivedFrom?: string;
  links?: Partial<Record<LinkKind, string[]>>;
  /** Вид проверки: схема требует его у записей типа `verification`; у справки — вид (`component`, `api`, `technique`, `data`). */
  kind?: string; environment?: string; build?: string; /* у дефекта `kind` — серьёзность (R-0063) */
  releaseScope?: { tasks: string[]; requirements: string[]; checks: string[]; capabilities: string[] };
  /** Только у справки: одна строка — что решает; она попадает в индекс (docs/13-reference.md). */
  summary?: string;
  /** Только у справки: откуда взято. */
  source?: string;
  /** Только у справки: дата получения. */
  fetched?: string;
  /** Только у задачи: `none` — «заглянул в справочник, подходящего нет» (docs/13-reference.md). */
  reuse?: string;
  /** Что за изменение: `feature` потребует карты ещё до `ready`. */
  change?: string;
  /**
   * Тело записи. Не задано — заготовка с подсказкой, что писать. Задаётся
   * при разборе входящего: текст там уже есть, и просить писать его заново
   * значило бы терять сделанное (docs/10-inbox.md).
   */
  body?: string;
  /**
   * Откуда запись взялась: заметки входящего. Уходят в журнал одной строкой —
   * через месяц вопрос «откуда это» задаётся обязательно. Записи с одной
   * заметкой и с несколькими выглядят одинаково: список из одного элемента.
   */
  sources?: string[];
  /**
   * Только для карт: возможности, предложенные разбором входящего — уходят
   * блоком ```docdd-functional под текстом тела (docs/06-phases.md, фаза 12).
   */
  capabilities?: {
    id: string; title?: string; parent?: string; summary?: string;
    status?: string; note?: string; priority?: string; horizon?: string;
  }[];
  /** Только для карт: связи между возможностями — в тот же блок. */
  relations?: { from: string; to: string; type: string; summary?: string }[];
  /** Только для карт: доменная карта — блоком `docdd-domain` (R-0119). */
  domain?: DomainPart;
  /** Только для решений: область архитектора (R-0120). */
  area?: string;
  /** Только для карт: вектор проекта — уходит в тот же блок `docdd-functional`. */
  vision?: { problem?: string; audience?: string; outcome?: string; not?: string };
  /**
   * Только для карт: `intent: true` — карта намерения, сверка с кодом не
   * запускается (docs/07-maps.md, «Карта-намерение на пачку задач»).
   */
  intent?: boolean;
}

/** Начальный статус: всё заводится черновиком, задача — очередью. */
export function initialStatus(type: RecordType): string {
  if (type === 'task') return 'backlog';
  if (type === 'phase') return 'planned';
  return 'draft';
}

/**
 * Тело карты с предложенными возможностями: прозу — если она есть — и под ней
 * фенс-блок `docdd-functional`, тем же приёмом, что и у карт, написанных
 * руками (docs/07-maps.md). Собирается кодом, а не текстом модели: так модели
 * не нужно помнить синтаксис фенс-блока и рисковать сломать его экранированием.
 */
function bodyWithCapabilities(
  prose: string,
  capabilities: NonNullable<TemplateInput['capabilities']>,
  vision?: TemplateInput['vision'],
  relations: NonNullable<TemplateInput['relations']> = []
): string {
  const added = {
    ...(vision ? { vision } : {}),
    ...(capabilities.length > 0 ? { capabilities } : {}),
    ...(relations.length > 0 ? { relations } : {})
  };
  const block = ['```docdd-functional', JSON.stringify({ added }, null, 2), '```'];
  return prose === '' ? block.join(NEW_LINE) : [prose, '', ...block].join(NEW_LINE);
}

/**
 * Текст новой записи. Тело — подсказка человеку о том, что в нём должно быть;
 * дальше оно принадлежит только ему.
 */
/** Заготовка проверки — канон тест-кейса (ISO/IEC/IEEE 29119-3): без шагов и ожидаемого её не прогнать. */
const VERIFICATION_BODY = [
  'Что проверяем и по какому критерию требования.',
  '',
  '## Предусловия',
  '',
  '- Что должно быть готово до начала.',
  '',
  '## Шаги',
  '',
  '1. Действие — ожидаемый результат.',
  '',
  '## Ожидаемый результат',
  '',
  'Что считается «прошла».'
].join('\n');

/** Заголовок без текста: правило `task_expected_missing` напомнит заполнить (R-0108). */
const TASK_BODY = 'Что делаем и чего не делаем.\n\n## Ожидаемый результат\n';

export function recordTemplate(input: TemplateInput, eol = '\n'): string {
  const lines = [
    '---',
    `id: ${input.id}`,
    `type: ${input.type}`,
    `title: ${yamlSafe(input.title)}`,
    `status: ${initialStatus(input.type)}`
  ];
  if (input.owner) lines.push(`owner: ${yamlSafe(input.owner)}`);
  if (input.type === 'task' && input.change) lines.push(`change: ${input.change}`);
  if (input.type === 'task' && input.reuse === 'none') lines.push('reuse: none');
  if (input.type === 'decision' && input.area) lines.push(`area: ${yamlSafe(input.area)}`);
  if (input.derivedFrom) lines.push(`derived_from: ${input.derivedFrom}`);
  // «Сегодня» может прийти с временем (ADR-0039): оно — для строки журнала, в даты идёт только день.
  const day = input.today.slice(0, 10);
  lines.push(`created: ${day}`, `updated: ${day}`);
  if (input.type === 'map' && input.intent) lines.push('intent: true');
  if (input.type === 'verification') lines.push(`kind: ${yamlSafe(input.kind ?? 'manual')}`);
  if (input.type === 'release') { lines.push(`version: ${yamlSafe(input.kind ?? '')}`); if (input.environment) lines.push(`environments: [${input.environment.split(',').map((e) => yamlSafe(e.trim())).filter(Boolean).join(', ')}]`); if (input.releaseScope) lines.push(`scope: ${JSON.stringify(input.releaseScope)}`); }
  if (input.type === 'defect') {
    lines.push(`severity: ${yamlSafe(input.kind ?? 'major')}`);
    if (input.environment) lines.push(`environment: ${yamlSafe(input.environment)}`);
    if (input.build) lines.push(`build: ${yamlSafe(input.build)}`);
  }
  if (input.type === 'reference') {
    lines.push(`summary: ${yamlSafe(input.summary ?? '')}`);
    if (input.kind) lines.push(`kind: ${yamlSafe(input.kind)}`);
    if (input.source) lines.push(`source: ${yamlSafe(input.source)}`);
    lines.push(`fetched: ${input.fetched ?? day}`);
  }

  const links = input.links ?? {};
  const kinds = (Object.keys(links) as LinkKind[]).filter((kind) => (links[kind]?.length ?? 0) > 0);
  if (kinds.length > 0) {
    lines.push('links:');
    for (const kind of kinds) lines.push(`  ${kind}: [${(links[kind] ?? []).join(', ')}]`);
  } else if (input.type === 'task') {
    // Задаче схема требует `links`, даже пустые: связь появится, когда появится.
    lines.push('links: {}');
  }

  const said = (input.body ?? '').trim();
  const capabilities = input.capabilities ?? [];
  const relations = input.relations ?? [];
  const domain = input.type === 'map' && input.domain && Object.values(input.domain).some((list) => (list?.length ?? 0) > 0) ? input.domain : null;
  const functionalBody = capabilities.length > 0 || relations.length > 0 || input.vision
    ? bodyWithCapabilities(said, capabilities, input.vision, relations)
    : null;
  // Доменная карта — своим блоком под функциональным, тем же приёмом: синтаксис собирает код, а не модель.
  const domainBlock = domain ? ['```docdd-domain', JSON.stringify({ added: domain }, null, 2), '```'].join(NEW_LINE) : null;
  const body = functionalBody !== null || domainBlock !== null
    ? [functionalBody ?? said, domainBlock].filter((part): part is string => !!part && part !== '').join(NEW_LINE + NEW_LINE)
    : (said === ''
      ? (input.type === 'reference' ? 'Что это, когда брать, ограничения, примеры использования.' : input.type === 'verification' ? VERIFICATION_BODY : input.type === 'task' ? TASK_BODY : 'Зачем это, что делаем, чего не делаем, как понять, что готово.')
      : said);

  const sources = input.sources ?? [];
  const action = sources.length > 0 ? `заведена из ${sources.join(', ')}` : 'заведена';

  lines.push(
    '---',
    '',
    `# ${input.title}`,
    '',
    ...body.split(NEW_LINE),
    '',
    '## Журнал',
    '',
    journalLine(input.today, action, 'приложение'),
    ''
  );

  return lines.join(eol);
}

/** Склад сырых заметок по умолчанию: он же попадает в манифест (docs/10-inbox.md). */
export const DEFAULT_INBOX = 'docs/inbox';

export interface ManifestInput {
  id: string;
  name: string;
  description?: string;
  /** Где склад сырых заметок: правила для модели называют его поимённо. */
  inbox?: string;
}

/**
 * Манифест пустого проекта. Пишется текстом, а не сериализацией объекта:
 * человек будет его читать и править, и порядок ключей с комментариями здесь
 * важнее краткости кода.
 */
export function manifestYaml(input: ManifestInput, eol = '\n'): string {
  const lines = [
    'contract: docdd.workspace/1',
    'project:',
    `  id: ${input.id}`,
    `  name: ${input.name}`
  ];
  if (input.description) lines.push(`  description: ${input.description}`);
  lines.push(
    'paths:',
    ...(Object.keys(DEFAULT_PATHS) as SectionKey[]).map((key) => `  ${key}: ${DEFAULT_PATHS[key]}`),
    'sources:',
    '  # Где лежит код: по нему проверяются ссылки из документов.',
    '  code: []',
    '  # Где лежит старая документация: с неё начинается импорт.',
    '  docs: []',
    '  # Где живёт клиентская часть: по ней строится карта пользовательских путей.',
    '  client: []',
    '  # Где лежат сырые заметки: из них заводятся записи (docs/10-inbox.md).',
    `  inbox: [${input.inbox ?? DEFAULT_INBOX}]`,
    'roles:',
    '  - id: architect',
    '    name: Архитектор', ...EXTRA_ROLE_LINES,
    'policy:',
    '  require_approved_docs_before_dev: true',
    '  require_verification_before_done: true',
    '  stale_in_progress_days: 14',
    '  map_portion_files: 40',
    ''
  );
  return lines.join(eol);
}

/**
 * Правила для модели, работающей в этом проекте. Кладутся в корень при
 * заведении формата: без них модель, запущенная в папке проекта, про DocDD не
 * знает ничего и работает мимо правил (docs/08-usage.md).
 *
 * Файл — про порядок работы, а не про устройство проекта: устройство живёт в
 * картах и меняется, порядок — нет.
 */
const NEW_LINE = String.fromCharCode(10);

const DOCDD_IGNORE_LINE = '.docdd/';

/**
 * `.gitignore` с обязательной строкой `.docdd/`.
 *
 * `.docdd/worktrees/` — рабочие деревья задач и починки, каждое со своим
 * `.git`. Не исключишь их из чужого репозитория — git проекта увидит вложенный
 * `.git` как gitlink и станет считать рабочий каталог грязным при каждом новом
 * коммите внутри дерева задачи, хотя человек ничего не менял (так вышло на
 * InteractMed: слияние отказало с «есть несохранённые изменения», хотя
 * человек ничего не трогал). `existing` — уже имеющийся файл, `null`, если
 * его ещё нет.
 */
export function gitignoreWithDocdd(existing: string | null, eol = NEW_LINE): string {
  if (existing === null) return DOCDD_IGNORE_LINE + eol;

  const already = existing
    .split(/\r?\n/)
    .some((line) => line.trim() === DOCDD_IGNORE_LINE || line.trim() === '.docdd');
  if (already) return existing;

  const separator = existing.endsWith(eol) || existing === '' ? '' : eol;
  return existing + separator + DOCDD_IGNORE_LINE + eol;
}

export function claudeMd(input: ManifestInput, eol = NEW_LINE): string {
  const lines = [
    `# ${input.name}: правила работы`,
    '',
    'Проект ведётся по **Documentation Driven Development**: документ ведёт код.',
    '',
    '```',
    'намерение → правка документа → подтверждение человеком → код → сверка',
    '```',
    '',
    '## Главное правило',
    '',
    '**Изменение кода не начинается, пока правка документации не подтверждена',
    'человеком.** Не «показана» — подтверждена. Молчание подтверждением не',
    'является.',
    '',
    'На практике:',
    '',
    '1. Найти запись в `docs/development`, которая описывает то, что предстоит',
    '   менять. Нет такой — сперва завести её, а не начинать с кода.',
    '2. Внести правку и показать человеку, назвав, что изменится в коде.',
    '3. Дождаться подтверждения.',
    '4. Написать код — ровно то, что описано, не больше.',
    '5. Сверить: документ и код говорят одно и то же.',
    '',
    'Исключения: опечатки, форматирование, переименование внутреннего, починка',
    'дефекта, восстанавливающая уже описанное поведение. Если дефект показал, что',
    'документ описывал не то, — сперва правится документ.',
    '',
    '## Правила реализации',
    '',
    'У любой реализации — четыре вещи: **требование**, **способ проверки**,',
    '**задача** и **запись в картах** (кодовая база / потоки данных /',
    'пользовательские пути — какие затронуты, можно все).',
    '',
    '- **Новая функция — сперва в функциональную карту**: подпунктом большого',
    '  функционала или новой группой верхнего уровня. Потом требование, проверка,',
    '  задача, код.',
    '- **Функциональная карта — источник правды.** Курс меняется в ней первым,',
    '  новой записью `map` (время и автор — в журнале), и только потом в',
    '  требованиях и задачах.',
    '- **Вектор проекта** — какую проблему решает продукт, для кого, чего он не',
    '  делает — лежит наверху функциональной карты (`vision`). Что вектору не',
    '  служит, молча не берём: спрашиваем человека.',
    '- **DRY — сперва справочник.** Перед новой функцией или рефакторингом открой',
    '  `docs/development/reference/INDEX.md`: что уже решает то же самое. Нашлось —',
    '  переиспользуй и назови в задаче (`reuses` на справку или путь модуля); нет —',
    '  `reuse: none`. Индекс ведёт приложение, руками он не правится.',
    '- **Основа — DDD и чистая архитектура** (слои внутрь, доменная карта); монолит, база, транзакции — решает архитектор.',
    '- Закрыта задача — отметь возможность «реализовано» или «частично». Работа',
    '  идёт маленькими законченными кусками, как в Scrum и Agile, но без церемоний.',
    '',
    '## Где что лежит',
    '',
    '`docs/development` — записи процесса. У каждой свой тип, идентификатор и',
    'статус:',
    '',
    '| Тип | Префикс | О чём |',
    '|---|---|---|',
    '| requirement | `R-` | Что нужно и зачем |',
    '| design | `D-` | Как решено делать |',
    '| decision | `A-` | Выбор с последствиями |',
    '| contract | `C-` | Договорённость на стыке |',
    '| task | `T-` | Что делаем сейчас |',
    '| phase | `P-` | Из чего состоит этап |',
    '| verification | `V-` | Чем проверяется |',
    '| reference | `S-` | Справка: что уже есть внутри и снаружи |',
    '| map | `M-` | Устройство: код, потоки, пути |',
    '',
    'Номера не переиспользуются: удалённая запись оставляет дыру, и это',
    'нормально.',
    '',
    '## Чего делать нельзя',
    '',
    '- **Не подтверждать документы за человека.** Статус `approved` ставит',
    '  человек через приложение — это его действие, и подменять его нельзя.',
    '- **Не переписывать тело чужих записей.** Меняются front matter и строка в',
    '  разделе «Журнал»; остальное — правка смысла, а её подтверждают.',
    '- **Не начинать задачу без требования.** У задачи обязателен `implements`,',
    '  начиная со статуса `ready`: работа без требования не проверяется фактом.',
    '- **Не обходить правило кнопкой.** Ошибка валидатора — свойство процесса, а',
    '  не досадная помеха.',
    '',
    '## Утверждение требует свидетельства',
    '',
    'Сказал «модуль A зависит от B» — покажи строку: путь, номер, фрагмент.',
    'Приложение сверяет каждое свидетельство с настоящим файлом. Утверждение без',
    'свидетельства — мнение, а не карта.',
    '',
    'Чего не понял — так и скажи. Догадка, выданная за факт, дороже пробела.',
    '',
    '## Куда складывать сырое',
    '',
    'Обсуждение, бриф, набросок — всё, до чего договорились, но что ещё не',
    `разложено на записи, — кладётся файлами в \`${input.inbox ?? DEFAULT_INBOX}\`. Это склад:`,
    'из него потом заводят требования и задачи.',
    '',
    '- **Один файл — одна тема.** Разбор идёт по файлам, и файл на сорок разных',
    '  мыслей разложится хуже, чем сорок файлов по одной.',
    '- Имя — по смыслу, латиницей через дефис: `oplata-kartoy.md`.',
    '- Внутри — своими словами: зачем нужно, что считается сделанным, чего не',
    '  делаем, что мешает. Никакой схемы: форму придаст приложение.',
    '- **Не выдумывай номера** вида `R-0001` и **не пиши front matter**: это не',
    '  запись процесса, а заметка.',
    '- **Не клади заметки в `docs/development`** — там схема, и сырой текст даст',
    '  ошибку разбора.',
    '',
    'Что дальше: во вкладке «Входящее» человек нажимает «Разобрать входящее» —',
    'приложение показывает список записей, которые из заметок выходят, человек',
    'его правит и заводит. Номера выдаёт приложение, статус у всех заведённых —',
    'черновик.',
    '',
    'Поэтому не заводи записи сам и не проси об этом: твоя часть — положить',
    'заметку так, чтобы её было из чего разложить.',
    '',
    '## Язык',
    '',
    'Записи и общение — по-русски. Комментарий объясняет **почему**, а не',
    'пересказывает код.',
    ''
  ];
  return [...lines, ...TEAM_LINES].join(eol);
}

export function isRecordType(value: string): value is RecordType {
  return (RECORD_TYPES as readonly string[]).includes(value);
}

/**
 * Роли команды сверх архитектора (R-0058). Вынесены в конец файла и вставлены в
 * ту же строку шаблона: так не сдвигаются строки, на которые ссылаются карты.
 */
const EXTRA_ROLE_LINES: readonly string[] = [
  '  - id: developer', '    name: Разработчик',
  '  - id: designer', '    name: Дизайнер',
  '  - id: qa', '    name: Тестировщик',
  '  - id: devops', '    name: Девопс',
  '  - id: support', '    name: Сопровождение',
  '  - id: pm', '    name: Менеджер проекта',
  '  - id: analyst', '    name: Аналитик',
  '  - id: domain', '    name: Доменный специалист',
  '  - id: viewer', '    name: Наблюдатель'
];

/**
 * Выжимка правил команды для CLAUDE.md нового проекта (T-0043): роли и
 * практики. Вынесена в конец файла, чтобы шаблон выше не сдвигался.
 */
const TEAM_LINES: readonly string[] = [
  '## Команда и практики',
  '',
  'Роли заданы в `project.yaml`: архитектор, разработчик, дизайнер, тестировщик, девопс,',
  'сопровождение, менеджер проекта, аналитик, доменный специалист, наблюдатель. У каждой',
  'роли своя часть записей; чужую часть без подтверждения её владельца не правим.',
  '',
  'Встроенные практики консоли подключены по умолчанию (`builtin`, тег `general`):',
  'стиль кода, стек, архитектура. Они уходят в запрос на задачу — читай их, а не',
  'выдумывай своих.',
  ''
];

/** Заготовка вектора для первой карты нового проекта: человек заменит её своими словами. */
export const VISION_STUB = { problem: 'Какую проблему решает продукт.', audience: 'Для кого он.', outcome: 'Как понять, что получилось.', not: 'Чего он не делает.' };
