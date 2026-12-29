package com.datorio.scheduling

import org.springframework.scheduling.support.CronExpression
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

/**
 * Schedules are written in the usual five-field cron ("0 9 * * *" = every day at 09:00).
 * Spring's CronExpression needs six fields with the seconds first, so a five-field expression
 * gets "0 " in front; a six-field expression is taken as Spring writes it.
 */
object CronExpressions {

    fun normalize(expression: String): String {
        val parts = expression.trim().split(Regex("\\s+"))
        return when (parts.size) {
            5 -> "0 " + parts.joinToString(" ")
            6 -> parts.joinToString(" ")
            else -> throw IllegalArgumentException(
                "Invalid cron expression '$expression': expected 5 fields (minute hour day-of-month month day-of-week)"
            )
        }
    }

    fun parse(expression: String): CronExpression {
        val normalized = normalize(expression)
        require(CronExpression.isValidExpression(normalized)) { "Invalid cron expression '$expression'" }
        return CronExpression.parse(normalized)
    }

    fun nextRuns(cron: CronExpression, from: Instant, zone: ZoneId, count: Int): List<Instant> =
        generateSequence(cron.next(from.atZone(zone))) { cron.next(it) }.take(count).map { it.toInstant() }.toList()

    /**
     * Whether a schedule has to run at [now]: its cron time came after the last run (or the last edit).
     * A run missed while the server was restarting or busy is made up within [CATCH_UP], an older one is not.
     */
    fun isDue(cron: CronExpression, lastRunAt: Instant?, updatedAt: Instant, now: Instant, zone: ZoneId): Boolean {
        val since = listOfNotNull(lastRunAt, updatedAt, now.minus(CATCH_UP)).max()
        return nextRuns(cron, since, zone, 1).firstOrNull()?.let { !it.isAfter(now) } ?: false
    }

    private val CATCH_UP: Duration = Duration.ofHours(1)
}
