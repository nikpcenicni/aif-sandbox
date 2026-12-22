import { describe, expect, it } from "vitest";

import { parseCliArgs, USAGE, UsageError } from "../src/args.js";

function usageMessage(argv: string[]): string {
  try {
    parseCliArgs(argv);
  } catch (error) {
    expect(error).toBeInstanceOf(UsageError);
    return (error as UsageError).message;
  }
  throw new Error("expected a UsageError");
}

describe("parseCliArgs", () => {
  it("applies defaults when there are no arguments", () => {
    expect(parseCliArgs([])).toEqual({
      file: undefined,
      delimiter: ",",
      pretty: false,
      help: false,
    });
  });

  it("reads the file and flags", () => {
    expect(parseCliArgs(["--pretty", "--help", "data.csv"])).toEqual({
      file: "data.csv",
      delimiter: ",",
      pretty: true,
      help: true,
    });
  });

  it.each([
    [["--delimiter", ";"]],
    [["--delimiter=;"]],
    [["--delimiter", "|", "--delimiter=;"]],
    [["--delimiter=|", "--delimiter", ";"]],
  ])("takes the last delimiter from %j", (argv) => {
    expect(parseCliArgs(argv).delimiter).toBe(";");
  });

  it.each(["", "ab", '"', "\n", "\t", "-"])(
    "passes the delimiter %j through unvalidated",
    (delimiter) => {
      expect(parseCliArgs([`--delimiter=${delimiter}`]).delimiter).toBe(
        delimiter,
      );
    },
  );

  it.each([
    [["--pretty", "--delimiter", ";", "data.csv"]],
    [["data.csv", "--pretty", "--delimiter", ";"]],
  ])("accepts options on either side of the file: %j", (argv) => {
    expect(parseCliArgs(argv)).toMatchObject({
      file: "data.csv",
      delimiter: ";",
      pretty: true,
    });
  });

  it("treats everything after -- as positional", () => {
    expect(parseCliArgs(["--", "--pretty"])).toMatchObject({
      file: "--pretty",
      pretty: false,
    });
  });

  it.each([[[]], [["-"]], [["--", "-"]]])(
    "reads stdin for %j",
    (argv: string[]) => {
      expect(parseCliArgs(argv).file).toBeUndefined();
    },
  );

  it.each([
    [["--nope"], "--nope"],
    [["-p"], "-p"],
    [["--delimiter"], "argument missing"],
    [["--delimiter", "--pretty"], "argument is ambiguous"],
    [["--pretty=yes"], "does not take an argument"],
    [["a.csv", "b.csv"], 'extra argument "b.csv"'],
    [["a.csv", "-"], 'extra argument "-"'],
    [["--", "a.csv", "--pretty"], 'extra argument "--pretty"'],
  ])("rejects %j with a message naming the problem", (argv, problem) => {
    const message = usageMessage(argv);
    expect(message).toContain(problem);
    expect(message).not.toMatch(/[\r\n]/);
  });

  it.each([[["--bad\noption"]], [["a.csv", "b\r\n\u001b[31m\u2028.csv"]]])(
    "keeps control characters out of the message for %j",
    (argv) => {
      expect(usageMessage(argv)).not.toMatch(/[\p{Cc}\u2028\u2029]/u);
    },
  );
});

describe("USAGE", () => {
  it("matches the help text in the spec", () => {
    expect(USAGE).toBe(
      [
        "Usage: csv2json [options] [file]",
        "",
        'Convert CSV to JSON. Reads stdin when file is omitted or is "-".',
        "",
        "Options:",
        '  --delimiter <char>  Field delimiter (default: ",")',
        "  --pretty            Indent the JSON output",
        "  --help              Show this help",
        "",
      ].join("\n"),
    );
  });
});
