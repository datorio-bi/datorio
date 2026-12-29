package com.datorio.scheduling

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.time.Instant
import java.time.ZoneId

class CronExpressionsTest {

    private val zone = ZoneId.of("UTC")
    private val nine = CronExpressions.parse("0 9 * * *")
    private fun at(time: String) = Instant.parse("2026-03-10T${time}Z")
    private val yesterday = Instant.parse("2026-03-09T09:00:05Z")

    @Test
    fun `runs once at its time`() {
        assertFalse(CronExpressions.isDue(nine, yesterday, yesterday, at("08:59:59"), zone))
        assertTrue(CronExpressions.isDue(nine, yesterday, yesterday, at("09:00:00"), zone))
        assertFalse(CronExpressions.isDue(nine, at("09:00:02"), yesterday, at("09:01:00"), zone))
    }

    @Test
    fun `a missed run is made up within an hour`() {
        assertTrue(CronExpressions.isDue(nine, yesterday, yesterday, at("09:45:00"), zone))
        assertFalse(CronExpressions.isDue(nine, yesterday, yesterday, at("10:30:00"), zone))
    }

    @Test
    fun `a schedule created or edited after its time waits for the next one`() {
        assertFalse(CronExpressions.isDue(nine, null, at("09:10:00"), at("09:11:00"), zone))
        assertTrue(CronExpressions.isDue(nine, null, at("08:10:00"), at("09:00:30"), zone))
    }

    @Test
    fun `next runs follow the time zone`() {
        val runs = CronExpressions.nextRuns(nine, at("00:00:00"), ZoneId.of("Asia/Tokyo"), 2)
        assertEquals(listOf(Instant.parse("2026-03-11T00:00:00Z"), Instant.parse("2026-03-12T00:00:00Z")), runs)
    }

    @Test
    fun `refuses what is not a cron expression`() {
        listOf("0 9 * *", "61 9 * * *", "every day").forEach {
            assertThrows<IllegalArgumentException>(it) { CronExpressions.parse(it) }
        }
    }
}
