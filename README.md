# csv2json

A small command-line tool and library that converts CSV to JSON, with no runtime dependencies.

**Status:** skeleton only. The command and library are not implemented yet; see the
[design spec](docs/specs/build-csv2json-a-small-typescript-command-line-8fnt5a.md).

## Requirements

Node.js 22 or later (22.12 or later for development) and npm.

## Run from source

```sh
npm install
npm run build
node dist/bin.js
```

Until the CLI is built, this prints `csv2json: not implemented yet` and exits 1.

## Develop

| Command             | What it does                               |
| ------------------- | ------------------------------------------ |
| `npm run build`     | Compile `src/` to `dist/`                  |
| `npm test`          | Build, then run the Vitest tests in `test/` |
| `npm run lint`      | Run ESLint and check Prettier formatting   |
| `npm run typecheck` | Type-check sources and tests               |

CI (`.github/workflows/ci.yml`) runs install, lint, type-check, build and test on Node 22.

## Deploy

There is nothing to deploy. The package is private and is not published; use it from a
source checkout.
