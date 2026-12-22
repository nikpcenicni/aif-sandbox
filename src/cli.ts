import { parseCliArgs, USAGE, UsageError, type CliOptions } from "./args.js";
import { CsvParseError, InvalidDelimiterError } from "./errors.js";
import { InputError, readInput } from "./input.js";
import { assertValidDelimiter, parseCsv } from "./parser.js";

export interface CliIo {
  stdin: AsyncIterable<Uint8Array>;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
}

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

/** An expected failure: what to tell the user and how to exit. */
class CliFailure extends Error {
  constructor(
    message: string,
    readonly exitCode: number,
  ) {
    super(message);
  }
}

/**
 * Runs the command and resolves to its exit code. `argv` excludes the node
 * executable and script path. Never rejects.
 */
export async function run(argv: readonly string[], io: CliIo): Promise<number> {
  try {
    await writeOutput(io.stdout, await produceOutput(argv, io.stdin));
    return EXIT_OK;
  } catch (error) {
    const failure =
      error instanceof CliFailure
        ? error
        : new CliFailure(
            `unexpected error: ${errorMessage(error)}`,
            EXIT_FAILURE,
          );
    await report(io.stderr, failure.message);
    return failure.exitCode;
  }
}

/** Builds everything destined for stdout, so a failure leaves it empty. */
async function produceOutput(
  argv: readonly string[],
  stdin: AsyncIterable<Uint8Array>,
): Promise<string> {
  const options = readOptions(argv);
  if (options.help) return USAGE;

  const text = await read(options.file, stdin);
  try {
    const records = parseCsv(text, { delimiter: options.delimiter });
    return `${JSON.stringify(records, null, options.pretty ? 2 : undefined)}\n`;
  } catch (error) {
    if (!(error instanceof CsvParseError)) throw error;
    const source = options.file ?? "<stdin>";
    throw new CliFailure(
      `${source}:${error.line}:${error.column}: ${error.reason}`,
      EXIT_FAILURE,
    );
  }
}

/** Parses the arguments and, unless help was asked for, checks the delimiter. */
function readOptions(argv: readonly string[]): CliOptions {
  try {
    const options = parseCliArgs(argv);
    if (!options.help) assertValidDelimiter(options.delimiter);
    return options;
  } catch (error) {
    if (error instanceof UsageError || error instanceof InvalidDelimiterError) {
      throw new CliFailure(
        `${error.message}; run "csv2json --help" for usage`,
        EXIT_USAGE,
      );
    }
    throw error;
  }
}

async function read(
  file: string | undefined,
  stdin: AsyncIterable<Uint8Array>,
): Promise<string> {
  try {
    return await readInput(file, stdin);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    throw new CliFailure(error.message, EXIT_FAILURE);
  }
}

/** A reader that closes the pipe early (`| head`) is not a failure. */
async function writeOutput(
  stdout: NodeJS.WritableStream,
  text: string,
): Promise<void> {
  try {
    await write(stdout, text);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EPIPE") {
      return;
    }
    throw new CliFailure(
      `cannot write output: ${errorMessage(error)}`,
      EXIT_FAILURE,
    );
  }
}

async function report(
  stderr: NodeJS.WritableStream,
  message: string,
): Promise<void> {
  // Paths and system messages may contain line breaks or control sequences.
  const line = message.replace(/[\p{Cc}\u2028\u2029]+/gu, " ");
  try {
    await write(stderr, `csv2json: ${line}\n`);
  } catch {
    // stderr itself is broken, so there is nowhere left to report this. The
    // exit code still tells the caller that the command failed.
  }
}

/** Writes `text`, rejecting on a write error from the callback or the stream. */
function write(stream: NodeJS.WritableStream, text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // A failed write also emits "error", possibly after the callback, so the
    // listener stays attached on failure to stop Node treating it as uncaught.
    stream.once("error", reject);
    stream.write(text, (error) => {
      if (error) {
        reject(error);
      } else {
        stream.removeListener("error", reject);
        resolve();
      }
    });
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
