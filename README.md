# aireview

Catch what your AI missed — static analysis for LLM-generated code.

## Quick Start

```bash
npx @avinashchby/aireview
```

## What It Does

LLMs routinely generate code that looks plausible but contains subtle defects: packages that don't exist on npm or PyPI, methods that were never part of any API, stub functions silently returning `null`, and hardcoded secrets that slip past review. `aireview` scans JavaScript, TypeScript, and Python files with a rule engine tuned specifically for these failure modes — no API keys, no cloud, no cost. It reports findings with file and line precision and assigns each file a confidence score so you can triage at a glance. Runs in milliseconds via pure AST parsing and pattern matching, fully offline.

## Features

- **Phantom import detection** — flags packages absent from `package.json`, `requirements.txt`, or `pyproject.toml`, and errors on known hallucinated package names (e.g. `react-query`, `pandas_profiling`) with correct-name hints
- **Hallucinated API detection** — catches calls to methods that do not exist (`fs.readFileAsync`, `Math.clamp`, `array.flatten`, `pd.read_yaml`, `dict.has_key`, 30+ entries)
- **Placeholder code detection** — finds empty function bodies, `NotImplementedError` / "Not implemented" throws, TODO/FIXME/HACK/XXX comments, and elided `// ...` stubs
- **Confidence-pattern detection** — surfaces LLM hedging comments ("this should work", "adjust as needed"), generic parameter names, magic numbers, and inconsistent quote styles
- **Security anti-pattern detection** — flags `eval()`, `new Function()`, `innerHTML` assignment, SQL string concatenation, hardcoded secrets/tokens, disabled TLS verification (`rejectUnauthorized: false`, `verify=False`), and `shell=True`
- **Type-safety and error-handling rules** — catches `any` overuse, `@ts-ignore`, empty catch blocks, catch-only-log patterns, and bare `except:`
- **Git diff mode** — scan only staged changes or a specific commit range with `--diff`
- **CI integration** — emits GitHub Actions inline annotations and exits non-zero on errors with `--ci`

## Usage

Scan the current directory:

```bash
npx @avinashchby/aireview
```

Scan specific paths:

```bash
npx @avinashchby/aireview src/ lib/utils.ts
```

Scan only staged git changes (useful in a pre-commit hook):

```bash
npx @avinashchby/aireview --diff
```

Scan changes relative to a branch in CI, emit GitHub Actions annotations, and exit 1 on errors:

```bash
npx @avinashchby/aireview --diff origin/main --ci
```

Output machine-readable JSON and filter to errors only:

```bash
npx @avinashchby/aireview --format json --severity error
```

Auto-fix issues where a safe replacement is known, skipping specific rules:

```bash
npx @avinashchby/aireview --fix --ignore phantom-imports,confidence-patterns
```

## Example Output

```
src/api/client.ts (confidence: 42%)

  ✗ 3:1   'openai-functions' is a commonly hallucinated package — it likely does not exist  [phantom-imports]
    | import { createFunction } from 'openai-functions';
    Use the 'openai' package — functions API is built in.

  ✗ 14:5  'fs.readFileAsync' does not exist  [hallucinated-apis]
    | const data = await fs.readFileAsync('config.json');
    Use 'fs.promises.readFile'
    Fix: Use 'fs.promises.readFile'

  ✗ 22:0  eval() is a code injection vector  [security-antipatterns]
    | const result = eval(userInput);
    eval() executes arbitrary strings as code, enabling injection attacks.

  ⚠ 28:1  Hedging comment: "adjust as needed"  [confidence-patterns]
    | // adjust as needed for your use case

---
Scanned 12 files in 38ms
Found 3 errors, 1 warning

Confidence scores:
  src/api/client.ts: 42%
```

## Configuration

Create `.aireviewrc.json` in your project root, or add an `"aireview"` key to `package.json`:

```json
{
  "rules": {
    "phantom-imports": "error",
    "hallucinated-apis": "error",
    "placeholder-code": "warn",
    "confidence-patterns": "off",
    "security-antipatterns": "error",
    "type-safety": "warn",
    "error-handling": "error"
  },
  "ignore": ["confidence-patterns"]
}
```

Available rule IDs: `phantom-imports`, `hallucinated-apis`, `placeholder-code`, `confidence-patterns`, `security-antipatterns`, `type-safety`, `error-handling`.

## GitHub Actions

```yaml
name: AI Code Review
on: [pull_request]

jobs:
  aireview:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Run aireview
        run: npx @avinashchby/aireview --diff origin/main --ci
```

Findings appear as inline annotations on the PR diff.

## Installation

```bash
npm install -g @avinashchby/aireview
# or
npx @avinashchby/aireview
```

Requires Node.js >= 18.

## License

MIT
