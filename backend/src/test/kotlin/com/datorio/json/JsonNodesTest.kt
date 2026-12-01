package com.datorio.json

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import tools.jackson.module.kotlin.jacksonObjectMapper

// The expected values are what asText(), asLong() and asInt() of Jackson 2 returned for the same nodes
class JsonNodesTest {

    private val root = jacksonObjectMapper().readTree(
        """{"s":"abc","sn":" 12 ","sd":"1.5","st":"true","se":"","i":7,"big":12345678901234,"d":1.7,
           "neg":-2.5,"t":true,"f":false,"n":null,"o":{"x":1},"arr":[1,2]}"""
    )
    private val keys = listOf("s", "sn", "sd", "st", "se", "i", "big", "d", "neg", "t", "f", "n", "o", "arr")
    private val missing = root.path("absent")

    @Test
    fun `text of value nodes, null as the word, containers and missing as empty`() {
        assertEquals(
            listOf("abc", " 12 ", "1.5", "true", "", "7", "12345678901234", "1.7", "-2.5", "true", "false", "null", "", ""),
            keys.map { root[it].textOrEmpty() }
        )
        assertEquals("", missing.textOrEmpty())
    }

    @Test
    fun `numbers cut, numeric texts parsed, booleans as 1 and 0, the rest 0`() {
        assertEquals(
            listOf(0L, 12L, 1L, 0L, 0L, 7L, 12345678901234L, 1L, -2L, 1L, 0L, 0L, 0L, 0L),
            keys.map { root[it].toLongOrZero() }
        )
        assertEquals(0L, missing.toLongOrZero())
        assertEquals(1942892530, root["big"].toIntOrZero())
        assertEquals(12, root["sn"].toIntOrZero())
    }

    @Test
    fun `children of arrays and objects only`() {
        assertEquals(listOf(1, 2), root["arr"].children().map { it.intValue() })
        assertEquals(listOf(1), root["o"].children().map { it.intValue() })
        assertEquals(emptyList<Any>(), root["s"].children())
        assertEquals(emptyList<Any>(), root["n"].children())
        assertEquals(emptyList<Any>(), missing.children())
    }
}
