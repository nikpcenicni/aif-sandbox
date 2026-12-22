import { describe, expect, it } from "vitest";

import * as api from "../src/index.js";
import {
  CsvParseError,
  InvalidDelimiterError,
  parseCsv,
  type CsvErrorCode,
  type CsvRecord,
  type ParseCsvOptions,
} from "../src/index.js";
import { assertValidDelimiter } from "../src/parser.js";

function thrownBy(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error("expected the action to throw");
}

function expectParseError(
  input: string,
  code: CsvErrorCode,
  reason: string,
  line: number,
  column: number,
  options?: ParseCsvOptions,
): void {
  const error = thrownBy(() => parseCsv(input, options));
  expect(error).toBeInstanceOf(CsvParseError);
  expect(error).toMatchObject({
    name: "CsvParseError",
    code,
    reason,
    line,
    column,
    message: `${reason} (line ${line}, column ${column})`,
  });
}

const EMPTY = "input is empty; expected a header row";
const UNTERMINATED = "quoted field is never closed; add a closing double quote";
const UNEXPECTED =
  "unexpected double quote in an unquoted field; quote the whole field and double any quotes inside it";
const AFTER =
  "unexpected text after a closing quote; expected a delimiter or end of line";

describe("records and fields", () => {
  it("keys each later record by header name", () => {
    const records: CsvRecord[] = parseCsv("id,name\n1,Ada\n2,Bo\n");
    expect(records).toEqual([
      { id: "1", name: "Ada" },
      { id: "2", name: "Bo" },
    ]);
  });

  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
    ["lone CR", "\r"],
  ])("ends records at %s, with or without a final one", (_name, eol) => {
    const body = ["a,b", "1,2", "3,4"].join(eol);
    const expected = [
      { a: "1", b: "2" },
      { a: "3", b: "4" },
    ];
    expect(parseCsv(body)).toEqual(expected);
    expect(parseCsv(body + eol)).toEqual(expected);
  });

  it("skips blank lines, including before the header", () => {
    expect(parseCsv("\n\r\n\ra\n\n1\r\r2\r\n\r\n")).toEqual([
      { a: "1" },
      { a: "2" },
    ]);
  });

  it('treats a line containing only "" or spaces as a record', () => {
    expect(parseCsv('a\n""\n  \n')).toEqual([{ a: "" }, { a: "  " }]);
  });

  it("keeps delimiters, line breaks and doubled quotes in quoted fields", () => {
    expect(parseCsv('a,b,c,d\n"x,y","1\r\n2\r3\n4","say ""hi""",""""')).toEqual(
      [{ a: "x,y", b: "1\r\n2\r3\n4", c: 'say "hi"', d: '"' }],
    );
  });

  it("keeps every value a string", () => {
    expect(parseCsv("a,b,c\n007,true,")).toEqual([
      { a: "007", b: "true", c: "" },
    ]);
  });

  it("keeps surrounding whitespace", () => {
    expect(parseCsv(" a ,b\n 1 ,\t2")).toEqual([{ " a ": " 1 ", b: "\t2" }]);
  });

  it("allows one empty header name", () => {
    expect(parseCsv("a,\n1,2")).toEqual([{ a: "1", "": "2" }]);
  });

  it("returns no records for header-only input", () => {
    expect(parseCsv("a,b")).toEqual([]);
    expect(parseCsv("a,b\r\n\r\n")).toEqual([]);
  });

  it("removes one leading BOM", () => {
    expect(parseCsv("\uFEFFa\n1")).toEqual([{ a: "1" }]);
    expect(parseCsv('\uFEFF"a"\n1')).toEqual([{ a: "1" }]);
    expect(parseCsv("\uFEFF\uFEFFa\n1")).toEqual([{ "\uFEFFa": "1" }]);
  });

  it("makes __proto__ an ordinary own property", () => {
    const [record] = parseCsv("__proto__,constructor\nx,y");
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(Object.entries(record)).toEqual([
      ["__proto__", "x"],
      ["constructor", "y"],
    ]);
  });
});

