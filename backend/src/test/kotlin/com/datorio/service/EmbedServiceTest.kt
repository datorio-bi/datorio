package com.datorio.service

import com.datorio.model.EmbedToken
import com.datorio.model.dto.RenderReportRequest
import com.datorio.model.dto.RenderReportResponse
import com.datorio.repository.EmbedTokenRepository
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.*
import org.springframework.security.access.AccessDeniedException
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.time.Instant
import java.util.*

class EmbedServiceTest {

    private val repo: EmbedTokenRepository = mock()
    private val render: ReportRenderService = mock()
    private val interactive: InteractiveDashboardService = mock()
    private val service = EmbedService(repo, mock(), render, interactive, mock(), mock(), jacksonObjectMapper())

    private fun token(domains: String? = null, expiresAt: Instant? = null, active: Boolean = true) =
        whenever(repo.findByToken("t")).thenReturn(Optional.of(EmbedToken(
            reportId = 7, token = "t", parameters = """{"shop":"1"}""", allowedDomains = domains, expiresAt = expiresAt, isActive = active)))

    @Test
    fun `a site is allowed by its own name and by the parent domain`() {
        token(domains = "example.com, https://portal.test:8443/page, *.wild.test")
        listOf("https://example.com", "https://www.example.com:444", "http://portal.test", "https://a.wild.test", null, "")
            .forEach { assertTrue(service.isOriginAllowed("t", it), "$it") }
        listOf("https://example.com.evil.test", "https://notexample.com", "null").forEach { assertFalse(service.isOriginAllowed("t", it), it) }
        assertFalse(service.isOriginAllowed("unknown", "https://example.com"))
    }

    @Test
    fun `the values fixed in the token win over the address and hidden widgets are left out`() {
        token()
        whenever(interactive.hiddenWidgets(eq(7L), eq(emptySet()), any())).thenReturn(setOf(3L))
        whenever(interactive.drillTargets(7L)).thenReturn(setOf(4L))
        whenever(render.renderReport(any(), any(), any(), any(), any())).thenReturn(RenderReportResponse(7, "R", emptyMap(), emptyList(), 1))
        service.renderByToken("t", mapOf("shop" to "2", "day" to "x"))
        verify(render).renderReport(eq(7L), eq(RenderReportRequest(mapOf("shop" to "1", "day" to "x"))), eq("embed"), eq(true), eq(setOf(3L, 4L)))
    }

    @Test
    fun `a revoked or expired token opens nothing`() {
        token(active = false)
        assertThrows<AccessDeniedException> { service.renderByToken("t") }
        token(expiresAt = Instant.now().minusSeconds(5))
        assertThrows<AccessDeniedException> { service.renderByToken("t") }
        verifyNoInteractions(render)
    }
}
