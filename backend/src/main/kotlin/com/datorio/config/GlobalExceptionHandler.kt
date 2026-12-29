package com.datorio.config

import com.datorio.model.dto.ApiError
import org.slf4j.LoggerFactory
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.core.AuthenticationException
import org.springframework.web.ErrorResponse
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.context.request.async.AsyncRequestNotUsableException
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException

@RestControllerAdvice
class GlobalExceptionHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    // A disabled account gets the same answer: Spring checks it before the password
    @ExceptionHandler(AuthenticationException::class)
    fun handleBadCredentials(ex: AuthenticationException): ResponseEntity<ApiError> {
        return error(HttpStatus.UNAUTHORIZED, "Invalid username or password")
    }

    @ExceptionHandler(AccessDeniedException::class)
    fun handleAccessDenied(ex: AccessDeniedException): ResponseEntity<ApiError> {
        return error(HttpStatus.FORBIDDEN, "Access denied: insufficient permissions")
    }

    @ExceptionHandler(NoSuchElementException::class)
    fun handleNotFound(ex: NoSuchElementException): ResponseEntity<ApiError> {
        return error(HttpStatus.NOT_FOUND, ex.message ?: "Resource not found")
    }

    @ExceptionHandler(IllegalArgumentException::class)
    fun handleBadRequest(ex: IllegalArgumentException): ResponseEntity<ApiError> {
        return error(HttpStatus.BAD_REQUEST, ex.message ?: "Invalid request")
    }

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun handleUnreadableBody(ex: HttpMessageNotReadableException): ResponseEntity<ApiError> {
        log.warn("Unreadable request body: {}", ex.message)
        return error(HttpStatus.BAD_REQUEST, "The request body is missing or malformed")
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException::class)
    fun handleTypeMismatch(ex: MethodArgumentTypeMismatchException): ResponseEntity<ApiError> {
        return error(HttpStatus.BAD_REQUEST, "Invalid value of '${ex.name}'")
    }

    @ExceptionHandler(DataIntegrityViolationException::class)
    fun handleIntegrity(ex: DataIntegrityViolationException): ResponseEntity<ApiError> {
        log.warn("Data integrity violation: {}", ex.mostSpecificCause.message)
        return error(HttpStatus.CONFLICT, "Such an object already exists, or another object still refers to it")
    }

    /** The client closed the connection (a live update stream, a cancelled render): nobody reads an answer. */
    @ExceptionHandler(AsyncRequestNotUsableException::class)
    fun handleDisconnected(ex: AsyncRequestNotUsableException) {
        log.debug("Client disconnected: {}", ex.message)
    }

    @ExceptionHandler(RuntimeException::class)
    fun handleRuntime(ex: RuntimeException): ResponseEntity<ApiError> {
        log.error("Runtime exception: {}", ex.message, ex)
        return error(HttpStatus.INTERNAL_SERVER_ERROR, ex.message ?: "Internal server error")
    }

    @ExceptionHandler(MethodArgumentNotValidException::class)
    fun handleValidation(ex: MethodArgumentNotValidException): ResponseEntity<ApiError> {
        val messages = ex.bindingResult.fieldErrors.joinToString("; ") {
            "${it.field}: ${it.defaultMessage}"
        }
        return error(HttpStatus.BAD_REQUEST, "Validation failed: $messages")
    }

    @ExceptionHandler(Exception::class)
    fun handleGeneric(ex: Exception): ResponseEntity<ApiError> {
        // Spring's own request errors carry a status: unknown path 404, wrong method 405, missing parameter 400
        if (ex is ErrorResponse && ex.statusCode.is4xxClientError) {
            val status = HttpStatus.resolve(ex.statusCode.value()) ?: HttpStatus.BAD_REQUEST
            return error(status, ex.body.detail ?: status.reasonPhrase)
        }
        log.error("Unhandled exception", ex)
        return error(HttpStatus.INTERNAL_SERVER_ERROR, "Internal server error")
    }

    private fun error(status: HttpStatus, message: String): ResponseEntity<ApiError> {
        return ResponseEntity.status(status).body(
            ApiError(status = status.value(), error = status.reasonPhrase, message = message)
        )
    }
}