describe("malformed input", () => {
  it.each(["", "\n\r\n\r", "\uFEFF"])("rejects empty input %j", (input) => {
    expectParseError(input, "EMPTY_INPUT", EMPTY, 1, 1);
  });

  it("locates an unterminated quote at its opening quote", () => {
    expectParseError(
      'a,b\n1,"x\ny""',
      "UNTERMINATED_QUOTE",
      UNTERMINATED,
      2,
      3,
    );
  });

  it("locates a quote inside an unquoted field", () => {
    expectParseError('a,b\n1, "x"', "UNEXPECTED_QUOTE", UNEXPECTED, 2, 4);
  });

  it("locates text after a closing quote", () => {
    expectParseError('a,b\n"1" ,2', "TEXT_AFTER_QUOTE", AFTER, 2, 4);
  });

  it("counts physical lines inside quoted fields", () => {
    expectParseError('a\n"1\r\n2\r3\n4"x', "TEXT_AFTER_QUOTE", AFTER, 5, 3);
  });

  it("does not count the BOM towards columns", () => {
    expectParseError('\uFEFFa"', "UNEXPECTED_QUOTE", UNEXPECTED, 1, 2);
  });

  it("counts columns in UTF-16 code units", () => {
    expectParseError('😀"', "UNEXPECTED_QUOTE", UNEXPECTED, 1, 3);
  });

  it("rejects repeated column names at the repeated field", () => {
    expectParseError(
      '\nid,name,"id"\n',
      "DUPLICATE_HEADER",
      'duplicate column name "id"; column names must be unique',
      2,
      9,
    );
  });

  it("locates a repeated field that follows a multi-line name", () => {
    expectParseError(
      '"a\nb",c,c',
      "DUPLICATE_HEADER",
      'duplicate column name "c"; column names must be unique',
      2,
      6,
    );
  });

  it("escapes control characters in a repeated name", () => {
    expectParseError(
      "\u001b,\u001b",
      "DUPLICATE_HEADER",
      'duplicate column name "\\u001b"; column names must be unique',
      1,
      3,
    );
  });

  it.each([
    ["a,b,c\n1,2", "expected 3 fields but found 2"],
    ["a,b\n1,2,3", "expected 2 fields but found 3"],
    ["a\n1,2", "expected 1 field but found 2"],
    ["a,b\n1", "expected 2 fields but found 1"],
  ])("rejects a row of the wrong width in %j", (input, reason) => {
    expectParseError(input, "FIELD_COUNT", reason, 2, 1);
  });

  it("locates a wrong width at the start of a multi-line record", () => {
    expectParseError(
      'a,b\n\n"1\n2"',
      "FIELD_COUNT",
      "expected 2 fields but found 1",
      3,
      1,
    );
  });

  it("throws the first error reached", () => {
    expectParseError(
      'a,b\n1\n"',
      "FIELD_COUNT",
      "expected 2 fields but found 1",
      2,
      1,
    );
  });

  it.each([undefined, null, 1, new Uint8Array()])(
    "throws TypeError for non-string input %j",
    (input) => {
      expect(() => parseCsv(input as unknown as string)).toThrow(TypeError);
    },
  );
});

describe("delimiters", () => {
  it.each([";", "\t", "|", " "])("splits fields on %j", (delimiter) => {
    const input =
      ["a", "b,c"].join(delimiter) + `\n"x${delimiter}y"${delimiter}`;
    expect(parseCsv(input, { delimiter })).toEqual([
      { a: `x${delimiter}y`, "b,c": "" },
    ]);
  });

  it("applies the delimiter to quote errors", () => {
    expectParseError('"a",b', "TEXT_AFTER_QUOTE", AFTER, 1, 4, {
      delimiter: ";",
    });
  });

  const message =
    "delimiter must be a single character other than a double quote or line break (for a tab in bash, use $'\\t')";

  it.each(["", ",,", "\\t", '"', "\r", "\n", "😀"])(
    "rejects the delimiter %j",
    (delimiter) => {
      for (const action of [
        () => parseCsv("a", { delimiter }),
        () => assertValidDelimiter(delimiter),
      ]) {
        const error = thrownBy(action);
        expect(error).toBeInstanceOf(InvalidDelimiterError);
        expect(error).toMatchObject({ name: "InvalidDelimiterError", message });
      }
    },
  );
});

describe("public exports", () => {
  it("exposes only the parser and its error classes", () => {
    expect(Object.keys(api).sort()).toEqual([
      "CsvParseError",
      "InvalidDelimiterError",
      "parseCsv",
    ]);
  });
});
