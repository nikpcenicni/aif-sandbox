# csv2json

A small command-line tool and library that converts CSV to a JSON array of objects, with
no runtime dependencies. The first record is the header, and each later record becomes one
object keyed by column name.

```sh
$ printf 'id,note\n1,"a, ""b"""\n' | csv2json
[{"id":"1","note":"a, \"b\""}]
```

## Install from source

csv2json is private and is not published to a package registry, so install it from a
source checkout. You need Node.js 22 or later (22.12 or later for development) and npm.
From the checkout:

```sh
npm install
npm run build
npm link            # puts the csv2json command on your PATH
```

Without `npm link`, run `node dist/bin.js` in place of `csv2json`.

## Command line

```
csv2json [options] [file]
```

Reads `file`, or stdin when `file` is omitted or is `-`, and writes JSON and a final
newline to stdout.

| Option               | Meaning                               |
| -------------------- | ------------------------------------- |
| `--delimiter <char>` | Field delimiter (default: `,`)        |
| `--pretty`           | Indent the JSON output by two spaces  |
| `--help`             | Show help without reading any input   |

Options may go before or after the file, `--` ends options, and the last value of a
repeated option wins. The delimiter is one character other than a double quote or line
break. For a tab in bash, use `--delimiter $'\t'`.

```sh
csv2json data.csv
csv2json --delimiter ';' --pretty data.csv
```

### Exit codes

| Code | Meaning                                                                  |
| ---- | ------------------------------------------------------------------------ |
| 0    | Success or help. Also when the reader closes the pipe early (`\| head`). |
| 1    | Malformed or empty CSV, unreadable or non-UTF-8 input, or a write error  |
| 2    | Unknown option, missing option value, extra file or bad delimiter        |

On failure, stdout is empty (except after a write error, which may leave partial output)
and stderr gets one line. Parse errors give the file (`<stdin>` for stdin), line and
column:

```
csv2json: data.csv:3:1: expected 3 fields but found 2
```

## Library

To use the library from another project, build the checkout as above, then run
`npm install /path/to/csv2json` in that project. It is an ES module with type
declarations.

```ts
import { CsvParseError, parseCsv } from "csv2json";

try {
  const records = parseCsv("id;name\n007;Ada\n", { delimiter: ";" });
  console.log(records); // [ { id: '007', name: 'Ada' } ]
} catch (error) {
  if (!(error instanceof CsvParseError)) throw error;
  console.error(error.code, error.line, error.column, error.reason);
}
```

`parseCsv` throws `CsvParseError` for malformed CSV, `InvalidDelimiterError` for a bad
delimiter and `TypeError` if the input is not a string.

## Behaviour to know about

- **All values are strings.** Nothing is converted to numbers, booleans or `null`, so
  `007` stays `"007"` and an empty field is `""`. Whitespace is kept.
- **Blank lines are skipped.** A blank line has no characters at all. A line of spaces, or
  `""`, is a record.
- **Widths are strict.** Every record must have as many fields as the header. Column names
  must be unique.
- **Empty input is an error.** A header with no records gives `[]`.
- **Integer-like column names move first.** JavaScript orders keys such as `2024` before
  all others, in ascending order, so those columns may not keep their CSV order.
- **Everything is held in memory.** There is no streaming, so very large files are limited
  by Node's memory and maximum string length.
- **UTF-8 only.** A leading byte order mark is removed.

Quoted fields may contain delimiters, line breaks and doubled quotes (`""`). A quote
anywhere else is an error. The [design spec](docs/specs/build-csv2json-a-small-typescript-command-line-8fnt5a.md)
has the full parsing rules.

## Develop

| Command             | What it does                                |
| ------------------- | ------------------------------------------- |
| `npm run build`     | Compile `src/` to `dist/`                   |
| `npm test`          | Build, then run the Vitest tests in `test/` |
| `npm run lint`      | Run ESLint and check Prettier formatting    |
| `npm run typecheck` | Type-check sources and tests                |

CI (`.github/workflows/ci.yml`) runs install, lint, type-check, build and test on Node 22.
