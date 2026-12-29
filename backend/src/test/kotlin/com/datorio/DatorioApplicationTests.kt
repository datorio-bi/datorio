package com.datorio

import com.datorio.model.dto.DataSourceCreateRequest
import com.datorio.model.dto.ScriptExecuteRequest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.test.context.ActiveProfiles
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.readValue
import java.time.OffsetDateTime
import java.time.ZoneOffset

@SpringBootTest
@ActiveProfiles("test")
class DatorioApplicationTests {

    @Autowired
    private lateinit var objectMapper: ObjectMapper

    @Test
    fun contextLoads() {
        // Verifies the Spring context starts up without errors
    }

    // The request bodies and answers keep what the API read and wrote with Jackson 2
    @Test
    fun `request bodies take null cells, null map values and unknown properties`() {
        val script = objectMapper.readValue<ScriptExecuteRequest>(
            """{"code": "x", "input": {"columns": ["a", "b"], "rows": [["x", null], [null, 1]]}, "noSuchField": 1}"""
        )
        assertEquals(listOf(listOf("x", null), listOf(null, 1)), script.input!!.rows)

        val ds = objectMapper.readValue<DataSourceCreateRequest>(
            """{"name": "n", "type": "POSTGRESQL", "host": "h", "port": 5432, "extraParams": {"ssl": null}}"""
        )
        assertTrue(ds.extraParams!!.containsKey("ssl"))
    }

    @Test
    fun `dates are written as ISO text and nulls are left out`() {
        val json = objectMapper.writeValueAsString(
            mapOf("at" to OffsetDateTime.of(2026, 11, 30, 10, 15, 30, 0, ZoneOffset.ofHours(5)))
        )
        assertEquals("""{"at":"2026-11-30T10:15:30+05:00"}""", json)
        assertEquals("""{"a":1}""", objectMapper.writeValueAsString(Pair1(1, null)))
    }

    data class Pair1(val a: Int, val b: String?)
}
