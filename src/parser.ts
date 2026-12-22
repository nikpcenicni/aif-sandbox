import { CsvParseError, InvalidDelimiterError } from "./errors.js";

export type CsvRecord = Record<string, string>;

export interface ParseCsvOptions {
  /** One UTF-16 code unit; default ",". Not a double quote, CR or LF. */
  delimiter?: string;
}

interface Field {
  value: string;
  line: number;
  column: number;
}

/** Throws `InvalidDelimiterError` unless `value` can separate fields. */
export function assertValidDelimiter(value: string): void {
  if (
    typeof value !== "string" ||
    value.length !== 1 ||
    value === '"' ||
    value === "\r" ||
    value === "\n"
  ) {
    throw new InvalidDelimiterError(
      "delimiter must be a single character other than a double quote or line break (for a tab in bash, use $'\\t')",
    );
  }
}

/**
 * Parses CSV whose first record is the header into one object per later record.
 * All values are strings. Throws `CsvParseError` on the first malformed spot.
 */
export function parseCsv(
  input: string,
  options: ParseCsvOptions = {},
): CsvRecord[] {
  if (typeof input !== "string") {
    throw new TypeError("input must be a string");
  }
  const { delimiter = "," } = options;
  assertValidDelimiter(delimiter);

  let index = input.startsWith("\uFEFF") ? 1 : 0;
  let line = 1;
  let lineStart = index;

  const column = (): number => index - lineStart + 1;
  const atLineBreak = (): boolean =>
    input[index] === "\n" || input[index] === "\r";
  const atFieldEnd = (): boolean =>
    index >= input.length || input[index] === delimiter || atLineBreak();

  // Consumes one LF, CRLF or lone CR.
  const skipLineBreak = (): void => {
    index += input.startsWith("\r\n", index) ? 2 : 1;
    line += 1;
    lineStart = index;
  };

  const readQuoted = (): string => {
    const openLine = line;
    const openColumn = column();
    index += 1;
    let value = "";
    let chunkStart = index;
    while (index < input.length) {
      if (input[index] === '"') {
        value += input.slice(chunkStart, index);
        index += 1;
        if (input[index] !== '"') {
          if (!atFieldEnd()) {
            throw new CsvParseError(
              "TEXT_AFTER_QUOTE",
              "unexpected text after a closing quote; expected a delimiter or end of line",
              line,
              column(),
            );
          }
          return value;
        }
        // Doubled quote: the second one starts the next chunk.
        chunkStart = index;
        index += 1;
      } else if (atLineBreak()) {
        skipLineBreak();
      } else {
        index += 1;
      }
    }
    throw new CsvParseError(
      "UNTERMINATED_QUOTE",
      "quoted field is never closed; add a closing double quote",
      openLine,
      openColumn,
    );
  };

  const readUnquoted = (): string => {
    const start = index;
    while (!atFieldEnd()) {
      if (input[index] === '"') {
        throw new CsvParseError(
          "UNEXPECTED_QUOTE",
          "unexpected double quote in an unquoted field; quote the whole field and double any quotes inside it",
          line,
          column(),
        );
      }
      index += 1;
    }
    return input.slice(start, index);
  };

  const readRecord = (): Field[] => {
    const fields: Field[] = [];
    for (;;) {
      const start = { line, column: column() };
      const value = input[index] === '"' ? readQuoted() : readUnquoted();
      fields.push({ value, ...start });
      if (input[index] !== delimiter) break;
      index += 1;
    }
    if (index < input.length) skipLineBreak();
    return fields;
  };

  let header: string[] | undefined;
  const records: CsvRecord[] = [];

  while (index < input.length) {
    if (atLineBreak()) {
      skipLineBreak();
      continue;
    }
    const recordLine = line;
    const fields = readRecord();
    if (header === undefined) {
      header = toHeader(fields);
      continue;
    }
    if (fields.length !== header.length) {
      const expected = header.length === 1 ? "field" : "fields";
      throw new CsvParseError(
        "FIELD_COUNT",
        `expected ${header.length} ${expected} but found ${fields.length}`,
        recordLine,
        1,
      );
    }
    // fromEntries defines own properties, so "__proto__" is an ordinary key.
    records.push(
      Object.fromEntries(header.map((name, i) => [name, fields[i].value])),
    );
  }

  if (header === undefined) {
    throw new CsvParseError(
      "EMPTY_INPUT",
      "input is empty; expected a header row",
      1,
      1,
    );
  }
  return records;
}

function toHeader(fields: readonly Field[]): string[] {
  const names = new Set<string>();
  for (const { value, line, column } of fields) {
    if (names.has(value)) {
      throw new CsvParseError(
        "DUPLICATE_HEADER",
        `duplicate column name ${JSON.stringify(value)}; column names must be unique`,
        line,
        column,
      );
    }
    names.add(value);
  }
  return [...names];
}
