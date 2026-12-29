package com.datorio.service

import com.datorio.model.VisibilityRule
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import tools.jackson.module.kotlin.jacksonObjectMapper

class WidgetVisibilityTest {

    private val service = InteractiveDashboardService(mock(), mock(), mock(), mock(), mock(), jacksonObjectMapper())

    private fun passes(operator: String, expected: String?, value: Any?) = service.rulePasses(
        VisibilityRule(widgetId = 1, ruleType = "PARAMETER", parameterName = "p", operator = operator, expectedValue = expected),
        emptySet(), mapOf("p" to value)
    )

    @Test
    fun `a widget of other roles is hidden`() {
        val rule = VisibilityRule(widgetId = 1, ruleType = "ROLE", expectedValue = "ADMIN, EDITOR")
        assertTrue(service.rulePasses(rule, setOf("EDITOR"), null))
        assertFalse(service.rulePasses(rule, setOf("VIEWER"), null))
        assertFalse(service.rulePasses(rule, emptySet(), null))
        assertTrue(service.rulePasses(VisibilityRule(widgetId = 1, ruleType = "ROLE", expectedValue = ""), emptySet(), null))
        assertFalse(service.rulePasses(VisibilityRule(widgetId = 1, ruleType = "ALWAYS_HIDDEN"), setOf("ADMIN"), null))
    }

    @Test
    fun `a rule by a parameter compares its value`() {
        assertTrue(passes("EQ", "a", "a")); assertFalse(passes("EQ", "a", "b"))
        assertTrue(passes("NEQ", "a", null))
        assertTrue(passes("GT", "9", "10")); assertFalse(passes("GT", "9", "text"))
        assertTrue(passes("LT", "9", 8))
        assertTrue(passes("IN", "a, b", "b")); assertFalse(passes("NOT_IN", "a, b", "b"))
        assertTrue(passes("IS_SET", null, "x")); assertTrue(passes("IS_NOT_SET", null, " "))
    }

    @Test
    fun `without the values of the parameters only the roles decide`() {
        val rule = VisibilityRule(widgetId = 1, ruleType = "PARAMETER", parameterName = "p", operator = "EQ", expectedValue = "a")
        assertTrue(service.rulePasses(rule, emptySet(), null))
    }
}
