import { parseArgs } from "node:util";

export interface CliOptions {
  /** Input path; `undefined` means stdin. */
  file: string | undefined;
  /** Not validated here. */
  delimiter: string;
  pretty: boolean;
  help: boolean;
}

export const USAGE = `Usage: csv2json [options] [file]

Convert CSV to JSON. Reads stdin when file is omitted or is "-".

Options:
  --delimiter <char>  Field delimiter (default: ",")
  --pretty            Indent the JSON output
  --help              Show this help
`;

export class UsageError extends Error {
  override name = "UsageError";

  constructor(message: string) {
    // Arguments are echoed in messages, so keep them from breaking the line
    // or sending control sequences to the terminal.
    super(message.replace(/[\p{Cc}\u2028\u2029]+/gu, " "));
  }
}

/** Parses the arguments that follow the node executable and script path. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  const { values, positionals } = parseStrict(argv);
  const [file, extra] = positionals;
  if (extra !== undefined) {
    throw new UsageError(
      `unexpected extra argument "${extra}" (only one input file is allowed)`,
    );
  }
  return {
    file: file === "-" ? undefined : file,
    delimiter: values.delimiter,
    pretty: values.pretty,
    help: values.help,
  };
}

function parseStrict(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      options: {
        delimiter: { type: "string", default: "," },
        pretty: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      strict: true,
      allowPositionals: true,
    });
  } catch (error) {
    if (isParseArgsError(error)) {
      throw new UsageError(error.message);
    }
    throw error;
  }
}

function isParseArgsError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("ERR_PARSE_ARGS_")
  );
}
