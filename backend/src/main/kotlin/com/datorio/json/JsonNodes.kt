package com.datorio.json

import tools.jackson.databind.JsonNode

// Jackson 3 throws where Jackson 2 coerced: an object or an array read as text, a text or a boolean read
// as a number. Report configs, script output and imported files are read with the Jackson 2 results.

/** Text of a value node, "null" for a JSON null, "" for an object, an array or a missing node. */
fun JsonNode.textOrEmpty(): String = when {
    isNull -> "null"
    isValueNode -> asString()
    else -> ""
}

/** A number cut to a long, a numeric text parsed, true as 1; anything else is 0. */
fun JsonNode.toLongOrZero(): Long = when {
    isNumber -> numberValue().toLong()
    isString -> asString().trim().let { it.toLongOrNull() ?: it.toDoubleOrNull()?.toLong() ?: 0L }
    isBoolean -> if (booleanValue()) 1L else 0L
    else -> 0L
}

fun JsonNode.toIntOrZero(): Int = toLongOrZero().toInt()

/** The elements of an array or the values of an object, nothing for any other node. */
fun JsonNode.children(): List<JsonNode> = values().toList()
