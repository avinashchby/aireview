import type { Rule, RuleCategory } from '../types.js';
import { phantomImportsRule } from './phantom-imports.js';
import { hallucinatedApisRule } from './hallucinated-apis.js';
import { placeholderCodeRule } from './placeholder-code.js';
import { confidencePatternsRule } from './confidence-patterns.js';
import { securityAntipatternsRule } from './security-antipatterns.js';
import { typeSafetyRule } from './type-safety.js';
import { errorHandlingRule } from './error-handling.js';

const ALL_RULES: Rule[] = [
  phantomImportsRule,
  hallucinatedApisRule,
  placeholderCodeRule,
  confidencePatternsRule,
  securityAntipatternsRule,
  typeSafetyRule,
  errorHandlingRule,
];

export function getAllRules(): Rule[] {
  return [...ALL_RULES];
}

export function getRulesByCategory(category: RuleCategory): Rule[] {
  return ALL_RULES.filter((rule) => rule.category === category);
}
