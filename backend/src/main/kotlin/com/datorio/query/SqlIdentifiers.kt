package com.datorio.query

import com.datorio.model.DataSourceType

/** Names of tables, columns and aliases written into generated SQL. */
object SqlIdentifiers {

    fun quote(type: DataSourceType, name: String): String = when (type) {
        DataSourceType.CLICKHOUSE -> "`" + name.replace("\\", "\\\\").replace("`", "\\`") + "`"
        DataSourceType.POSTGRESQL -> "\"" + name.replace("\"", "\"\"") + "\""
    }
}
