package com.datorio

import com.datorio.model.DataSourceType
import com.datorio.model.WidgetType
import com.datorio.model.dto.*
import com.datorio.repository.QueryExecutionRepository
import com.datorio.repository.RoleRepository
import com.datorio.repository.UserRepository
import com.datorio.service.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.core.env.Environment
import org.springframework.test.context.ActiveProfiles
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import javax.sql.DataSource

/** What a signed-in user may open, asked through the HTTP API on a real metadata database. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AccessRulesTest {

    @Autowired private lateinit var env: Environment
    @Autowired private lateinit var json: ObjectMapper
    @Autowired private lateinit var users: UserAdminService
    @Autowired private lateinit var userRepo: UserRepository
    @Autowired private lateinit var roles: RoleRepository
    @Autowired private lateinit var reports: ReportService
    @Autowired private lateinit var sharing: ObjectPermissionService
    @Autowired private lateinit var workspace: WorkspaceService
    @Autowired private lateinit var schemas: SchemaService
    @Autowired private lateinit var dataSources: DataSourceService
    @Autowired private lateinit var queries: SavedQueryService
    @Autowired private lateinit var executions: QueryExecutionRepository
    @Autowired private lateinit var metadata: DataSource

    private val client = HttpClient.newHttpClient()
    private var hiddenReport = 0L
    private var sharedReport = 0L
    private lateinit var viewer: String
    private lateinit var editor: String

    private class Answer(val status: Int, val body: JsonNode?)

    private fun call(method: String, path: String, token: String?, body: Any? = null): Answer {
        val request = HttpRequest.newBuilder(URI("http://localhost:${env.getRequiredProperty("local.server.port")}/api$path"))
            .header("Content-Type", "application/json")
            .method(method, body?.let { HttpRequest.BodyPublishers.ofString(json.writeValueAsString(it)) } ?: HttpRequest.BodyPublishers.noBody())
        token?.let { request.header("Authorization", "Bearer $it") }
        val answer = client.send(request.build(), HttpResponse.BodyHandlers.ofString())
        return Answer(answer.statusCode(), answer.body().takeIf { it.startsWith("{") || it.startsWith("[") }?.let { json.readTree(it) })
    }

    private fun login(name: String) = call("POST", "/auth/login", null, mapOf("username" to name, "password" to "secret1")).body!!

    private fun addUser(name: String, role: String): Long = users.createUser(AdminUserCreateRequest(
        username = name, email = "$name@example.com", password = "secret1", roleIds = listOf(roles.findByName(role).get().id)), "admin").id

    @BeforeAll
    fun prepare() {
        val viewerId = addUser("access.viewer", "VIEWER")
        val editorId = addUser("access.editor", "EDITOR")
        viewer = login("access.viewer")["accessToken"].asString()
        editor = login("access.editor")["accessToken"].asString()
        hiddenReport = reports.createReport(CreateReportRequest(name = "Zebra hidden"), editorId).id
        sharedReport = reports.createReport(CreateReportRequest(name = "Zebra shared"), editorId).id
        assertEquals(200, call("POST", "/sharing/grant", editor, mapOf(
            "objectType" to "REPORT", "objectId" to sharedReport, "userId" to viewerId, "accessLevel" to "VIEW")).status)
    }

    @Test
    fun `a viewer opens the reports shared with them and no other`() {
        assertEquals(200, call("GET", "/reports/$sharedReport", viewer).status)
        assertEquals(200, call("POST", "/reports/$sharedReport/render", viewer, emptyMap<String, Any>()).status)
        listOf(
            "GET" to "/reports/$hiddenReport", "POST" to "/reports/$hiddenReport/render", "GET" to "/reports/$hiddenReport/widgets",
            "POST" to "/export/reports/$hiddenReport", "GET" to "/bookmarks/report/$hiddenReport", "GET" to "/visualization/containers/$hiddenReport"
        ).forEach { (method, path) ->
            assertEquals(403, call(method, path, viewer, if (method == "POST") mapOf("format" to "CSV") else null).status, "$method $path")
            assertNotEquals(403, call(method, path, editor, if (method == "POST") mapOf("format" to "CSV") else null).status, "$method $path")
        }
    }

    @Test
    fun `a viewer finds only the reports they may open`() {
        fun names(token: String): Set<String> {
            val answer = call("GET", "/search?q=zebra", token)
            assertEquals(200, answer.status)
            return answer.body!!["results"].toList().map { it["name"].asString() }.toSet()
        }
        assertEquals(setOf("Zebra shared"), names(viewer))
        assertEquals(setOf("Zebra hidden", "Zebra shared"), names(editor))
    }

    @Test
    fun `a viewer does not edit, run SQL or see the monitoring`() {
        listOf(
            "PUT" to "/reports/$sharedReport", "DELETE" to "/reports/$sharedReport", "POST" to "/query/execute", "GET" to "/embed-tokens/report/$sharedReport",
            "GET" to "/performance/health", "GET" to "/admin/users", "GET" to "/schedules"
        ).forEach { (method, path) ->
            assertEquals(403, call(method, path, viewer, if (method == "GET") null else mapOf("name" to "x", "sql" to "SELECT 1", "datasourceId" to 1)).status, "$method $path")
        }
        assertEquals(403, call("GET", "/performance/health", editor).status)
        assertEquals(401, call("GET", "/reports", null).status)
    }

    @Test
    fun `the lists that administrators and editors open answer`() {
        assertEquals(200, call("POST", "/templates/$sharedReport/mark", editor, mapOf("category" to "Sales")).status)
        val admin = call("POST", "/auth/login", null, mapOf("username" to "admin", "password" to "admin")).body!!["accessToken"].asString()
        assertTrue(call("GET", "/templates", editor).body!!.toList().any { it["name"].asString() == "Zebra shared" })
        assertEquals(200, call("GET", "/audit/queries", admin).status)
        assertEquals(200, call("GET", "/audit/queries?status=ERROR&from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00%2B03:00", admin).status)
        val slowest = call("GET", "/audit/queries?minMs=0&slowestFirst=true&size=5", admin)
        assertEquals(200, slowest.status)
        val times = slowest.body!!["content"].toList().map { it["executionMs"].asLong() }
        assertEquals(times.sortedDescending(), times)
        assertEquals(403, call("GET", "/audit/queries", editor).status)
        assertEquals(403, call("GET", "/audit/queries/1/sql", editor).status)
    }

    @Test
    fun `an embedded report answers without a login and shows no queries`() {
        val widget = reports.addWidget(hiddenReport, CreateWidgetRequest(widgetType = WidgetType.CHART, title = "C"), 1L)
        assertEquals(201, call("POST", "/interactive/layers", editor, mapOf(
            "widgetId" to widget.id, "name" to "plan", "datasourceId" to 1, "rawSql" to "SELECT secret")).status)
        val token = call("POST", "/embed-tokens", editor, mapOf("reportId" to hiddenReport, "allowedDomains" to "site.test")).body!!["token"].asString()
        val layout = call("GET", "/embed/$token/layout", null)
        assertEquals(200, layout.status)
        assertEquals("plan", layout.body!!["chartLayers"]["${widget.id}"][0]["name"].asString())
        assertFalse("secret" in layout.body.toString())
        assertEquals(200, call("GET", "/embed/$token", null).status)
        assertEquals(404, call("GET", "/embed/unknown/layout", null).status)
    }

    @Test
    fun `a refresh token does not open the API and a deactivated user loses access at once`() {
        addUser("access.gone", "VIEWER")
        val tokens = login("access.gone")
        val access = tokens["accessToken"].asString()
        val refresh = tokens["refreshToken"].asString()
        assertEquals(200, call("GET", "/auth/me", access).status)
        assertEquals(401, call("GET", "/auth/me", refresh).status)
        assertEquals(400, call("POST", "/auth/refresh", null, mapOf("refreshToken" to access)).status)
        assertEquals(200, call("POST", "/auth/refresh", null, mapOf("refreshToken" to refresh)).status)

        users.toggleActive(userRepo.findByUsername("access.gone").get().id, "admin")
        assertEquals(401, call("GET", "/auth/me", access).status)
        assertEquals(400, call("POST", "/auth/refresh", null, mapOf("refreshToken" to refresh)).status)
        assertEquals(401, call("POST", "/auth/login", null, mapOf("username" to "access.gone", "password" to "secret1")).status)
    }

    @Test
    fun `the last administrator and the own account are kept`() {
        val admin = userRepo.findByUsername("admin").get()
        assertThrows<IllegalArgumentException> { users.deleteUser(admin.id, "access.editor") }
        assertThrows<IllegalArgumentException> { users.toggleActive(admin.id, "access.editor") }
        val viewerRole = roles.findByName("VIEWER").get().id
        assertThrows<IllegalArgumentException> { users.updateUser(admin.id, AdminUserUpdateRequest(roleIds = listOf(viewerRole)), "access.editor") }
        assertTrue(userRepo.findByUsername("admin").get().roles.any { it.name == "ADMIN" }, "a refused change is rolled back")
        val second = addUser("access.admin", "ADMIN")
        assertThrows<IllegalArgumentException> { users.deleteUser(second, "access.admin") }
        users.deleteUser(second, "admin")
    }

    @Test
    fun `a folder is not moved into itself or its own subfolder`() {
        val owner = userRepo.findByUsername("access.editor").get().id
        val top = workspace.createFolder(owner, FolderCreateRequest(name = "top"))
        val middle = workspace.createFolder(owner, FolderCreateRequest(name = "middle", parentId = top.id))
        val low = workspace.createFolder(owner, FolderCreateRequest(name = "low", parentId = middle.id))
        assertThrows<IllegalArgumentException> { workspace.updateFolder(top.id, owner, FolderUpdateRequest(parentId = low.id)) }
        assertThrows<IllegalArgumentException> { workspace.updateFolder(top.id, owner, FolderUpdateRequest(parentId = top.id)) }
        assertNull(workspace.updateFolder(low.id, owner, FolderUpdateRequest(moveToRoot = true)).parentId)
    }

    @Test
    fun `a data source shows its tables, cuts long results and keeps a failed query in the log`() {
        val url = metadata.connection.use { Regex("//([^/:]+):(\\d+)/([^?]+)").find(it.metaData.url)!!.groupValues }
        val source = dataSources.create(DataSourceCreateRequest(name = "own", type = DataSourceType.POSTGRESQL, host = url[1], port = url[2].toInt(),
            databaseName = url[3], username = env.getProperty("spring.datasource.username"), password = env.getProperty("spring.datasource.password")), "admin").id
        val all = schemas.getSchema(source, allSchemas = true)
        val table = all.tables.first { it.name == "dl_report" }
        assertEquals("public", all.defaultSchema)
        assertTrue(table.columns.any { it.name == "name" })

        fun run(sql: String, limit: Int = 5) = queries.executeAdHocQuery(QueryExecuteRequest(datasourceId = source, sql = sql, limit = limit), "admin")
        assertTrue(run("SELECT generate_series(1, 6) AS n").let { it.truncated && it.rowCount == 5 })
        assertFalse(run("SELECT generate_series(1, 5) AS n").truncated)
        assertThrows<RuntimeException> { run("SELECT no_such_column") }
        assertThrows<RuntimeException> { run("SELECT nextval('\"${table.schema}\".dl_report_id_seq')") }
        val last = executions.findAll().filter { it.sqlText == "SELECT no_such_column" }
        assertEquals("ERROR", last.single().status.name)
        assertTrue("no_such_column" in last.single().errorMessage!!)
    }
}
