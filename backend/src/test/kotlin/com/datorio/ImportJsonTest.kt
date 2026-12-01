package com.datorio

import com.datorio.model.ImportSource
import com.datorio.repository.ImportSourceRepository
import com.datorio.service.ImportService
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.mock.web.MockMultipartFile
import java.util.Optional

// The values a JSON file gives the import, as they were read with Jackson 2
class ImportJsonTest {

    private fun preview(json: String, jsonArrayPath: String? = null): List<List<Any?>> {
        val source = ImportSource(id = 1L, name = "json", datasource = mock(), sourceFormat = "json",
            targetSchema = "s", targetTable = "t", jsonArrayPath = jsonArrayPath)
        val sourceRepo: ImportSourceRepository = mock()
        whenever(sourceRepo.findById(1L)).thenReturn(Optional.of(source))
        val service = ImportService(sourceRepo, mock(), mock(), mock(), mock(), mock())
        return service.preview(1L, MockMultipartFile("file", "data.json", null, json.toByteArray())).rows
    }

    @Test
    fun `objects give text values, a nested object or array no value, content after the root is ignored`() {
        val rows = preview(
            """[{"s": " x ", "n": 12.5, "i": 7, "b": true, "nul": null, "o": {"a": 1}, "arr": [1, 2]}]
               {"after": "the root value"}"""
        )
        assertEquals(listOf(listOf("x", "12.5", "7", "true", null, null, null)), rows)
    }

    @Test
    fun `arrays with a header row, a null header named null`() {
        val rows = preview("""[["Name", null, "Qty"], ["Lamp", "a", 3], ["Cable", {"x": 1}, 4.0]]""")
        assertEquals(listOf(listOf("Lamp", "a", "3"), listOf("Cable", null, "4.0")), rows)
    }

    @Test
    fun `a nested path adds the root values and the keys of the wildcard levels`() {
        val rows = preview(
            """{"date": "2026-01-01", "count": 2, "meta": {"x": 1},
               "groups": {"east": {"items": [{"sku": 1}]}, "west": {"items": [{"sku": 2}]}}}""",
            jsonArrayPath = "groups.*.items"
        )
        assertEquals(listOf(listOf("2026-01-01", "2", "east", "1"), listOf("2026-01-01", "2", "west", "2")), rows)
    }
}
