package com.datorio.service

import com.datorio.model.EmbedToken
import com.datorio.model.dto.*
import com.datorio.repository.EmbedTokenRepository
import com.datorio.repository.ReportRepository
import com.datorio.repository.ReportWidgetRepository
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.readValue
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.security.SecureRandom
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.Base64

@Service
class EmbedService(
    private val embedRepo: EmbedTokenRepository,
    private val reportRepo: ReportRepository,
    private val renderService: ReportRenderService,
    private val interactiveService: InteractiveDashboardService,
    private val vizService: VisualizationService,
    private val widgetRepo: ReportWidgetRepository,
    private val objectMapper: ObjectMapper
) {
    private val log = LoggerFactory.getLogger(javaClass)
    private val random = SecureRandom()

    @Value("\${datorio.embed.base-url:}")
    private var baseUrl: String = ""

    @Transactional
    fun createToken(request: EmbedTokenCreateRequest): EmbedTokenResponse {
        require(request.expiresInDays == null || request.expiresInDays > 0) { "The link must live at least one day" }
        val report = reportRepo.findById(request.reportId)
            .orElseThrow { IllegalArgumentException("Report not found: ${request.reportId}") }

        val token = generateToken()
        val expiresAt = request.expiresInDays?.let {
            Instant.now().plus(it.toLong(), ChronoUnit.DAYS)
        }

        val embed = EmbedToken(
            reportId = request.reportId,
            token = token,
            label = request.label,
            parameters = objectMapper.writeValueAsString(request.parameters),
            expiresAt = expiresAt,
            allowedDomains = request.allowedDomains
        )
        val saved = embedRepo.save(embed)

        log.info("Created embed token for report '{}' (id={})", report.name, report.id)
        return toResponse(saved, report.name)
    }

    fun getToken(id: Long): EmbedTokenResponse {
        val embed = embedRepo.findById(id)
            .orElseThrow { IllegalArgumentException("Embed token not found: $id") }
        val reportName = reportRepo.findById(embed.reportId).map { it.name }.orElse(null)
        return toResponse(embed, reportName)
    }

    fun listTokensForReport(reportId: Long): List<EmbedTokenResponse> {
        return embedRepo.findByReportIdAndIsActiveTrue(reportId).map { embed ->
            val reportName = reportRepo.findById(embed.reportId).map { it.name }.orElse(null)
            toResponse(embed, reportName)
        }
    }

    @Transactional
    fun revokeToken(id: Long) {
        val embed = embedRepo.findById(id)
            .orElseThrow { IllegalArgumentException("Embed token not found: $id") }
        embed.isActive = false
        embedRepo.save(embed)
        log.info("Revoked embed token id={}", id)
    }

    /**
     * Render a report using an embed token (no auth required).
     */
    fun renderByToken(token: String, extraParams: Map<String, Any?> = emptyMap()): RenderReportResponse {
        val embed = validToken(token)

        // Merge token parameters with extra parameters (token params take priority)
        val tokenParams: Map<String, Any?> = try {
            objectMapper.readValue(embed.parameters)
        } catch (_: Exception) { emptyMap() }

        val mergedParams = extraParams + tokenParams

        return renderService.renderReport(
            embed.reportId,
            RenderReportRequest(mergedParams),
            "embed",
            useCache = true,
            // An anonymous visitor has no roles, and the widgets opened by a click on another one have no click here
            excludedWidgets = interactiveService.hiddenWidgets(embed.reportId, emptySet(), mergedParams) +
                interactiveService.drillTargets(embed.reportId)
        )
    }

    /** Tabs, chart series, annotations and tooltips of the report, without the queries behind them. */
    fun layoutByToken(token: String): EmbedLayoutResponse {
        val reportId = validToken(token).reportId
        val meta = interactiveService.getInteractiveMeta(reportId, emptyList())
        val widgetIds = widgetRepo.findIdsByReport(reportId)
        return EmbedLayoutResponse(
            containers = vizService.getContainers(reportId),
            chartLayers = meta.chartLayers.mapValues { (_, layers) ->
                layers.map { it.copy(queryId = null, datasourceId = null, rawSql = null) }
            },
            overlays = meta.overlays,
            annotations = vizService.getAnnotationsForWidgets(widgetIds),
            tooltips = vizService.getTooltipConfigs(widgetIds)
        )
    }

    private fun validToken(token: String): EmbedToken {
        val embed = embedRepo.findByToken(token).orElseThrow { NoSuchElementException("Invalid embed token") }
        if (!embed.isActive) throw AccessDeniedException("Embed token is revoked")
        if (embed.expiresAt != null && Instant.now().isAfter(embed.expiresAt)) {
            throw AccessDeniedException("Embed token has expired")
        }
        return embed
    }

    /**
     * Check if origin is allowed for this token.
     */
    fun isOriginAllowed(token: String, origin: String?): Boolean {
        if (origin.isNullOrBlank()) return true
        val embed = embedRepo.findByToken(token).orElse(null) ?: return false
        if (embed.allowedDomains.isNullOrBlank()) return true
        val host = hostOf(origin) ?: return false
        return embed.allowedDomains!!.split(",").mapNotNull { hostOf(it) }.any { host == it || host.endsWith(".$it") }
    }

    /** The host of "https://site.example:8443/page" or of a bare "site.example". */
    private fun hostOf(address: String): String? =
        address.trim().lowercase().substringAfter("://").removePrefix("*.").substringBefore('/').substringBefore(':').ifEmpty { null }

    // ── Helpers ──

    private fun generateToken(): String {
        val bytes = ByteArray(48)
        random.nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    private fun toResponse(embed: EmbedToken, reportName: String?): EmbedTokenResponse {
        val params: Map<String, Any?> = try {
            objectMapper.readValue(embed.parameters)
        } catch (_: Exception) { emptyMap() }

        val embedUrl = if (baseUrl.isNotBlank()) {
            "$baseUrl/embed/${embed.token}"
        } else {
            "/embed/${embed.token}"
        }

        return EmbedTokenResponse(
            id = embed.id,
            reportId = embed.reportId,
            reportName = reportName,
            token = embed.token,
            label = embed.label,
            parameters = params,
            embedUrl = embedUrl,
            expiresAt = embed.expiresAt,
            isActive = embed.isActive,
            allowedDomains = embed.allowedDomains,
            createdAt = embed.createdAt
        )
    }
}
