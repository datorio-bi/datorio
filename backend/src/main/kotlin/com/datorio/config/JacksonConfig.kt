package com.datorio.config

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import tools.jackson.module.kotlin.KotlinFeature
import tools.jackson.module.kotlin.KotlinModule

@Configuration
class JacksonConfig {

    // The Kotlin module of Jackson 3 refuses a null element or map value where the Kotlin type has none
    // (StrictNullChecks, off in Jackson 2): a null cell of rows: List<List<Any?>> failed the whole request.
    // This bean replaces the module the mapper finds on the class path.
    @Bean
    fun kotlinModule(): KotlinModule = KotlinModule.Builder()
        .disable(KotlinFeature.StrictNullChecks)
        .build()
}
