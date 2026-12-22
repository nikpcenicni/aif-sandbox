# csv2json: CSV to JSON command-line tool and library

## Summary

`csv2json` converts CSV to a JSON array of objects. The first record is the header, and each later record becomes one object keyed by header name. It ships as a command (`csv2json [options] [file]`, reading stdin when no file is given) and as an ES module library (`parseCsv`). It has no runtime dependencies. Malformed input produces one clear message with a line and column on stderr, nothing on stdout, and a non-zero exit code.

The repository currently contains only a one-line `README.md`, so there is no existing code or convention to fit.

## Goals and non-goals

Goals:

- Read CSV from a file path or stdin and write JSON to stdout.
- Handle quoted fields containing delimiters, line breaks and escaped quotes (`""`).
- Support `--delimiter` and `--pretty`.
- Reject malformed input with a precise message and a non-zero exit code.
- Export the same parser for library use.
- Zero runtime dependencies (`dependencies` absent or empty). Dev dependencies for TypeScript, Vitest, ESLint and Prettier are fine.

Non-goals:

- Type inference (all values are strings), delimiter detection, headerless mode, custom quote or escape characters, comment lines.
- Streaming. Input is held in memory.
- Encodings other than UTF-8.
- JSON to CSV, writing to an output file, more than one input file.
- Short options, `--version`, CommonJS build, publishing to npm.

## Requirements

### Parsing rules

- **P1 Records.** `\n`, `\r\n` and a lone `\r` each end a record outside quotes. A final line ending is optional and does not create an extra record.
- **P2 Blank lines.** A line with zero characters is skipped, including before the header and in single-column files. A line containing only `""` is not blank: it is a record with one empty field. A line of spaces is not blank.
- **P3 Quoting.** A field is quoted when its first character is `"`. Inside it, delimiters and line breaks are literal and kept verbatim, and `""` means one `"`. After the closing quote only the delimiter, a line ending or end of input may follow.
- **P4 Whitespace** is data. Nothing is trimmed, so `a, "b"` is malformed (a quote inside an unquoted field).
- **P5 Header.** Names are used verbatim. One empty name is allowed (key `""`). Repeated names are an error, because a later column would silently overwrite an earlier one.
- **P6 Width.** Every record must have as many fields as the header.
- **P7 Values** are always strings. Empty fields become `""`.
- **P8 Header only** gives `[]`. Input with no records at all (empty, or only blank lines) is an error.
- **P9 BOM.** One leading U+FEFF is removed before parsing and does not count towards columns.
- **P10 Unsafe names.** Headers such as `__proto__` must become ordinary own properties. Build records with `Object.fromEntries`, not by assignment.
- **P11 Fail fast.** Parsing is a single left-to-right pass, linear in input size, that throws the first error it reaches. Header duplicates and record widths are checked as each record ends.

Known limitation to document: JavaScript places integer-like keys (such as `2024`) first in ascending order, so such columns may not keep CSV order in the output.

### Malformed-input errors

Line and column are 1-based. Lines are physical lines, counting line breaks inside quoted fields with P1's rules (`\r\n` is one break). Columns count UTF-16 code units.

| `code` | Condition | Position | `reason` text |
| --- | --- | --- | --- |
| `EMPTY_INPUT` | No records (P8) | 1:1 | `input is empty; expected a header row` |
| `UNTERMINATED_QUOTE` | End of input inside a quoted field | Opening quote | `quoted field is never closed; add a closing double quote` |
| `UNEXPECTED_QUOTE` | `"` inside an unquoted field | That quote | `unexpected double quote in an unquoted field; quote the whole field and double any quotes inside it` |
| `TEXT_AFTER_QUOTE` | Other text after a closing quote | First such character | `unexpected text after a closing quote; expected a delimiter or end of line` |
| `DUPLICATE_HEADER` | Repeated header name | Start of the repeated field | `duplicate column name "id"; column names must be unique` |
| `FIELD_COUNT` | Width differs from header | Start of the record | `expected 3 fields but found 2` |

Render the duplicate name with `JSON.stringify` so control characters cannot reach the terminal raw. Use `1 field` / `N fields` as appropriate.

### CLI rules

- **C1** On success stdout is the JSON plus one `\n`. It is compact by default; `--pretty` indents by two spaces.
- **C2** On any failure stdout stays empty and stderr gets one line starting `csv2json: `, without a stack trace.
- **C3** Bytes are decoded as strict UTF-8. Invalid bytes are an error, not replacement characters.
- **C4** The delimiter is checked before any input is read.
- **C5** Large output through a pipe must not be truncated: set `process.exitCode`, and do not call `process.exit()` after writing.
- **C6** If the reader closes stdout early (`EPIPE`, as with `| head`), exit 0 silently. Any other stdout write error exits 1 with a message.

## Architecture and data model

