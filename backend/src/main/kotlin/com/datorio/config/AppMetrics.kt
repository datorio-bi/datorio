package com.datorio.config

import io.micrometer.core.instrument.Counter
import io.micrometer.core.instrument.MeterRegistry
import io.micrometer.core.instrument.Timer
import org.springframework.stereotype.Component
import java.util.concurrent.TimeUnit

/** Application metrics exposed at /actuator/prometheus. */
@Component
class AppMetrics(registry: MeterRegistry) {
    private val querySuccess = queryTimer(registry, "success")
    private val queryError = queryTimer(registry, "error")
    private val cacheHits = counter(registry, "datorio.cache.hits", "Widget queries answered from the cache")
    private val cacheMisses = counter(registry, "datorio.cache.misses", "Widget queries not found in the cache")
    private val reportRender = Timer.builder("datorio.report.render").description("Report render time").register(registry)
    private val alertChecks = counter(registry, "datorio.alert.checks", "Alert checks performed")
    private val alertTriggers = counter(registry, "datorio.alert.triggers", "Alert checks that found the condition met")
    private val exports = counter(registry, "datorio.export.count", "Reports exported")

    fun queryExecuted(ms: Long, success: Boolean) = (if (success) querySuccess else queryError).record(ms, TimeUnit.MILLISECONDS)

    fun cacheLookup(hit: Boolean) = (if (hit) cacheHits else cacheMisses).increment()

    fun reportRendered(ms: Long) = reportRender.record(ms, TimeUnit.MILLISECONDS)

    fun alertChecked(triggered: Boolean) {
        alertChecks.increment()
        if (triggered) alertTriggers.increment()
    }

    fun reportExported() = exports.increment()

    private fun queryTimer(registry: MeterRegistry, status: String) =
        Timer.builder("datorio.query.execution").description("Query execution time").tag("status", status).register(registry)

    private fun counter(registry: MeterRegistry, name: String, description: String) =
        Counter.builder(name).description(description).register(registry)
}
