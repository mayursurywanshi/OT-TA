# Feature-based project architecture

Every new feature must have its own logical folder, containing its related implementation files. Shared infrastructure and reusable code remain centralized. Avoid flat module directories containing unrelated features, duplicated business logic, unnecessary nesting and unnecessary abstractions.

## Ownership and import conventions

- Keep each backend feature's routes, service, and repository in its own folder. Routes own HTTP concerns. Services own feature rules and transactions. Repositories own SQLite queries and mapping. Shared OT errors live in `backend/src/modules/ot/common/`.
- Keep migrations and database connection management under `backend/src/database/`. Keep environment handling, the Fastify composition root, Electron, and the shared health service outside feature directories.
- Keep the existing verification screen in `frontend/src/pages/verification/`. `App.tsx` remains the frontend entry component. App-wide health communication and theme files stay in `services/` and `styles/`.
- Create frontend folders as they become useful. Future OT features have separate dashboard, register, duty-entry, saved-registers, print-preview, and printed-documents folders. Duty-entry components render inside the register table. The proposed Home feature lives in `frontend/src/modules/home/`. See the [Day 3 frontend architecture](frontend/architecture.md) for screen ownership, navigation and integration.
- Keep shared types and validation under `shared/`, grouped by feature. Shared code is usable without filesystem or database access. Extract common types when multiple features use them.
- Use kebab-case for feature folders and files, direct relative imports with ESM `.js` specifiers, and `import type` for type-only imports. Keep dependency flow from routes through services to repositories, and keep shared code independent of backend and frontend modules.
- Mirror backend feature names beneath `backend/tests/`. Keep infrastructure and desktop tests in their own directories, and frontend shared tests beside the code they exercise. Test databases are isolated. When moving code, review explicit Docker and packaging allowlists as well as recursive discovery.

## Train and station lookup features

Backend files are grouped under `backend/src/modules/train/{train,station,common}/`. Shared contracts live under `shared/types/train/` and `shared/validations/train/`. Isolated HTTP tests are grouped under `backend/tests/modules/train/{train,station}/`. These features supply local autocomplete data and use the existing SQLite infrastructure.

## Desktop business transport

The [IPC guide](electron-ipc.md) documents the feature handlers under `backend/src/electron/ipc/`, shared contracts under `shared/types/ipc/`, and frontend feature adapters. The Electron main process owns its SQLite connection and calls the same business services as Fastify.

## Source tree

The root has one npm project and one common ignored `.env` file. The tree shows project directories and source files, including existing reserved directories. It omits placeholders, local data, ignored tools and generated output.