```
bin.ts -> cli.ts -> args.ts    argv to CliOptions
                 -> input.ts   file or stdin to string
                 -> parser.ts  string to CsvRecord[]  -> errors.ts
index.ts -> parser.ts, errors.ts   (public library surface)
```

| File | Responsibility |
| --- | --- |
| `src/errors.ts` | `CsvParseError`, `CsvErrorCode`, `InvalidDelimiterError` |
| `src/parser.ts` | `parseCsv`, `assertValidDelimiter`; pure, no Node APIs |
| `src/index.ts` | Public re-exports only |
| `src/args.ts` | `parseCliArgs`, `UsageError`, `USAGE` |
| `src/input.ts` | `readInput`, `InputError` |
| `src/cli.ts` | `run`: orchestration, formatting, exit codes |
| `src/bin.ts` | `#!/usr/bin/env node`; connects `run` to `process` |

`parser.ts` scans the string by index, tracking line and column, and hands each completed record to the header or width check. There is no persistent data.

### Skeleton from the scaffold stage (not a work item)

- `package.json`: name `csv2json`, `"private": true`, `"type": "module"`, `engines.node` `>=22`, `bin` `{ "csv2json": "./dist/bin.js" }`, `exports` `"."` with `types` `./dist/index.d.ts` and `import` `./dist/index.js`, `files` `["dist"]`, no `dependencies` and no `license` field. Do not add a licence file.
- Scripts: `build` (`tsc -p tsconfig.build.json`), `pretest` (`npm run build`, because process-level tests run `dist/bin.js`), `test` (`vitest run`), `lint` (ESLint and Prettier check).
- `package-lock.json`, `.gitignore` (`node_modules`, `dist`), ESLint and Prettier configs, and a CI workflow running install, lint, build and test on Node 22.
- `tsconfig.json`: `strict`, `module` and `moduleResolution` `NodeNext`, covering `src` and `test`. `tsconfig.build.json`: `src` only, `outDir` `dist`, declarations on. Relative imports use `.js` extensions.
- A placeholder `src/index.ts` (`export {};`) so the build passes, Vitest with `passWithNoTests`, and a README stub.

Work items must not edit these configuration files.

### Standards note

The TypeScript standard asks for zod at boundaries, but the request says dependency-free, and the request wins. Boundaries are instead validated by `node:util` `parseArgs` in strict mode, `assertValidDelimiter`, a strict UTF-8 decoder and the parser itself.

## Interfaces (APIs, CLI, UI, events)

These signatures are the contract between parallel work items.

### Library (`src/index.ts`)

```ts
export type CsvRecord = Record<string, string>;

export interface ParseCsvOptions {
  /** One UTF-16 code unit; default ",". Not a double quote, CR or LF. */
  delimiter?: string;
}

export function parseCsv(input: string, options?: ParseCsvOptions): CsvRecord[];

export type CsvErrorCode =
  | "EMPTY_INPUT" | "UNTERMINATED_QUOTE" | "UNEXPECTED_QUOTE"
  | "TEXT_AFTER_QUOTE" | "DUPLICATE_HEADER" | "FIELD_COUNT";

export class CsvParseError extends Error {
  constructor(code: CsvErrorCode, reason: string, line: number, column: number);
  readonly code: CsvErrorCode;
  readonly reason: string;  // text from the table above
  readonly line: number;
  readonly column: number;
  // message: `${reason} (line ${line}, column ${column})`
}

export class InvalidDelimiterError extends Error {}
```

`parseCsv` throws `CsvParseError` for malformed CSV, `InvalidDelimiterError` for a bad delimiter, and `TypeError` when `input` is not a string (JavaScript callers). Each error class sets `name` to its class name.

### Internal

```ts
// src/parser.ts (not re-exported from index.ts)
export function assertValidDelimiter(value: string): void; // throws InvalidDelimiterError

// src/args.ts
export interface CliOptions {
  file: string | undefined; // undefined means stdin
  delimiter: string;        // default ","; NOT validated here
  pretty: boolean;
  help: boolean;
}
export const USAGE: string;
export class UsageError extends Error {}
export function parseCliArgs(argv: readonly string[]): CliOptions; // argv excludes node and script

// src/input.ts
export class InputError extends Error {}
export function readInput(
  file: string | undefined,
  stdin: AsyncIterable<Uint8Array>,
): Promise<string>;

// src/cli.ts
export interface CliIo {
  stdin: AsyncIterable<Uint8Array>;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
}
export function run(argv: readonly string[], io: CliIo): Promise<number>; // exit code
```

The `InvalidDelimiterError` message is: `delimiter must be a single character other than a double quote or line break (for a tab in bash, use $'\t')`. The `\t` there is literal backslash-t text.

### Command

