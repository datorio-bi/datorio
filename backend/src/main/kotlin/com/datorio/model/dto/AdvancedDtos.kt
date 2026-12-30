package com.datorio.model.dto

import com.datorio.model.*
import java.time.Instant

// ═══════════════════════════════════════════════
//  Calculated Field DTOs
// ═══════════════════════════════════════════════

data class CalculatedFieldDto(val name: String = "", val formula: String = "")

data class FormulaColumnDto(val name: String, val type: String? = null)

/** Rows of a table and the fields to calculate for them; the designer sends only the columns that the formulas name */
data class EvaluateFieldsRequest(
    val columns: List<FormulaColumnDto>,
    val rows: List<List<Any?>>,
    val fields: List<CalculatedFieldDto>,
    /** Values of the filters; a formula may name only these */
    val parameters: Map<String, Any?> = emptyMap()
)

data class EvaluatedField(
    val name: String,
    /** Values by row; null when the formula has an error */
    val values: List<String?>?,
    val total: String?,
    val additive: Boolean,
    val notes: List<FormulaNoteDto>,
    val error: FormulaErrorDto?
)

data class FormulaNoteDto(val code: String, val sample: String, val count: Int)
data class FormulaErrorDto(val code: String, val message: String, val args: Map<String, String>, val from: Int, val to: Int)
data class FormulaFunctionDto(val name: String, val group: String, val signature: String, val example: String)

// ═══════════════════════════════════════════════
//  Data Alert DTOs
// ═══════════════════════════════════════════════

data class AlertCreateRequest(
    val name: String,
    val description: String? = null,
    val reportId: Long,
    val widgetId: Long? = null,
    val conditionType: ConditionType = ConditionType.THRESHOLD,
    val fieldName: String,
    val operator: AlertOperator = AlertOperator.GT,
    val thresholdValue: Double? = null,
    val thresholdHigh: Double? = null,
    val notificationType: NotificationType = NotificationType.IN_APP,
    val recipients: String? = null,
    val webhookUrl: String? = null,
    val checkIntervalMin: Int = 60
)

data class AlertUpdateRequest(
    // The target moves only with a report id: then widgetId is taken as sent, null = the first widget with data
    val reportId: Long? = null,
    val widgetId: Long? = null,
    val name: String? = null,
    val description: String? = null,
    val conditionType: ConditionType? = null,
    val fieldName: String? = null,
    val operator: AlertOperator? = null,
    val thresholdValue: Double? = null,
    val thresholdHigh: Double? = null,
    val notificationType: NotificationType? = null,
    val recipients: String? = null,
    val webhookUrl: String? = null,
    val isActive: Boolean? = null,
    val checkIntervalMin: Int? = null
)

data class AlertResponse(
    val id: Long,
    val name: String,
    val description: String?,
    val reportId: Long,
    val widgetId: Long?,
    val conditionType: ConditionType,
    val fieldName: String,
    val operator: AlertOperator,
    val thresholdValue: Double?,
    val thresholdHigh: Double?,
    val notificationType: NotificationType,
    val recipients: String?,
    val webhookUrl: String?,
    val isActive: Boolean,
    val lastCheckedAt: Instant?,
    val lastTriggeredAt: Instant?,
    val lastValue: Double?,
    val consecutiveTriggers: Int,
    val checkIntervalMin: Int,
    val createdAt: Instant,
    val updatedAt: Instant,
    val reportName: String? = null,
    val widgetTitle: String? = null
)

data class AlertEventResponse(
    val id: Long,
    val alertId: Long,
    val eventType: String,
    val fieldValue: Double?,
    val thresholdValue: Double?,
    val message: String?,
    val notified: Boolean,
    val createdAt: Instant
)

data class AlertCheckResult(
    val alertId: Long,
    val triggered: Boolean,
    val currentValue: Double?,
    val message: String
)

// ═══════════════════════════════════════════════
//  Bookmark DTOs
// ═══════════════════════════════════════════════

data class BookmarkCreateRequest(
    val reportId: Long,
    val name: String,
    val description: String? = null,
    val parameters: Map<String, Any?> = emptyMap(),
    val filters: Map<String, Any?> = emptyMap(),
    val isDefault: Boolean = false,
    val isShared: Boolean = false
)

data class BookmarkUpdateRequest(
    val name: String? = null,
    val description: String? = null,
    val parameters: Map<String, Any?>? = null,
    val filters: Map<String, Any?>? = null,
    val isDefault: Boolean? = null,
    val isShared: Boolean? = null
)

data class BookmarkResponse(
    val id: Long,
    val reportId: Long,
    val name: String,
    val description: String?,
    val parameters: Map<String, Any?>,
    val filters: Map<String, Any?>,
    val isDefault: Boolean,
    val isShared: Boolean,
    val createdBy: Long?,
    val createdAt: Instant,
    val updatedAt: Instant
)
