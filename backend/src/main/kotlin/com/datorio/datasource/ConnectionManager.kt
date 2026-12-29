package com.datorio.datasource

import com.datorio.model.DataSource
import com.datorio.model.DataSourceType
import com.datorio.model.dto.ColumnMeta
import com.datorio.model.dto.ColumnMetadata
import com.datorio.model.dto.ConnectionTestResult
import com.datorio.model.dto.QueryResult
import com.datorio.model.dto.TableMetadata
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

    /** The pool of a data source that was used since the start or the last change; does not connect. */
    fun openPool(datasourceId: Long): HikariDataSource? = pools[datasourceId]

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
            // PostgreSQL refuses a write inside a read-only transaction, whatever a function called by the query does
            if (ds.type == DataSourceType.POSTGRESQL) {
                conn.isReadOnly = true
                conn.autoCommit = false
            }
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
                while (count < limit && rs.next()) {
                    val row = mutableMapOf<String, Any?>()
                    columns.forEachIndexed { index, col ->
                        row[col.name] = extractValue(rs, index + 1, col.type)
                    }
                    rows.add(row)
                    count++
                }

                val truncated = count == limit && rs.next() // if there's still a row, we hit the limit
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
     * Tables and views of every schema (a database in ClickHouse) the account may read, with their columns.
     * One query to the catalog instead of one per table, which took minutes on a database with many tables.
     */
    fun readCatalog(ds: DataSource): List<TableMetadata> {
        val sql = when (ds.type) {
            DataSourceType.POSTGRESQL -> POSTGRES_CATALOG
            DataSourceType.CLICKHOUSE -> CLICKHOUSE_CATALOG
        }
        val tables = LinkedHashMap<Pair<String, String>, TableMetadata>()
        val columns = HashMap<Pair<String, String>, MutableList<ColumnMetadata>>()
        for (row in executeQuery(ds, sql, MAX_CATALOG_COLUMNS).rows) {
            val key = row["schema_name"].toString() to row["table_name"].toString()
            val type = row["column_type"].toString()
            if (key !in tables) {
                tables[key] = TableMetadata(
                    schema = key.first, name = key.second, type = if (isTrue(row["is_view"])) "VIEW" else "TABLE",
                    columns = columns.getOrPut(key) { mutableListOf() },
                    rowCountEstimate = row["row_count"]?.toString()?.toLongOrNull()?.takeIf { it >= 0 }
                )
            }
            columns.getValue(key) += ColumnMetadata(
                name = row["column_name"].toString(), type = type, nullable = isTrue(row["nullable"]),
                isPrimaryKey = isTrue(row["is_pk"]), comment = row["comment"]?.toString()?.ifBlank { null }
            )
        }
        return tables.values.toList()
    }

    private fun isTrue(value: Any?): Boolean = value?.toString()?.lowercase() in setOf("1", "true", "t")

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
            if (typeName.contains("Tuple(")) formatNested(rs.getObject(index))
            else rs.getString(index)?.let { if (typeName.contains("float", ignoreCase = true)) plainNumber(it) else it }
        } catch (e: Exception) {
            try { rs.getObject(index)?.toString() } catch (_: Exception) { null }
        }
    }

    companion object {
        private const val MAX_CATALOG_COLUMNS = 200_000

        private val CLICKHOUSE_CATALOG = """
            SELECT c.database AS schema_name, c.table AS table_name, c.name AS column_name, c.type AS column_type,
                   toUInt8(position(c.type, 'Nullable(') > 0) AS nullable, c.is_in_primary_key AS is_pk, c.comment AS comment,
                   toUInt8(endsWith(t.engine, 'View')) AS is_view, t.total_rows AS row_count
            FROM system.columns AS c
            INNER JOIN system.tables AS t ON t.database = c.database AND t.name = c.table
            WHERE c.database NOT IN ('system', 'INFORMATION_SCHEMA', 'information_schema') AND NOT startsWith(c.table, '.inner')
            ORDER BY c.database, c.table, c.position
        """.trimIndent()

        private val POSTGRES_CATALOG = """
            SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name, t.typname AS column_type,
                   NOT a.attnotnull AS nullable, col_description(c.oid, a.attnum) AS comment,
                   EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY (i.indkey)) AS is_pk,
                   c.relkind IN ('v', 'm') AS is_view, CASE WHEN c.relkind IN ('r', 'p', 'm') THEN c.reltuples::bigint END AS row_count
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
            JOIN pg_type t ON t.oid = a.atttypid
            WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\_%'
              AND has_schema_privilege(n.oid, 'USAGE') AND has_table_privilege(c.oid, 'SELECT')
            ORDER BY n.nspname, c.relname, a.attnum
        """.trimIndent()
        private val EXPONENT = Regex("-?\\d+(\\.\\d+)?[eE]([+-]?\\d{1,2})")

        /** The drivers print large and small floats as 1.0012792E7 or 1e-05; a report needs 10012792 and 0.00001. */
        fun plainNumber(text: String): String {
            val exponent = EXPONENT.matchEntire(text)?.groupValues?.get(2)?.toInt() ?: return text
            return if (exponent in -20..20) text.toBigDecimal().stripTrailingZeros().toPlainString() else text
        }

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