```
Usage: csv2json [options] [file]

Convert CSV to JSON. Reads stdin when file is omitted or is "-".

Options:
  --delimiter <char>  Field delimiter (default: ",")
  --pretty            Indent the JSON output
  --help              Show this help
```

Options may appear before or after the file, and `--` ends options. If an option is repeated the last value wins. `--help` prints `USAGE` to stdout and exits 0 without reading input.

| Exit | Meaning | stderr |
| --- | --- | --- |
| 0 | Success or help | Empty |
| 1 | Malformed CSV | `csv2json: data.csv:3:1: expected 3 fields but found 2` (`<stdin>` replaces the path for stdin) |
| 1 | Unreadable or non-UTF-8 input | `csv2json: cannot read data.csv: no such file or directory` / `csv2json: data.csv is not valid UTF-8; convert it to UTF-8 and try again` |
| 2 | Unknown option, missing option value, extra file, bad delimiter | `csv2json: <problem>; run "csv2json --help" for usage` |

Give friendly text for `ENOENT` (`no such file or directory`), `EACCES` (`permission denied`) and `EISDIR` (`is a directory`); otherwise include the system error message. An unexpected exception exits 1 with `csv2json: unexpected error: <message>`.

Example: `printf 'id,note\n1,"a, ""b"""\n' | csv2json` prints `[{"id":"1","note":"a, \"b\""}]`.

## Work breakdown

The first three items run in parallel. `cli` starts once they are merged.

| Id | Depends on | Areas |
| --- | --- | --- |
| `csv-parser` | none | `src/parser.ts`, `src/errors.ts`, `src/index.ts`, `test/parser.test.ts` |
| `cli-args` | none | `src/args.ts`, `test/args.test.ts` |
| `input-reader` | none | `src/input.ts`, `test/input.test.ts` |
| `cli` | all three above | `src/cli.ts`, `src/bin.ts`, `test/cli.test.ts`, `README.md` |

- **`csv-parser`**: rules P1-P11, the error table and the public exports, replacing the placeholder `src/index.ts`. Tests cover every rule, every error code with its exact position, and custom delimiters.
- **`cli-args`**: `parseCliArgs` over `node:util` `parseArgs` (strict, positionals allowed), converting its errors to `UsageError`. Maps `-` to `undefined` and rejects a second positional. Does not validate the delimiter's content, so it has no dependency on the parser.
- **`input-reader`**: `readInput` collects all bytes, then decodes once with a fatal `TextDecoder`, so characters split across chunks are safe. Failures become `InputError` with the exact text in the exit table, minus the `csv2json: ` prefix. Tests use real temporary files and `Readable` streams.
- **`cli`**: `run`, `bin.ts` and the README. Order: parse arguments, handle help, check delimiter, read, parse, stringify, write. `run` handles stdout write errors, including the stream's `error` event. Tests call `run` for the logic and spawn `dist/bin.js` for real files, pipes and exit codes.

## Acceptance criteria

1. `npm install`, `npm run build`, `npm run lint` and `npm test` pass from a clean checkout.
2. File input and the same bytes on stdin (file omitted, or `-`) give identical output.
3. Quoted delimiters, quoted line breaks and `""` round-trip correctly in both the CLI and library.
4. `--delimiter ';'` and a real tab work. An empty, multi-character, quote or newline delimiter exits 2 without reading input.
5. `--pretty` output equals `JSON.stringify(records, null, 2)` plus a newline.
6. Each error code has a test proving its position and text. Through the CLI, malformed input exits 1 with empty stdout and one stderr line.
7. Through the CLI, empty input exits 1 and header-only input prints `[]` and exits 0. Missing files, directories and invalid UTF-8 exit 1. Unknown options and extra files exit 2.
8. Output of more than 1 MB through a pipe arrives complete, and closing the pipe early prints no stack trace.
9. After a build, `import { parseCsv } from "csv2json"` resolves by package self-reference, with type declarations.
10. `package.json` has no runtime dependencies and keeps `"private": true`; there is no licence file.
11. The README covers installing from source, CLI options, exit codes, a library example, and the behaviours users may not expect: string values, skipped blank lines, strict widths, integer-like key order and in-memory processing. It does not suggest installing from npm.

## Risks and open questions

Risks:

- **Memory.** Very large files are bounded by Node's memory and maximum string length. This is documented; streaming could be added later under a new function.
- **Strictness.** Some real exports have ragged rows or repeated headers and will be rejected. The messages identify the exact place to fix.
- **Contract drift.** Parallel items compile against the signatures above; changing one requires updating this spec.

Open questions: none.

Decisions confirmed by the owner:

1. All values stay strings; nothing is converted to JSON types, so `007` is preserved (P7).
2. Rows with too few or too many fields, and duplicate column names, are malformed and exit 1 (P5, P6).
3. Empty input is an error and exits 1; header-only input produces `[]` (P8).
4. The package is not published: `private: true` and no licence file.
