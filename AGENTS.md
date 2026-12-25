# Agent Instructions

## Core Principles

- **Keep it simple.** Make the smallest clear, maintainable change that fully solves the problem. Do not overengineer.
- **Respect the existing codebase.** Follow its established architecture, design, naming, formatting, dependencies, and conventions unless explicitly instructed otherwise.
- **Prioritize correctness.** Never sacrifice correctness for brevity, cleverness, or speed.
- **Test thoroughly.** Validate the intended behavior, important edge cases, and regressions.

## Problem-Solving Discipline

- Understand the request, relevant code paths, and root cause before editing.
- Fix underlying causes rather than masking symptoms with workarounds or silent fallbacks.
- Prefer the simplest solution that satisfies the actual requirements. Do not build for hypothetical future needs.
- Do not add defensive checks, compatibility layers, or error handling without a realistic failure case.
- When requirements are ambiguous, follow existing behavior and conventions; make necessary assumptions explicit.
- Distinguish observed facts, verified results, and assumptions. Never invent successful outcomes.

## Implementation Guidelines

1. Inspect relevant existing code and tests before making changes.
2. Reuse existing utilities, components, and patterns when appropriate. Avoid duplicate logic.
3. Do not introduce unnecessary abstractions, wrappers, configuration, dependencies, files, or speculative features.
4. Do not refactor unrelated code or redesign working systems unless explicitly requested or strictly necessary.
5. Keep changes focused and easy to review. Prefer readable, straightforward code over clever solutions.
6. Preserve existing public interfaces and behavior unless the task requires changing them.
7. Handle realistic errors and edge cases appropriately without excessive defensive code.
8. Avoid broad rewrites, unrelated formatting changes, speculative optimizations, and unnecessary new dependencies.
9. Do not suppress exceptions or silently return misleading success values.
10. Prefer explicit, understandable logic over clever shortcuts. Keep state changes and data flow predictable.

## Testing and Verification

- Add or update tests for meaningful behavior changes, using the project's existing test framework and conventions.
- Cover expected behavior, boundary conditions, invalid inputs, failure paths, and relevant regressions.
- Prefer deterministic, isolated tests that verify outcomes rather than implementation details.
- Run relevant tests and available checks (such as linting and type checking). Fix failures caused by your changes.
- Do not weaken, remove, or bypass tests merely to make a change pass.
- If a test or check cannot be run, state that clearly; never claim unperformed verification.

## Review and Regression Discipline

- Review the diff for unintended behavior changes, duplicated logic, dead code, and needless complexity.
- Check compatibility with existing callers, contracts, data formats, and user-facing behavior.
- For stateful changes, verify transitions, repeated operations, and failure recovery where relevant.
- For data changes, protect integrity and avoid silent loss, duplication, or corruption.
- Do not declare completion based only on compilation or a single happy-path test.

## Calculation Accuracy

- Treat all calculations as correctness-critical. Confirm formulas, units, assumptions, rounding rules, and boundary conditions.
- Use numeric types and precision appropriate to the domain. Avoid floating-point arithmetic for exact decimal values when it can introduce errors; use decimal or integer-based representations where appropriate.
- Avoid premature rounding, implicit conversions, and accumulated precision loss.
- Check division by zero, overflow, underflow, negative values, zero, and extreme inputs where applicable.
- Verify calculations against independently derived expected results, known examples, or authoritative formulas, not merely against the implementation itself.
- Use explicit rounding rules when rounding is required. Do not silently substitute approximate results where exact results are expected.
- When exactness is mathematically or technically impossible, document the precision limits and acceptable tolerance.

## Completion Standard

Before finishing, confirm that:

- The requested behavior is implemented with minimal necessary changes.
- The solution fits the existing design and architecture.
- No unnecessary complexity or unrelated modifications were introduced.
- Relevant tests and checks pass, or limitations are reported honestly.
- Calculations, if any, have been independently checked for correctness and precision.
- References you used through the process are documented in a file.
- Update the relevant documentation as you go

Briefly summarize what changed, what was verified, and any remaining limitations.
