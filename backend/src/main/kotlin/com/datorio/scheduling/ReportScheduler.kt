package com.datorio.scheduling

import com.datorio.service.ReportScheduleService
import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import java.time.Instant

/** Checks the active report schedules every minute and runs the ones whose cron time has come. */
@Component
class ReportScheduler(private val scheduleService: ReportScheduleService) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Scheduled(fixedRate = 60_000, initialDelay = 30_000)
    fun checkSchedules() {
        try {
            for (schedule in scheduleService.listActiveSchedules()) {
                try {
                    val cron = CronExpressions.parse(schedule.cronExpression)
                    if (CronExpressions.isDue(cron, schedule.lastRunAt, schedule.updatedAt, Instant.now(), scheduleService.zone)) {
                        log.info("Running schedule id={}, report={}", schedule.id, schedule.reportId)
                        scheduleService.executeSchedule(schedule.id, "system")
                    }
                } catch (e: Exception) {
                    log.error("Error executing schedule id={}: {}", schedule.id, e.message)
                }
            }
        } catch (e: Exception) {
            log.error("Error in schedule check loop: {}", e.message)
        }
    }
}
