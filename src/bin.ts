#!/usr/bin/env node
import { run } from "./cli.js";

// Setting exitCode, rather than calling process.exit(), lets piped output drain.
process.exitCode = await run(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
});
