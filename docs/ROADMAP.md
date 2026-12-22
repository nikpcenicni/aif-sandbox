# Roadmap

## v0.1

- [x] CSV parser, CLI, `--delimiter` and `--pretty`

## v0.2

- [ ] **`--columns <a,b,...>`**: output only the listed columns, in that order; unknown names are a usage error (exit 2)
- [ ] **`--ndjson`**: write one JSON object per line instead of an array (can't be combined with `--pretty`)
