export type CsvErrorCode =
  | "EMPTY_INPUT"
  | "UNTERMINATED_QUOTE"
  | "UNEXPECTED_QUOTE"
  | "TEXT_AFTER_QUOTE"
  | "DUPLICATE_HEADER"
  | "FIELD_COUNT";

/** Malformed CSV. `line` and `column` are 1-based. */
export class CsvParseError extends Error {
  readonly code: CsvErrorCode;
  readonly reason: string;
  readonly line: number;
  readonly column: number;

  constructor(
    code: CsvErrorCode,
    reason: string,
    line: number,
    column: number,
  ) {
    super(`${reason} (line ${line}, column ${column})`);
    this.name = "CsvParseError";
    this.code = code;
    this.reason = reason;
    this.line = line;
    this.column = column;
  }
}

export class InvalidDelimiterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidDelimiterError";
  }
}
