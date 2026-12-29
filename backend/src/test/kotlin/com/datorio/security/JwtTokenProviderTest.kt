package com.datorio.security

import io.jsonwebtoken.Jwts
import io.jsonwebtoken.UnsupportedJwtException
import io.jsonwebtoken.security.Keys
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import java.util.Date

class JwtTokenProviderTest {

    private val secret = "a_test_secret_that_is_long_enough_for_hs256"
    private val tokens = JwtTokenProvider(secret, 60_000, 120_000)

    private fun oldToken(roles: List<String>) = Jwts.builder().subject("ann").claim("roles", roles)
        .expiration(Date(System.currentTimeMillis() + 60_000)).signWith(Keys.hmacShaKeyFor(secret.toByteArray())).compact()

    @Test
    fun `a refresh token does not open the API and an access token does not renew the session`() {
        val access = tokens.generateAccessToken("ann", listOf("VIEWER"))
        val refresh = tokens.generateRefreshToken("ann")
        assertEquals("ann", tokens.usernameOfAccessToken(access))
        assertEquals("ann", tokens.usernameOfRefreshToken(refresh))
        assertNull(tokens.usernameOfAccessToken(refresh))
        assertNull(tokens.usernameOfRefreshToken(access))
    }

    @Test
    fun `an access token of a user without roles stays an access token`() {
        assertEquals("ann", tokens.usernameOfAccessToken(tokens.generateAccessToken("ann", emptyList())))
    }

    @Test
    fun `tokens issued before the type claim are told apart by their roles`() {
        assertEquals("ann", tokens.usernameOfAccessToken(oldToken(listOf("VIEWER"))))
        assertNull(tokens.usernameOfRefreshToken(oldToken(listOf("VIEWER"))))
        assertEquals("ann", tokens.usernameOfRefreshToken(oldToken(emptyList())))
        assertNull(tokens.usernameOfAccessToken(oldToken(emptyList())))
    }

    @Test
    fun `an expired, foreign or broken token gives no name`() {
        val expired = JwtTokenProvider(secret, -1000, -1000).generateAccessToken("ann", listOf("VIEWER"))
        val foreign = JwtTokenProvider("another_secret_that_is_long_enough_too", 60_000, 60_000).generateAccessToken("ann", listOf("VIEWER"))
        listOf(expired, foreign, "abc", "").forEach { assertNull(tokens.usernameOfAccessToken(it)) }
    }

    @Test
    fun `an encrypted token is refused before it is unpacked`() {
        val keys = Jwts.SIG.RS256.keyPair().build()
        val packed = Jwts.builder().subject("ann").claim("fill", "0".repeat(1_000_000)).compressWith(Jwts.ZIP.DEF)
            .encryptWith(keys.public, Jwts.KEY.RSA_OAEP_256, Jwts.ENC.A256GCM).compact()
        assertTrue(packed.length < 10_000)
        assertNull(tokens.usernameOfAccessToken(packed))
        val parser = Jwts.parser().verifyWith(Keys.hmacShaKeyFor(secret.toByteArray())).build()
        val error = assertThrows(UnsupportedJwtException::class.java) { parser.parse(packed) }
        assertTrue(error.message!!.contains("unable to locate key"), error.message)
    }
}
