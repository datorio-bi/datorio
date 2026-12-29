package com.datorio.security

import io.jsonwebtoken.*
import io.jsonwebtoken.security.Keys
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import java.util.*
import javax.crypto.SecretKey

@Component
class JwtTokenProvider(
    @Value("\${datorio.jwt.secret}") private val jwtSecret: String,
    @Value("\${datorio.jwt.access-token-expiration}") private val accessExpiration: Long,
    @Value("\${datorio.jwt.refresh-token-expiration}") private val refreshExpiration: Long
) {
    private val log = LoggerFactory.getLogger(javaClass)

    private val key: SecretKey by lazy {
        Keys.hmacShaKeyFor(jwtSecret.toByteArray())
    }

    fun generateAccessToken(username: String, roles: List<String>): String {
        return buildToken(username, roles, TYPE_ACCESS, accessExpiration)
    }

    fun generateRefreshToken(username: String): String {
        return buildToken(username, emptyList(), TYPE_REFRESH, refreshExpiration)
    }

    fun getAccessTokenExpirationMs(): Long = accessExpiration

    /** The user name of a valid access token, or null. */
    fun usernameOfAccessToken(token: String): String? = usernameOf(token, TYPE_ACCESS)

    /** The user name of a valid refresh token, or null. */
    fun usernameOfRefreshToken(token: String): String? = usernameOf(token, TYPE_REFRESH)

    private fun usernameOf(token: String, type: String): String? {
        val claims = try {
            parseToken(token).payload
        } catch (ex: ExpiredJwtException) {
            log.debug("Expired JWT token: {}", ex.message)
            return null
        } catch (ex: JwtException) {
            log.warn("Invalid JWT token: ${ex.message}")
            return null
        } catch (ex: IllegalArgumentException) {
            log.warn("JWT token is empty: ${ex.message}")
            return null
        }
        return claims.subject?.takeIf { typeOf(claims) == type }
    }

    // A token issued before the "type" claim: only a refresh token has no roles
    private fun typeOf(claims: Claims): String =
        claims[CLAIM_TYPE]?.toString()
            ?: if ((claims["roles"] as? Collection<*>).isNullOrEmpty()) TYPE_REFRESH else TYPE_ACCESS

    private fun buildToken(username: String, roles: List<String>, type: String, expirationMs: Long): String {
        val now = Date()
        val expiry = Date(now.time + expirationMs)
        return Jwts.builder()
            .subject(username)
            .claim("roles", roles)
            .claim(CLAIM_TYPE, type)
            .issuedAt(now)
            .expiration(expiry)
            .signWith(key)
            .compact()
    }

    private fun parseToken(token: String): Jws<Claims> {
        return Jwts.parser()
            .verifyWith(key)
            .build()
            .parseSignedClaims(token)
    }

    companion object {
        private const val CLAIM_TYPE = "type"
        private const val TYPE_ACCESS = "access"
        private const val TYPE_REFRESH = "refresh"
    }
}
