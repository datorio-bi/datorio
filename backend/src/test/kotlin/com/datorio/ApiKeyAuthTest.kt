package com.datorio

import com.datorio.model.dto.ApiKeyCreateRequest
import com.datorio.service.ApiKeyService
import jakarta.persistence.EntityManagerFactory
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.core.env.Environment
import org.springframework.test.context.ActiveProfiles
import java.lang.reflect.Modifier
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse

// A request with an API key goes through the security filter, outside any transaction of the request
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class ApiKeyAuthTest {

    @Autowired
    private lateinit var apiKeyService: ApiKeyService

    @Autowired
    private lateinit var env: Environment

    @Autowired
    private lateinit var entityManagerFactory: EntityManagerFactory

    private fun status(path: String, token: String): Int {
        val port = env.getRequiredProperty("local.server.port")
        val request = HttpRequest.newBuilder(URI("http://localhost:$port/api$path"))
            .header("Authorization", "Bearer $token")
            .build()
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.discarding()).statusCode()
    }

    @Test
    fun `an API key opens the API and an unknown key does not`() {
        val key = apiKeyService.create(ApiKeyCreateRequest(name = "export"), "admin").key
        assertEquals(200, status("/datasources", key))
        assertEquals(401, status("/datasources", "dat_unknown"))
    }

    // An open entity class lets Hibernate make its LAZY associations lazy, and with open-in-view off
    // they fail outside a transaction (the API key filter failed so with the classes of Kotlin 2.4 plugin.jpa)
    @Test
    fun `the entity classes are final`() {
        val open = entityManagerFactory.metamodel.entities.map { it.javaType }
            .filterNot { Modifier.isFinal(it.modifiers) }
            .map { it.simpleName }
        assertTrue(open.isEmpty(), "open entity classes: $open")
    }
}
