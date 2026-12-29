import type { VisibilityRuleItem } from '@/types'

/** All active rules of a widget must pass. params are the values in use, the defaults included. */
export function visibilityRulesPass(rules: VisibilityRuleItem[] | undefined, params: Record<string, unknown>, roles: string[]): boolean {
  return (rules || []).filter(r => r.isActive).every(rule => {
    switch (rule.ruleType) {
      case 'ALWAYS_HIDDEN': return false
      case 'ROLE': {
        // The rule names the roles that see the widget, separated by commas
        const allowed = (rule.expectedValue || '').split(',').map(r => r.trim()).filter(Boolean)
        return allowed.length === 0 || allowed.some(r => roles.includes(r))
      }
      case 'PARAMETER': return parameterRulePasses(rule, params)
      default: return true
    }
  })
}

function parameterRulePasses(rule: VisibilityRuleItem, params: Record<string, unknown>): boolean {
  const raw = rule.parameterName ? params[rule.parameterName] : undefined
  const value = raw === undefined || raw === null ? '' : String(raw)
  const expected = rule.expectedValue ?? ''
  const list = expected.split(',').map(v => v.trim())
  switch (rule.operator) {
    case 'EQ': return value === expected
    case 'NEQ': return value !== expected
    case 'GT': return Number(value) > Number(expected)
    case 'LT': return Number(value) < Number(expected)
    case 'IN': return list.includes(value)
    case 'NOT_IN': return !list.includes(value)
    case 'IS_SET': return value.trim() !== ''
    case 'IS_NOT_SET': return value.trim() === ''
    default: return true
  }
}
