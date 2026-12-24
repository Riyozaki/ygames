# AGENTS.md — точка входа для агента (сессии и после компрессии)

Проект: инди 3D-хоррор-бродилка в духе Backrooms (веб, Three.js).

## Читать в начале работы, по порядку
1. `ARENA_RULES.md` — железные правила (крупные блоки без микро-вопросов; конец
   работы = отчёт + `ask_user`; максимум качества без вертикальных срезов).
2. `STATE.md` — где мы сейчас, что дальше, известные проблемы, команды.
3. `DESIGN.md` — концепт, решения, план блоков, процесс блока.
4. `QUESTIONS.md` — банк из 50 решённых вопросов игры.
5. `RESEARCH.md` — что взяли из лучших похожих проектов.

## Агентские скиллы (установлены в `.skills/`)
Перед блоком читать релевантные `SKILL.md` из
`.skills/awesome-gamedev-agent-skills/`:

| Блок | Скиллы |
|---|---|
| 1 Движок | `web-engines/threejs-scene-setup`, `threejs-materials-lighting`, `disciplines/shader-programming`, `camera-systems`, `input-systems`, `game-feel` |
| 2 Мир | `disciplines/procedural-gen`, `level-design` |
| 3 Звук | `disciplines/audio-design` |
| 4 Сущности | `disciplines/game-ai`, `ai-behavior-trees-utility-ai` |
| 5 Выживание | `disciplines/save-systems` |
| 6 Сюжет | `workflows/game-docs`, `disciplines/dialogue-systems` |
| 7 Интерфейс | `disciplines/game-ui-ux` |
| 8 Полировка | `disciplines/performance-optimization`, `game-visuals`, `game-feel` |
| всегда | `workflows/game-loop`, `web-engines/web-game-playtest` |

## Процесс блока (железные шаги)
1. Обновить `STATE.md` (взялся за что).
2. Код: data-driven таблицы, модули <~400 строк, сид-детерминизм где уместен.
3. `npm run verify` (typecheck + тесты + build) — зелёный.
4. Гейт блока: измеряемые критерии (формат из `RESEARCH.md`, §2.1).
5. Живое превью → отчёт → **`ask_user` в конце**.

## Полезное
- Команды: `npm install`, `npm run dev`, `npm run build`, `npm test`.
- QA без браузера в песочнице: Vitest-валидаторы; визуал — живое превью.
- Ветка сессии: `arena/e51edfca-ygames`. Всё — только в неё.
