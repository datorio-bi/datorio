package com.datorio.datasource

import com.datorio.model.DataSource
import com.datorio.model.DataSourceType
import com.datorio.model.dto.ColumnMeta
import com.datorio.model.dto.ConnectionTestResult
import com.datorio.model.dto.QueryResult
import com.datorio.security.SecretCipher
import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import java.sql.ResultSet
import java.util.concurrent.ConcurrentHashMap

/**
 * Manages dynamic JDBC connections to user-configured data sources.
 * Each DataSource gets its own HikariCP pool, cached by datasource ID.
 */
@Component
class ConnectionManager(
    private val secretCipher: SecretCipher,
    // A query that runs longer is cancelled, so it does not hold a pool connection and the request thread
    @Value("\${datorio.query.timeout-seconds:120}") private val queryTimeoutSeconds: Int
) {
    private val log = LoggerFactory.getLogger(javaClass)
    private val pools = ConcurrentHashMap<Long, HikariDataSource>()

    /**
     * Get or create a connection pool for the given data source.
     */
    fun getPool(ds: DataSource): HikariDataSource {
        return pools.computeIfAbsent(ds.id) { createPool(ds) }
    }

    /**
     * Test connectivity to a data source.
     */
    fun testConnection(ds: DataSource): ConnectionTestResult {
        val start = System.currentTimeMillis()
        return try {
            val pool = getPool(ds)
            pool.connection.use { conn ->
                conn.createStatement().use { stmt ->
                    val testQuery = when (ds.type) {
                        DataSourceType.POSTGRESQL -> "SELECT 1"
                        DataSourceType.CLICKHOUSE -> "SELECT 1"
                    }
                    stmt.executeQuery(testQuery)
                }
            }
            val duration = System.currentTimeMillis() - start
            ConnectionTestResult(
                success = true,
                message = "Connection successful (${ds.type})",
                durationMs = duration
            )
        } catch (e: Exception) {
            val duration = System.currentTimeMillis() - start
            log.error("Connection test failed for datasource ${ds.id}: ${e.message}")
            ConnectionTestResult(
                success = false,
                message = "Connection failed: ${e.message}",
                durationMs = duration
            )
        }
    }

    /**
    * Execute a SQL query against a data source.
    * Returns rows as List<Map<String, Any?>> for frontend compatibility.
    */
    fun executeQuery(ds: DataSource, sql: String, limit: Int = 1000): QueryResult {
        val start = System.currentTimeMillis()
        val pool = getPool(ds)

        return pool.connection.use { conn ->
            conn.createStatement().use { stmt ->
                stmt.maxRows = limit + 1  // fetch one extra to detect truncation
                if (queryTimeoutSeconds > 0) stmt.queryTimeout = queryTimeoutSeconds
                val rs = stmt.executeQuery(sql)
                val meta = rs.metaData

                val columns = (1..meta.columnCount).map { i ->
                    ColumnMeta(
                        name = meta.getColumnLabel(i),
                        type = meta.getColumnTypeName(i),
                        nullable = meta.isNullable(i) != java.sql.ResultSetMetaData.columnNoNulls
                    )
                }

                val rows = mutableListOf<Map<String, Any?>>()
                var count = 0
                while (rs.next() && count < limit) {
                    val row = mutableMapOf<String, Any?>()
                    columns.forEachIndexed { index, col ->
                        row[col.name] = extractValue(rs, index + 1, col.type)
                    }
                    rows.add(row)
                    count++
                }

                val truncated = rs.next() // if there's still a row, we hit the limit
                val duration = System.currentTimeMillis() - start

                QueryResult(
                    columns = columns,
                    rows = rows,
                    rowCount = rows.size,
                    executionTimeMs = duration,
                    truncated = truncated
                )
            }
        }
    }

    /**
     * Retrieve schema metadata: list of tables and their columns.
     */
    fun getSchemaInfo(ds: DataSource): List<TableInfo> {
        val pool = getPool(ds)
        return pool.connection.use { conn ->
            val dbMeta = conn.metaData
            val tables = mutableListOf<TableInfo>()

            // The ClickHouse driver v2 reports a database as a schema and ignores the catalog
            val schema = when (ds.type) {
                DataSourceType.POSTGRESQL -> "public"
                DataSourceType.CLICKHOUSE -> ds.databaseName.trim().ifBlank { "default" }
            }
            // Driver v2 gives a ClickHouse materialized view its own type; driver 0.6 listed it as a VIEW
            val types = when (ds.type) {
                DataSourceType.POSTGRESQL -> arrayOf("TABLE", "VIEW")
                DataSourceType.CLICKHOUSE -> arrayOf("TABLE", "VIEW", "MATERIALIZED VIEW")
            }
            val tableRs = dbMeta.getTables(null, schema, "%", types)

            while (tableRs.next()) {
                val tableName = tableRs.getString("TABLE_NAME")
                val tableType = tableRs.getString("TABLE_TYPE").let { if (it == "MATERIALIZED VIEW") "VIEW" else it }
                // With the schema: a table of the same name in another schema or database adds no columns
                val colRs = dbMeta.getColumns(null, schema, tableName, "%")
                val cols = mutableListOf<ColumnInfo>()
                while (colRs.next()) {
                    cols.add(
                        ColumnInfo(
                            name = colRs.getString("COLUMN_NAME"),
                            type = colRs.getString("TYPE_NAME"),
                            nullable = colRs.getInt("NULLABLE") != java.sql.DatabaseMetaData.columnNoNulls
                        )
                    )
                }
                tables.add(TableInfo(name = tableName, type = tableType, columns = cols))
            }
            tables
        }
    }

    /**
     * Remove and close a connection pool (when datasource is deleted/updated).
     */
    fun evictPool(datasourceId: Long) {
        pools.remove(datasourceId)?.close()
        log.info("Connection pool evicted for datasource $datasourceId")
    }

    private fun createPool(ds: DataSource): HikariDataSource {
        val config = HikariConfig().apply {
            jdbcUrl = ds.buildJdbcUrl()
            username = ds.username
            password = secretCipher.decrypt(ds.passwordEnc)
            maximumPoolSize = 5
            minimumIdle = 1
            connectionTimeout = 10_000
            idleTimeout = 300_000
            poolName = "datorio-ds-${ds.id}"

            // Driver-specific settings
            when (ds.type) {
                DataSourceType.POSTGRESQL -> {
                    driverClassName = "org.postgresql.Driver"
                }
                DataSourceType.CLICKHOUSE -> {
                    driverClassName = "com.clickhouse.jdbc.Driver"
                }
            }
        }
        log.info("Creating connection pool for datasource ${ds.id} (${ds.type}: ${ds.host}:${ds.port}/${ds.databaseName})")
        return HikariDataSource(config)
    }

    private fun extractValue(rs: ResultSet, index: Int, typeName: String): Any? {
        return try {
            // The ClickHouse driver v2 prints a tuple, alone or inside an array or a map, as a Java array
            // reference; it is formatted here the way driver 0.6 printed it: [1, a]
            if (typeName.contains("Tuple(")) formatNested(rs.getObject(index)) else rs.getString(index)
        } catch (e: Exception) {
            try { rs.getObject(index)?.toString() } catch (_: Exception) { null }
        }
    }

    companion object {
        /**
         * A tuple or an array as [a, b] (nulls as null, nested values the same way), a map as {k=v},
         * a date and time without the zone as driver 0.6 gave it: 2026-12-02T10:15:30.
         */
        fun formatNested(value: Any?): String? = value?.let { StringBuilder().also { sb -> appendNested(sb, it) }.toString() }

        private fun appendNested(sb: StringBuilder, value: Any?) {
            when {
                value == null -> sb.append("null")
                value is java.sql.Array -> appendNested(sb, value.array)
                value is Map<*, *> -> appendAll(sb, value.entries, "{", "}")
                value is Map.Entry<*, *> -> { appendNested(sb, value.key); sb.append('='); appendNested(sb, value.value) }
                value is Collection<*> -> appendAll(sb, value, "[", "]")
                value.javaClass.isArray ->
                    appendAll(sb, (0 until java.lang.reflect.Array.getLength(value)).map { java.lang.reflect.Array.get(value, it) }, "[", "]")
                value is java.time.ZonedDateTime -> sb.append(value.toLocalDateTime())
                value is java.time.OffsetDateTime -> sb.append(value.toLocalDateTime())
                value is java.net.InetAddress -> sb.append(value.hostAddress)
                // An array inside a tuple comes as the driver's own ArrayValue class, which has asList()
                else -> {
                    val asList = value.javaClass.methods.firstOrNull { it.name == "asList" && it.parameterCount == 0 }
                    if (asList != null) appendNested(sb, asList.invoke(value)) else sb.append(value.toString())
                }
            }
        }

        private fun appendAll(sb: StringBuilder, items: Collection<*>, open: String, close: String) {
            sb.append(open)
            items.forEachIndexed { i, item -> if (i > 0) sb.append(", "); appendNested(sb, item) }
            sb.append(close)
        }
    }
}

data class TableInfo(
    val name: String,
    val type: String,
    val columns: List<ColumnInfo>
)

data class ColumnInfo(
    val name: String,
    val type: String,
    val nullable: Boolean
)