```text
OT-TA/
├── .githooks/
│   ├── pre-commit
│   └── pre-push
├── .github/
│   └── workflows/
│       └── windows-build.yml
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   └── environment.ts
│   │   ├── database/
│   │   │   ├── migrations/
│   │   │   │   └── 001-initial.ts
│   │   │   ├── cli.ts
│   │   │   ├── connection.ts
│   │   │   ├── location.ts
│   │   │   └── migrations.ts
│   │   ├── electron/
│   │   │   ├── ipc/
│   │   │   │   ├── common/
│   │   │   │   │   └── handler.ts
│   │   │   │   ├── ot/
│   │   │   │   │   ├── duty-entry/
│   │   │   │   │   │   └── duty.ipc.ts
│   │   │   │   │   └── register/
│   │   │   │   │       └── register.ipc.ts
│   │   │   │   ├── train/
│   │   │   │   │   ├── station.ipc.ts
│   │   │   │   │   └── train.ipc.ts
│   │   │   │   ├── business-smoke.ts
│   │   │   │   └── business.ts
│   │   │   ├── database.ts
│   │   │   ├── ipc.ts
│   │   │   ├── main.ts
│   │   │   ├── preload.cts
│   │   │   ├── protocol.ts
│   │   │   ├── smoke.ts
│   │   │   ├── storage.ts
│   │   │   └── window.ts
│   │   ├── middleware/
│   │   ├── modules/
│   │   │   ├── ot/
│   │   │   │   ├── common/
│   │   │   │   │   └── ot.errors.ts
│   │   │   │   ├── duty-entry/
│   │   │   │   │   ├── duty.repository.ts
│   │   │   │   │   ├── duty.routes.ts
│   │   │   │   │   └── duty.service.ts
│   │   │   │   └── register/
│   │   │   │       ├── register.repository.ts
│   │   │   │       ├── register.routes.ts
│   │   │   │       └── register.service.ts
│   │   │   ├── print/
│   │   │   ├── ta/
│   │   │   └── train/
│   │   │       ├── common/
│   │   │       │   ├── lookup.errors.ts
│   │   │       │   ├── lookup.repository.ts
│   │   │       │   └── lookup.routes.ts
│   │   │       ├── station/
│   │   │       │   ├── station.repository.ts
│   │   │       │   ├── station.routes.ts
│   │   │       │   └── station.service.ts
│   │   │       └── train/
│   │   │           ├── train.repository.ts
│   │   │           ├── train.routes.ts
│   │   │           └── train.service.ts
│   │   ├── routes/
│   │   │   └── health.ts
│   │   ├── services/
│   │   │   └── health.ts
│   │   ├── utils/
│   │   ├── app.ts
│   │   └── server.ts
│   └── tests/
│       ├── database/
│       │   └── database.test.ts
│       ├── electron/
│       │   ├── business-ipc.test.ts
│       │   └── desktop.test.ts
│       ├── modules/
│       │   ├── ot/
│       │   │   ├── duty-entry/
│       │   │   │   └── duty.test.ts
│       │   │   └── register/
│       │   │       └── register.test.ts
│       │   └── train/
│       │       ├── station/
│       │       │   └── station.test.ts
│       │       └── train/
│       │           └── train.test.ts
│       └── app.test.ts
├── docs/
│   ├── architecture.md
│   ├── database.md
│   ├── electron-ipc.md
│   ├── ot-duty-api.md
│   ├── ot-register-api.md
│   ├── station-api.md
│   └── train-api.md
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── modules/
│   │   │   ├── ot/
│   │   │   │   ├── duty-entry/
│   │   │   │   │   └── duty-api.ts
│   │   │   │   └── register/
│   │   │   │       └── register-api.ts
│   │   │   ├── ta/
│   │   │   └── train/
│   │   │       ├── common/
│   │   │       │   └── lookup-api.ts
│   │   │       ├── station/
│   │   │       │   └── station-api.ts
│   │   │       └── train/
│   │   │           └── train-api.ts
│   │   ├── pages/
│   │   │   └── verification/
│   │   │       └── verification-page.tsx
│   │   ├── services/
│   │   │   ├── api.test.ts
│   │   │   ├── api.ts
│   │   │   ├── business-transport.test.ts
│   │   │   └── business-transport.ts
│   │   ├── styles/
│   │   │   ├── application.css
│   │   │   └── theme.ts
│   │   ├── utils/
│   │   ├── App.tsx
│   │   └── main.tsx
│   └── index.html
├── scripts/
│   ├── packaging/
│   │   └── verify.mjs
│   └── security/
│       ├── check.mjs
│       ├── setup.sh
│       └── test.sh
├── shared/
│   ├── constants/
│   │   └── application.ts
│   ├── types/
│   │   ├── ipc/
│   │   │   ├── duty-entry.ts
│   │   │   ├── lookups.ts
│   │   │   ├── register.ts
│   │   │   └── result.ts
│   │   ├── ot/
│   │   │   ├── common.ts
│   │   │   ├── duty-entry.ts
│   │   │   └── register.ts
│   │   ├── train/
│   │   │   ├── station.ts
│   │   │   └── train.ts
│   │   └── desktop.ts
│   └── validations/
│       ├── ot/
│       │   ├── duty-entry.ts
│       │   └── register.ts
│       ├── train/
│       │   ├── common.ts
│       │   ├── station.ts
│       │   └── train.ts
│       └── health.ts
├── .dockerignore
├── .editorconfig
├── .env.example
├── .gitignore
├── .gitleaks.toml
├── .nvmrc
├── .prettierignore
├── docker-compose.yml
├── Dockerfile
├── electron-builder.yml
├── eslint.config.mjs
├── package-lock.json
├── package.json
├── README.md
├── tsconfig.backend.json
├── tsconfig.desktop.json
├── tsconfig.json
├── vite.config.ts
└── vitest.config.ts
```
